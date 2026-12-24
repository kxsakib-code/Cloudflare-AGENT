import type { DocumentCategory, Env } from "./types";
import { stateStub } from "./state";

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

const DEFAULT_FOLDER_NAME = "Personal Agent";
const APP_FOLDER_TAG = "sakib-personal-agent";

export const CATEGORY_FOLDER_NAMES: Record<DocumentCategory, string> = {
  resume: "01 - Resumes & CVs",
  certificate: "02 - Certificates & Credentials",
  portfolio: "03 - Portfolio & Case Studies",
  contract: "05 - Active Contracts & Clients",
  other: "04 - Working & Misc"
};

export function normalizeDocumentCategory(category: string): DocumentCategory {
  if (category === "resume" || category === "certificate" || category === "portfolio" || category === "contract") {
    return category;
  }
  return "other";
}

export function folderNameForCategory(category: string): string {
  return CATEGORY_FOLDER_NAMES[normalizeDocumentCategory(category)];
}

let cachedToken: CachedToken | null = null;
let cachedFolder: { id: string; credentialKey: string } | null = null;
const cachedCategoryFolders = new Map<string, string>();

async function readPersistentFolderId(env: Env, cacheKey: string): Promise<string | null> {
  if (!env.AGENT_STATE) return null;
  try {
    const res = await stateStub(env).fetch("https://state/drive-folders");
    if (!res.ok) return null;
    const map = await res.json<Record<string, string>>();
    const id = map?.[cacheKey];
    return typeof id === "string" && isValidDriveFileId(id) ? id : null;
  } catch {
    return null;
  }
}

async function writePersistentFolderId(env: Env, cacheKey: string, folderId: string): Promise<void> {
  if (!env.AGENT_STATE || !isValidDriveFileId(folderId)) return;
  try {
    await stateStub(env).fetch("https://state/drive-folders", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cacheKey, folderId })
    });
  } catch {
    // Non-fatal cache write error
  }
}

async function invalidateFolderCaches(env: Env, prefix: string): Promise<void> {
  if (cachedFolder && prefix.startsWith(cachedFolder.credentialKey)) {
    cachedFolder = null;
  }
  for (const key of [...cachedCategoryFolders.keys()]) {
    if (key.startsWith(prefix)) cachedCategoryFolders.delete(key);
  }
  if (!env.AGENT_STATE) return;
  try {
    await stateStub(env).fetch("https://state/drive-folders", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix })
    });
  } catch {
    // Non-fatal cache invalidation error
  }
}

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

async function ensureAppFolderId(env: Env, token: string): Promise<string> {
  const credentialKey = await credentialFingerprint(env);
  if (cachedFolder && cachedFolder.credentialKey === credentialKey) {
    return cachedFolder.id;
  }
  const rootCacheKey = `${credentialKey}:root`;
  const persistedRootId = await readPersistentFolderId(env, rootCacheKey);
  if (persistedRootId) {
    cachedFolder = { id: persistedRootId, credentialKey };
    return persistedRootId;
  }

  const query = `mimeType = 'application/vnd.google-apps.folder' and name = '${DEFAULT_FOLDER_NAME}' and trashed = false and appProperties has { key='appFolder' and value='${APP_FOLDER_TAG}' }`;
  const searchUrl = `${DRIVE_FILES_URL}?q=${encodeURIComponent(query)}&fields=files(id)&pageSize=1`;
  const searchRes = await fetchWithTimeout(searchUrl, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` }
  });
  if (searchRes.ok) {
    const found = await searchRes.json() as { files?: Array<{ id?: string }> };
    const existingId = found.files?.[0]?.id;
    if (existingId && isValidDriveFileId(existingId)) {
      cachedFolder = { id: existingId, credentialKey };
      await writePersistentFolderId(env, rootCacheKey, existingId);
      return existingId;
    }
  }

  const createRes = await fetchWithTimeout(`${DRIVE_FILES_URL}?fields=id`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      name: DEFAULT_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
      appProperties: { appFolder: APP_FOLDER_TAG }
    })
  });
  if (!createRes.ok) {
    const detail = await readSafeGoogleError(createRes);
    throw new Error(`Google Drive folder creation failed (HTTP ${createRes.status}${detail ? `: ${detail}` : ""}).`);
  }
  const created = await createRes.json() as { id?: string };
  if (!created.id || !isValidDriveFileId(created.id)) {
    throw new Error("Google Drive returned an invalid folder ID.");
  }
  cachedFolder = { id: created.id, credentialKey };
  await writePersistentFolderId(env, rootCacheKey, created.id);
  return created.id;
}

async function ensureCategoryFolderId(env: Env, token: string, rootFolderId: string, category: string): Promise<string> {
  const normalizedCategory = normalizeDocumentCategory(category);
  const credentialKey = await credentialFingerprint(env);
  const cacheKey = `${credentialKey}:${rootFolderId}:${normalizedCategory}`;
  const cached = cachedCategoryFolders.get(cacheKey);
  if (cached) return cached;
  const persisted = await readPersistentFolderId(env, cacheKey);
  if (persisted) {
    cachedCategoryFolders.set(cacheKey, persisted);
    return persisted;
  }

  const folderName = folderNameForCategory(normalizedCategory);
  const query = `mimeType = 'application/vnd.google-apps.folder' and '${rootFolderId}' in parents and trashed = false and appProperties has { key='categoryFolder' and value='${normalizedCategory}' }`;
  const searchUrl = `${DRIVE_FILES_URL}?q=${encodeURIComponent(query)}&fields=files(id)&pageSize=1`;
  const searchRes = await fetchWithTimeout(searchUrl, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` }
  });
  if (searchRes.ok) {
    const found = await searchRes.json() as { files?: Array<{ id?: string }> };
    const existingId = found.files?.[0]?.id;
    if (existingId && isValidDriveFileId(existingId)) {
      cachedCategoryFolders.set(cacheKey, existingId);
      await writePersistentFolderId(env, cacheKey, existingId);
      return existingId;
    }
  }

  const createRes = await fetchWithTimeout(`${DRIVE_FILES_URL}?fields=id`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: "application/vnd.google-apps.folder",
      parents: [rootFolderId],
      appProperties: { appFolder: APP_FOLDER_TAG, categoryFolder: normalizedCategory }
    })
  });
  if (!createRes.ok) {
    const detail = await readSafeGoogleError(createRes);
    throw new Error(`Google Drive category folder creation failed (HTTP ${createRes.status}${detail ? `: ${detail}` : ""}).`);
  }
  const created = await createRes.json() as { id?: string };
  if (!created.id || !isValidDriveFileId(created.id)) {
    throw new Error("Google Drive returned an invalid category folder ID.");
  }
  cachedCategoryFolders.set(cacheKey, created.id);
  await writePersistentFolderId(env, cacheKey, created.id);
  return created.id;
}

export async function uploadDriveFile(
  env: Env,
  input: { name: string; contentType: string; bytes: Uint8Array; category: string; appId: string }
): Promise<{ fileId: string }> {
  const config = requireDriveConfig(env);
  const token = await getAccessToken(env);
  const credentialKey = await credentialFingerprint(env);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const rootFolderId = config.folderId || await ensureAppFolderId(env, token);
    const targetFolderId = await ensureCategoryFolderId(env, token, rootFolderId, input.category);
    const boundary = `agent-${crypto.randomUUID().replace(/-/g, "")}`;
    const metadata: { name: string; mimeType: string; parents?: string[]; appProperties: Record<string, string> } = {
      name: input.name.slice(0, 180),
      mimeType: input.contentType,
      parents: [targetFolderId],
      appProperties: {
        appId: input.appId,
        category: normalizeDocumentCategory(input.category)
      }
    };

    const body = buildMultipartUploadBody(metadata, input.bytes, input.contentType, boundary);
    const response = await fetchWithTimeout(DRIVE_UPLOAD_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`
      },
      body
    });
    if (response.status === 404 && attempt === 0 && !config.folderId) {
      await invalidateFolderCaches(env, credentialKey);
      continue;
    }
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
  throw new Error("Google Drive upload failed after refreshing cached folder metadata.");
}

export async function moveDriveFileToCategory(
  env: Env,
  fileId: string,
  category: string
): Promise<{ moved: boolean; targetFolder: string }> {
  if (!isValidDriveFileId(fileId)) throw new Error("invalid document storage key");
  const config = requireDriveConfig(env);
  const token = await getAccessToken(env);
  const credentialKey = await credentialFingerprint(env);
  const targetFolder = folderNameForCategory(category);

  const metaRes = await fetchWithTimeout(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?fields=id,parents`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` }
  });
  if (metaRes.status === 404) return { moved: false, targetFolder };
  if (!metaRes.ok) {
    const detail = await readSafeGoogleError(metaRes);
    throw new Error(`Google Drive metadata check failed (HTTP ${metaRes.status}${detail ? `: ${detail}` : ""}).`);
  }
  const meta = await metaRes.json() as { parents?: string[] };
  const currentParents = Array.isArray(meta.parents) ? meta.parents.filter((p) => isValidDriveFileId(p)) : [];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const rootFolderId = config.folderId || await ensureAppFolderId(env, token);
    const targetFolderId = await ensureCategoryFolderId(env, token, rootFolderId, category);
    if (currentParents.length === 1 && currentParents[0] === targetFolderId) {
      return { moved: false, targetFolder };
    }

    const removeParents = currentParents.filter((p) => p !== targetFolderId).join(",");
    const params = new URLSearchParams({ addParents: targetFolderId, fields: "id,parents" });
    if (removeParents) params.set("removeParents", removeParents);

    const patchRes = await fetchWithTimeout(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?${params.toString()}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` }
    });
    if (patchRes.status === 404 && attempt === 0 && !config.folderId) {
      await invalidateFolderCaches(env, credentialKey);
      continue;
    }
    if (!patchRes.ok) {
      const detail = await readSafeGoogleError(patchRes);
      throw new Error(`Google Drive file move failed (HTTP ${patchRes.status}${detail ? `: ${detail}` : ""}).`);
    }
    return { moved: true, targetFolder };
  }
  return { moved: false, targetFolder };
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
