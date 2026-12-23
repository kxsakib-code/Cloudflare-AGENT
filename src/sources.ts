import type { Env, OpportunityRecord } from "./types";
import { listOpportunities, normalizeOpportunityUrl, saveOpportunity } from "./opportunities";

function decode(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}

function tags(block: string, name: string): string[] {
  return [...block.matchAll(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "gi"))].map((match) => decode(match[1]));
}

function blocks(xml: string): string[] {
  return [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/(item|entry)>/gi)].slice(0, 50).map((match) => match[0]);
}

async function readFeed(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("Content-Length") || 0);
  if (declared > maxBytes) throw new Error("Feed exceeds configured size limit");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Feed exceeds configured size limit");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: false }).decode(data);
}

export function parseFeed(xml: string, source: string): OpportunityRecord[] {
  return blocks(xml).map((block, index) => {
    const title = tags(block, "title")[0] || "Untitled opportunity";
    const description = tags(block, "description")[0] || tags(block, "summary")[0] || "";
    const link = tags(block, "link")[0] || block.match(/<link[^>]+href=["']([^"']+)/i)?.[1];
    return {
      id: `${source}:${index}:${crypto.randomUUID()}`,
      title,
      description,
      url: link,
      source,
      remote: /remote|work from home|work-from-home/i.test(`${title} ${description}`),
      kind: "employment",
      score: 0,
      status: "new",
      discoveredAt: new Date().toISOString()
    };
  });
}

export function isPublicFeedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) return false;
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (bare.includes(":")) {
    if (bare === "::" || bare === "::1") return false;
    const first = (bare.split(":")[0] || "0");
    if (!/^[0-9a-f]{1,4}$/.test(first)) return false;
    const firstValue = Number.parseInt(first, 16);
    if (firstValue < 0x2000 || firstValue > 0x3fff) return false;
    if (bare === "2001:db8::" || bare.startsWith("2001:db8:")) return false;
    return true;
  }
  const parts = bare.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return true;
  const [a, b, c] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if ((a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return false;
  return true;
}

export async function discoverConfiguredFeeds(env: Env): Promise<OpportunityRecord[]> {
  const urls = (env.PUBLIC_JOB_FEEDS || "").split(",").map((value) => value.trim()).filter(Boolean).slice(0, 5);
  const discovered: OpportunityRecord[] = [];
  const known = new Set((await listOpportunities(env)).map((item) => item.normalizedUrl).filter((value): value is string => Boolean(value)));
  for (const value of urls) {
    let url: URL;
    try { url = new URL(value); } catch { continue; }
    if (url.protocol !== "https:" || url.username || url.password || !isPublicFeedHostname(url.hostname)) continue;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" } });
      if (!response.ok) continue;
      const items = parseFeed(await readFeed(response, 256 * 1024), url.hostname);
      for (const item of items) {
        const normalized = normalizeOpportunityUrl(item.url);
        if (normalized && known.has(normalized)) continue;
        const saved = await saveOpportunity(env, item);
        if (normalized) known.add(normalized);
        discovered.push(saved);
      }
    } catch (error) {
      console.error(JSON.stringify({ event: "job_feed_failed", url: url.hostname, error: "feed_fetch_failed" }));
    }
  }
  return discovered;
}
