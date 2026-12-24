import type { Env } from "./types";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id";
const DRIVE_TIMEOUT_MS = 15000;
const DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{10,120}$/;

interface CachedToken {
  accessToken: string;
  expiresAt: number;
  credentialKey: string;
}

let cachedToken: CachedToken | null = null;

export function isGoogleDriveConfigured(env: Env): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID?.trim() &&
    env.GOOGLE_CLIENT_SECRET?.trim() &&
    env.GOOGLE_REFRESH_TOKEN?.trim()
  );
}

export function isValidDriveFileId(fileId: string): boolean {
  return DRIVE_FILE_ID_RE.test(fileId);
}

async function credentialFingerprint(env: Env): Promise<string> {
  const material = `${env.GOOGLE_CLIENT_ID?.trim() || ""}:${env.GOOGLE_REFRESH_TOKEN?.trim() || ""}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

function requireDriveConfig(env: Env): { clientId: string; clientSecret: string; refreshToken: string; folderId?: string } {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const refreshToken = env.GOOGLE_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Google Drive storage is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN.");
  }
  const folderId = env.GOOGLE_DRIVE_FOLDER_ID?.trim() || undefined;
  if (folderId && !isValidDriveFileId(folderId)) {
    throw new Error("GOOGLE_DRIVE_FOLDER_ID is invalid.");
  }
  return { clientId, clientSecret, refreshToken, folderId };
}

async function fetchWithTimeout(input: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DRIVE_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readSafeGoogleError(response: Response): Promise<string> {
  try {
    const data = await response.json() as { error?: string | { status?: string; errors?: Array<{ reason?: string }> }; error_description?: string };
    if (typeof data.error === "string") return data.error.slice(0, 60);
    const reason = data.error?.errors?.[0]?.reason || data.error?.status;
    return typeof reason === "string" ? reason.slice(0, 60) : "";
  } catch {
    return "";
  }
}

async function getAccessToken(env: Env): Promise<string> {
  const config = requireDriveConfig(env);
  const credentialKey = await credentialFingerprint(env);
  const now = Date.now();
  if (cachedToken && cachedToken.credentialKey === credentialKey && cachedToken.expiresAt - 60_000 > now) {
    return cachedToken.accessToken;
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken,
    grant_type: "refresh_token"
  });

  const response = await fetchWithTimeout(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  if (!response.ok) {
    cachedToken = null;
    const detail = await readSafeGoogleError(response);
    throw new Error(`Google Drive authorization failed (HTTP ${response.status}${detail ? `: ${detail}` : ""}). Verify GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN.`);
  }
  const payload = await response.json() as { access_token?: string; expires_in?: number };
  if (!payload.access_token || typeof payload.access_token !== "string") {
    cachedToken = null;
    throw new Error("Google Drive authorization response was invalid.");
  }
  const expiresInMs = Math.max(60, Number(payload.expires_in) || 3600) * 1000;
  cachedToken = {
    accessToken: payload.access_token,
    expiresAt: now + expiresInMs,
    credentialKey
  };
  return payload.access_token;
}

export function buildMultipartUploadBody(
  metadata: { name: string; mimeType: string; parents?: string[]; appProperties?: Record<string, string> },
  bytes: Uint8Array,
  contentType: string,
  boundary: string
): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`
  );
  const closing = encoder.encode(`\r\n--${boundary}--`);
  const combined = new Uint8Array(preamble.byteLength + bytes.byteLength + closing.byteLength);
  combined.set(preamble, 0);
  combined.set(bytes, preamble.byteLength);
  combined.set(closing, preamble.byteLength + bytes.byteLength);
  return combined;
}

export async function uploadDriveFile(
  env: Env,
  input: { name: string; contentType: string; bytes: Uint8Array; category: string; appId: string }
): Promise<{ fileId: string }> {
  const config = requireDriveConfig(env);
  const token = await getAccessToken(env);
  const boundary = `agent-${crypto.randomUUID().replace(/-/g, "")}`;
  const metadata: { name: string; mimeType: string; parents?: string[]; appProperties: Record<string, string> } = {
    name: input.name.slice(0, 180),
    mimeType: input.contentType,
    appProperties: {
      appId: input.appId,
      category: input.category
    }
  };
  if (config.folderId) metadata.parents = [config.folderId];

  const body = buildMultipartUploadBody(metadata, input.bytes, input.contentType, boundary);
  const response = await fetchWithTimeout(DRIVE_UPLOAD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/related; boundary=${boundary}`
    },
    body
  });
  if (!response.ok) {
    const detail = await readSafeGoogleError(response);
    const folderHint = config.folderId && (response.status === 404 || response.status === 403)
      ? " With drive.file scope, clear GOOGLE_DRIVE_FOLDER_ID if you created the folder manually."
      : "";
    throw new Error(`Google Drive file upload failed (HTTP ${response.status}${detail ? `: ${detail}` : ""}).${folderHint}`);
  }
  const result = await response.json() as { id?: string };
  if (!result.id || !isValidDriveFileId(result.id)) {
    throw new Error("Google Drive returned an invalid file ID.");
  }
  return { fileId: result.id };
}

export interface DriveFileObject {
  body: ReadableStream<Uint8Array> | null;
  size: number | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export async function getDriveFile(env: Env, fileId: string): Promise<DriveFileObject | null> {
  if (!isValidDriveFileId(fileId)) throw new Error("invalid document storage key");
  const token = await getAccessToken(env);
  const response = await fetchWithTimeout(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` }
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const detail = await readSafeGoogleError(response);
    throw new Error(`Google Drive file download failed (HTTP ${response.status}${detail ? `: ${detail}` : ""}).`);
  }
  const rawLength = response.headers.get("Content-Length");
  const parsedLength = rawLength && /^\d+$/.test(rawLength) ? Number(rawLength) : null;
  return {
    body: response.body,
    size: parsedLength,
    arrayBuffer: () => response.arrayBuffer()
  };
}

export async function deleteDriveFile(env: Env, fileId: string): Promise<void> {
  if (!isValidDriveFileId(fileId)) throw new Error("invalid document storage key");
  const token = await getAccessToken(env);
  const response = await fetchWithTimeout(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` }
  });
  if (response.status === 404) return;
  if (!response.ok) {
    const detail = await readSafeGoogleError(response);
    throw new Error(`Google Drive file deletion failed (HTTP ${response.status}${detail ? `: ${detail}` : ""}).`);
  }
}
