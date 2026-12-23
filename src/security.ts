function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sign(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

export function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

export async function createSession(secret: string, now = Date.now()): Promise<{ value: string; expiresAt: number }> {
  const expiresAt = now + 8 * 60 * 60 * 1000;
  const expiry = String(expiresAt);
  return { value: `${expiry}.${await sign(expiry, secret)}`, expiresAt };
}

export async function verifySession(value: string | undefined, secret: string, now = Date.now()): Promise<boolean> {
  if (!value) return false;
  const [expiry, signature] = value.split(".");
  if (!/^\d+$/.test(expiry || "") || Number(expiry) <= now || !signature) return false;
  return constantTimeEqual(signature, await sign(expiry, secret));
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}

export async function boundRequestBody(request: Request, maxBytes: number): Promise<Request | undefined> {
  if (!request.body || request.method === "GET" || request.method === "HEAD") return request;
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > maxBytes) return undefined;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const headers = new Headers(request.headers);
  headers.delete("Content-Length");
  headers.delete("Transfer-Encoding");
  return new Request(request.url, { method: request.method, headers, body: new Blob([bytes]), signal: request.signal });
}

export interface RateWindow { startedAt: number; count: number }

export function incrementRateWindow(current: RateWindow | undefined, now: number, limit: number, windowMs: number): { allowed: boolean; next: RateWindow; retryAfterSeconds: number } {
  const active = current && now - current.startedAt >= 0 && now - current.startedAt < windowMs ? current : { startedAt: now, count: 0 };
  if (active.count >= limit) return { allowed: false, next: active, retryAfterSeconds: Math.max(1, Math.ceil((active.startedAt + windowMs - now) / 1000)) };
  return { allowed: true, next: { startedAt: active.startedAt, count: active.count + 1 }, retryAfterSeconds: 0 };
}
