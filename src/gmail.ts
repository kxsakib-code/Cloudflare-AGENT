import type { Env } from "./types";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const GMAIL_TIMEOUT_MS = 15000;

interface CachedToken {
  accessToken: string;
  expiresAt: number;
  credentialKey: string;
}

export interface GmailAttachment {
  name: string;
  contentType: string;
  bytes: Uint8Array;
}

export const TRUSTED_JOB_ALERT_DOMAINS = [
  "remoteok.com",
  "remotive.com",
  "weworkremotely.com",
  "wellfound.com",
  "himalayas.app",
  "workingnomads.com",
  "toptal.com",
  "upwork.com",
  "fiverr.com",
  "linkedin.com",
  "indeed.com",
  "glassdoor.com",
  "bdjobs.com",
  "chakri.com"
] as const;

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
  messageIdHeader?: string;
  referencesHeader?: string;
  bodyText?: string;
}

export function buildTrustedJobAlertQuery(customQuery?: string): string {
  if (customQuery?.trim()) return customQuery.trim().slice(0, 350);
  const fromClauses = TRUSTED_JOB_ALERT_DOMAINS.map((domain) => `from:${domain}`).join(" OR ");
  return `in:inbox is:unread newer_than:3d -from:me (${fromClauses})`;
}

let cachedToken: CachedToken | null = null;

function resolveRefreshToken(env: Env): string {
  return (env.GMAIL_REFRESH_TOKEN || env.GOOGLE_REFRESH_TOKEN || "").trim();
}

export function isGmailConfigured(env: Env): boolean {
  return Boolean(
    (env.GMAIL_ENABLED || "").toLowerCase() === "true" &&
    env.GOOGLE_CLIENT_ID?.trim() &&
    env.GOOGLE_CLIENT_SECRET?.trim() &&
    resolveRefreshToken(env)
  );
}

async function credentialFingerprint(env: Env): Promise<string> {
  const material = `gmail:${env.GOOGLE_CLIENT_ID?.trim() || ""}:${resolveRefreshToken(env)}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function fetchWithTimeout(input: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GMAIL_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readSafeGoogleError(response: Response): Promise<string> {
  try {
    const data = await response.json() as { error?: string | { status?: string; errors?: Array<{ reason?: string }> } };
    if (typeof data.error === "string") return data.error.slice(0, 60);
    const reason = data.error?.errors?.[0]?.reason || data.error?.status;
    return typeof reason === "string" ? reason.slice(0, 60) : "";
  } catch {
    return "";
  }
}

async function getAccessToken(env: Env): Promise<string> {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const refreshToken = resolveRefreshToken(env);
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Gmail API is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN (or GOOGLE_REFRESH_TOKEN).");
  }

  const credentialKey = await credentialFingerprint(env);
  const now = Date.now();
  if (cachedToken && cachedToken.credentialKey === credentialKey && cachedToken.expiresAt - 60_000 > now) {
    return cachedToken.accessToken;
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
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
    throw new Error(`Gmail authorization failed (HTTP ${response.status}${detail ? `: ${detail}` : ""}). Verify Gmail OAuth scopes and refresh token.`);
  }
  const payload = await response.json() as { access_token?: string; expires_in?: number };
  if (!payload.access_token || typeof payload.access_token !== "string") {
    cachedToken = null;
    throw new Error("Gmail authorization response was invalid.");
  }
  const expiresInMs = Math.max(60, Number(payload.expires_in) || 3600) * 1000;
  cachedToken = {
    accessToken: payload.access_token,
    expiresAt: now + expiresInMs,
    credentialKey
  };
  return payload.access_token;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    let chunk = "";
    for (let j = 0; j < slice.length; j += 1) chunk += String.fromCharCode(slice[j]);
    binary += chunk;
  }
  return btoa(binary);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function wrapBase64(encoded: string): string {
  const lines: string[] = [];
  for (let i = 0; i < encoded.length; i += 76) {
    lines.push(encoded.slice(i, i + 76));
  }
  return lines.join("\r\n");
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeMimeHeader(value: string): string {
  const clean = sanitizeHeader(value);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${bytesToBase64(new TextEncoder().encode(clean))}?=`;
}

function safeFilename(name: string): string {
  return sanitizeHeader(name).replace(/["\\]/g, "_").slice(0, 120) || "attachment";
}

function safeMimeType(contentType: string): string {
  const clean = sanitizeHeader(contentType);
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(clean) ? clean : "application/octet-stream";
}

export function buildGmailMimeMessage(input: {
  to: string;
  subject: string;
  body: string;
  from?: string;
  inReplyTo?: string;
  references?: string;
  attachments?: GmailAttachment[];
  boundary?: string;
}): string {
  const headers: string[] = [];
  if (input.from?.trim()) headers.push(`From: ${sanitizeHeader(input.from)}`);
  headers.push(`To: ${sanitizeHeader(input.to)}`);
  headers.push(`Subject: ${encodeMimeHeader(input.subject)}`);
  if (input.inReplyTo?.trim()) headers.push(`In-Reply-To: ${sanitizeHeader(input.inReplyTo)}`);
  if (input.references?.trim()) headers.push(`References: ${sanitizeHeader(input.references)}`);
  else if (input.inReplyTo?.trim()) headers.push(`References: ${sanitizeHeader(input.inReplyTo)}`);
  headers.push("MIME-Version: 1.0");

  const attachments = input.attachments || [];
  if (!attachments.length) {
    headers.push("Content-Type: text/plain; charset=UTF-8");
    headers.push("Content-Transfer-Encoding: base64");
    const bodyB64 = wrapBase64(bytesToBase64(new TextEncoder().encode(input.body)));
    return `${headers.join("\r\n")}\r\n\r\n${bodyB64}\r\n`;
  }

  const boundary = sanitizeHeader(input.boundary || `agent-mail-${crypto.randomUUID().replace(/-/g, "")}`);
  headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

  const parts: string[] = [];
  parts.push(
    `--${boundary}\r\n` +
    `Content-Type: text/plain; charset=UTF-8\r\n` +
    `Content-Transfer-Encoding: base64\r\n\r\n` +
    `${wrapBase64(bytesToBase64(new TextEncoder().encode(input.body)))}\r\n`
  );

  for (const attachment of attachments) {
    const filename = safeFilename(attachment.name);
    const mimeType = safeMimeType(attachment.contentType);
    parts.push(
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType}; name="${filename}"\r\n` +
      `Content-Disposition: attachment; filename="${filename}"\r\n` +
      `Content-Transfer-Encoding: base64\r\n\r\n` +
      `${wrapBase64(bytesToBase64(attachment.bytes))}\r\n`
    );
  }

  parts.push(`--${boundary}--\r\n`);
  return `${headers.join("\r\n")}\r\n\r\n${parts.join("")}`;
}

export async function sendGmailMessage(
  env: Env,
  input: {
    to: string;
    subject: string;
    body: string;
    from?: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string;
    attachments?: GmailAttachment[];
  }
): Promise<{ messageId: string; threadId: string }> {
  if (!isGmailConfigured(env)) {
    throw new Error("Gmail API is not enabled or configured.");
  }
  const token = await getAccessToken(env);
  const mime = buildGmailMimeMessage(input);
  const raw = bytesToBase64Url(new TextEncoder().encode(mime));
  const payloadBody: { raw: string; threadId?: string } = { raw };
  if (input.threadId?.trim()) payloadBody.threadId = input.threadId.trim();

  const response = await fetchWithTimeout(`${GMAIL_API_BASE}/messages/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payloadBody)
  });
  if (!response.ok) {
    const detail = await readSafeGoogleError(response);
    throw new Error(`Gmail send failed (HTTP ${response.status}${detail ? `: ${detail}` : ""}).`);
  }
  const payload = await response.json() as { id?: string; threadId?: string };
  if (!payload.id || typeof payload.id !== "string") {
    throw new Error("Gmail send returned an invalid message ID.");
  }
  return {
    messageId: payload.id,
    threadId: typeof payload.threadId === "string" && payload.threadId ? payload.threadId : (input.threadId || "")
  };
}

function headerValue(headers: Array<{ name?: string; value?: string }> | undefined, name: string): string {
  const target = name.toLowerCase();
  const match = (headers || []).find((header) => header.name?.toLowerCase() === target);
  return typeof match?.value === "string" ? match.value.slice(0, 300) : "";
}

interface RawGmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: RawGmailPart[];
}

function decodeBase64UrlUtf8(data?: string): string {
  if (!data || typeof data !== "string") return "";
  try {
    const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

function extractPlainTextBody(payload?: RawGmailPart): string {
  if (!payload) return "";
  if (payload.mimeType?.toLowerCase() === "text/plain" && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).slice(0, 3000);
  }
  for (const part of payload.parts || []) {
    const found = extractPlainTextBody(part);
    if (found) return found;
  }
  if (!payload.parts?.length && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 3000);
  }
  return "";
}

interface RawGmailMessage {
  id?: string;
  threadId?: string;
  snippet?: string;
  payload?: RawGmailPart & { headers?: Array<{ name?: string; value?: string }> };
}

function toMessageSummary(msg: RawGmailMessage, fallbackId = "", fallbackThreadId = ""): GmailMessageSummary {
  const headers = msg.payload?.headers;
  return {
    id: msg.id || fallbackId,
    threadId: msg.threadId || fallbackThreadId,
    from: headerValue(headers, "From"),
    subject: headerValue(headers, "Subject") || "(no subject)",
    date: headerValue(headers, "Date"),
    snippet: typeof msg.snippet === "string" ? msg.snippet.slice(0, 300) : "",
    messageIdHeader: headerValue(headers, "Message-ID") || undefined,
    referencesHeader: headerValue(headers, "References") || undefined,
    bodyText: extractPlainTextBody(msg.payload) || undefined
  };
}

export async function listRecentGmailMessages(
  env: Env,
  options: { query?: string; maxResults?: number; includeBody?: boolean } = {}
): Promise<GmailMessageSummary[]> {
  if (!isGmailConfigured(env)) {
    throw new Error("Gmail API is not enabled or configured.");
  }
  const token = await getAccessToken(env);
  const maxResults = Math.min(20, Math.max(1, Math.floor(Number(options.maxResults) || 10)));
  const query = (options.query || "newer_than:7d").trim().slice(0, 400);

  const listUrl = `${GMAIL_API_BASE}/messages?q=${encodeURIComponent(query)}&maxResults=${maxResults}`;
  const listRes = await fetchWithTimeout(listUrl, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!listRes.ok) {
    const detail = await readSafeGoogleError(listRes);
    throw new Error(`Gmail inbox read failed (HTTP ${listRes.status}${detail ? `: ${detail}` : ""}).`);
  }
  const listData = await listRes.json() as { messages?: Array<{ id?: string; threadId?: string }> };
  const refs = (listData.messages || []).filter((item): item is { id: string; threadId?: string } => typeof item.id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(item.id)).slice(0, maxResults);

  const summaries: GmailMessageSummary[] = [];
  for (const ref of refs) {
    const detailUrl = options.includeBody
      ? `${GMAIL_API_BASE}/messages/${encodeURIComponent(ref.id)}?format=full`
      : `${GMAIL_API_BASE}/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID`;
    const detailRes = await fetchWithTimeout(detailUrl, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!detailRes.ok) continue;
    const msg = await detailRes.json() as RawGmailMessage;
    summaries.push(toMessageSummary(msg, ref.id, ref.threadId || ""));
  }
  return summaries;
}

export async function getGmailThreadMessages(env: Env, threadId: string): Promise<GmailMessageSummary[]> {
  if (!isGmailConfigured(env)) {
    throw new Error("Gmail API is not enabled or configured.");
  }
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(threadId)) return [];
  const token = await getAccessToken(env);
  const res = await fetchWithTimeout(`${GMAIL_API_BASE}/threads/${encodeURIComponent(threadId)}?format=full`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) return [];
  const data = await res.json() as { id?: string; messages?: RawGmailMessage[] };
  return (data.messages || [])
    .filter((m) => typeof m.id === "string" && m.id)
    .map((m) => toMessageSummary(m, m.id || "", data.id || threadId));
}

export async function listAlertGmailMessages(env: Env, maxResults = 5): Promise<GmailMessageSummary[]> {
  const query = buildTrustedJobAlertQuery(env.GMAIL_ALERT_QUERY);
  return listRecentGmailMessages(env, { query, maxResults, includeBody: true });
}
