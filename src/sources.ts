import type { Env, OpportunityRecord } from "./types";
import { listOpportunities, normalizeOpportunityUrl, PreFilterRejectedError, saveOpportunity } from "./opportunities";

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
        try {
          const saved = await saveOpportunity(env, item);
          if (normalized) known.add(normalized);
          discovered.push(saved);
        } catch (error) {
          if (error instanceof PreFilterRejectedError) continue;
          throw error;
        }
      }
    } catch (error) {
      console.error(JSON.stringify({ event: "job_feed_failed", url: url.hostname, error: "feed_fetch_failed" }));
    }
  }
  return discovered;
}

function stripHtml(value: unknown, maxLength = 2500): string {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function cleanString(value: unknown, maxLength = 300): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

export function parseRemoteOkJobs(data: unknown): OpportunityRecord[] {
  if (!Array.isArray(data)) return [];
  const discoveredAt = new Date().toISOString();
  return data
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).position === "string"))
    .slice(0, 20)
    .map((entry, index) => {
      const title = cleanString(entry.position, 200) || "Untitled remote role";
      const description = stripHtml(entry.description);
      const min = typeof entry.salary_min === "number" && entry.salary_min > 0 ? entry.salary_min : undefined;
      const max = typeof entry.salary_max === "number" && entry.salary_max > 0 ? entry.salary_max : undefined;
      const salaryText = min && max ? `$${min}-$${max}/yr` : min ? `From $${min}/yr` : max ? `Up to $${max}/yr` : undefined;
      return {
        id: `remoteok:${cleanString(String(entry.id || index), 60) || index}`,
        title,
        organization: cleanString(entry.company, 150),
        location: cleanString(entry.location, 150) || "Remote",
        url: cleanString(entry.url, 500) || cleanString(entry.apply_url, 500),
        source: "remoteok",
        salaryText,
        remote: true,
        kind: "employment" as const,
        description,
        score: 0,
        status: "new" as const,
        discoveredAt
      };
    });
}

export function parseRemotiveJobs(data: unknown): OpportunityRecord[] {
  const jobs = data && typeof data === "object" ? (data as Record<string, unknown>).jobs : undefined;
  if (!Array.isArray(jobs)) return [];
  const discoveredAt = new Date().toISOString();
  return jobs
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).title === "string"))
    .slice(0, 20)
    .map((entry, index) => {
      const title = cleanString(entry.title, 200) || "Untitled remote role";
      const jobType = cleanString(entry.job_type, 40) || "";
      return {
        id: `remotive:${cleanString(String(entry.id || index), 60) || index}`,
        title,
        organization: cleanString(entry.company_name, 150),
        location: cleanString(entry.candidate_required_location, 150) || "Remote",
        url: cleanString(entry.url, 500),
        source: "remotive",
        salaryText: cleanString(entry.salary, 100),
        remote: true,
        kind: /contract|freelance/i.test(jobType) ? "contract" as const : "employment" as const,
        description: stripHtml(entry.description),
        score: 0,
        status: "new" as const,
        discoveredAt
      };
    });
}

export function parseArbeitnowJobs(data: unknown): OpportunityRecord[] {
  const jobs = data && typeof data === "object" ? (data as Record<string, unknown>).data : undefined;
  if (!Array.isArray(jobs)) return [];
  const discoveredAt = new Date().toISOString();
  return jobs
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).title === "string"))
    .slice(0, 20)
    .map((entry, index) => {
      const title = cleanString(entry.title, 200) || "Untitled role";
      const location = cleanString(entry.location, 150);
      const description = stripHtml(entry.description);
      return {
        id: `arbeitnow:${cleanString(entry.slug, 80) || index}`,
        title,
        organization: cleanString(entry.company_name, 150),
        location,
        url: cleanString(entry.url, 500),
        source: "arbeitnow",
        remote: Boolean(entry.remote) || /remote/i.test(`${title} ${location || ""}`),
        kind: "employment" as const,
        description,
        score: 0,
        status: "new" as const,
        discoveredAt
      };
    });
}

const OPEN_JOB_API_SOURCES: Array<{ name: string; url: string; parse: (data: unknown) => OpportunityRecord[] }> = [
  { name: "remoteok", url: "https://remoteok.com/api", parse: parseRemoteOkJobs },
  { name: "remotive", url: "https://remotive.com/api/remote-jobs?limit=20", parse: parseRemotiveJobs },
  { name: "arbeitnow", url: "https://www.arbeitnow.com/api/job-board-api", parse: parseArbeitnowJobs }
];

export async function discoverOpenJobApis(env: Env): Promise<OpportunityRecord[]> {
  if ((env.OPEN_JOB_APIS_ENABLED || "").toLowerCase() !== "true") return [];
  const discovered: OpportunityRecord[] = [];
  const known = new Set((await listOpportunities(env)).map((item) => item.normalizedUrl).filter((value): value is string => Boolean(value)));
  for (const source of OPEN_JOB_API_SOURCES) {
    try {
      const response = await fetch(source.url, {
        signal: AbortSignal.timeout(8000),
        headers: { Accept: "application/json", "User-Agent": "cloudflare-personal-agent/1.0" }
      });
      if (!response.ok) continue;
      const text = await readFeed(response, 1024 * 1024);
      const items = source.parse(JSON.parse(text));
      for (const item of items) {
        const normalized = normalizeOpportunityUrl(item.url);
        if (normalized && known.has(normalized)) continue;
        try {
          const saved = await saveOpportunity(env, item);
          if (normalized) known.add(normalized);
          discovered.push(saved);
        } catch (error) {
          if (error instanceof PreFilterRejectedError) continue;
          throw error;
        }
      }
    } catch {
      console.error(JSON.stringify({ event: "open_job_api_failed", source: source.name }));
    }
  }
  return discovered;
}
