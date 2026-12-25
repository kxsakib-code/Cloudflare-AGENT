import type { DocumentCategory, Env, PrivateDocument } from "./types";
import { stateStub } from "./state";
import { CATEGORY_FOLDER_NAMES, deleteDriveFile, getDriveFile, moveDriveFileToCategory, uploadDriveFile } from "./google-drive";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/csv",
  "text/markdown",
  "application/json",
  "image/png",
  "image/jpeg",
  "image/webp",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav"
]);

export function nextDocumentVersion(existing: PrivateDocument[], name: string, category: PrivateDocument["category"]): { version: number; previousVersionId?: string } {
  const normalizedName = name.trim().toLocaleLowerCase();
  const versions = existing.filter((document) => document.category === category && document.name.trim().toLocaleLowerCase() === normalizedName)
    .sort((left, right) => (right.version || 1) - (left.version || 1) || Date.parse(right.createdAt) - Date.parse(left.createdAt));
  return { version: versions.length ? (versions[0].version || 1) + 1 : 1, previousVersionId: versions[0]?.id };
}

export async function listDocuments(env: Env): Promise<PrivateDocument[]> {
  return await stateStub(env).fetch("https://state/documents").then((response) => response.json<PrivateDocument[]>());
}

export async function downloadDocument(id: string, env: Env): Promise<Response> {
  const document = (await listDocuments(env)).find((item) => item.id === id);
  if (!document) return Response.json({ error: "Document not found" }, { status: 404 });
  const object = await getDriveFile(env, document.key);
  if (!object) return Response.json({ error: "Document object is missing" }, { status: 404 });
  const safeName = document.name.replace(/[\r\n"\\]/g, "_").slice(0, 180);
  const headers: Record<string, string> = {
    "Content-Type": document.contentType,
    "Content-Disposition": `attachment; filename="${safeName}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  };
  if (object.size !== null) headers["Content-Length"] = String(object.size);
  return new Response(object.body, { headers });
}

export function validateDocumentBytes(contentType: string, bytes: Uint8Array): void {
  if (!ALLOWED_TYPES.has(contentType)) {
    throw new Error("unsupported file type; supported: PDF, DOCX, TXT/CSV/JSON/MD, PNG/JPEG/WebP, MP4/MOV/WebM, OGG/MP3/WAV/M4A");
  }
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new Error("file must be between 1 byte and 10 MB");
  }
  const prefix = bytes.subarray(0, 12);
  if (contentType === "application/pdf" && new TextDecoder().decode(prefix.slice(0, 4)) !== "%PDF") {
    throw new Error("file content does not match PDF type");
  }
  if (contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && !(prefix[0] === 0x50 && prefix[1] === 0x4b)) {
    throw new Error("file content does not match DOCX type");
  }
  if (contentType === "text/plain" || contentType === "text/csv" || contentType === "text/markdown" || contentType === "application/json") {
    try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { throw new Error("text file must be valid UTF-8"); }
  }
  if (contentType === "image/png" && !(prefix[0] === 0x89 && prefix[1] === 0x50 && prefix[2] === 0x4e && prefix[3] === 0x47)) {
    throw new Error("file content does not match PNG image type");
  }
  if (contentType === "image/jpeg" && !(prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff)) {
    throw new Error("file content does not match JPEG image type");
  }
  if (contentType === "image/webp" && !(prefix.byteLength >= 12 && prefix[0] === 0x52 && prefix[1] === 0x49 && prefix[2] === 0x46 && prefix[3] === 0x46 && prefix[8] === 0x57 && prefix[9] === 0x45 && prefix[10] === 0x42 && prefix[11] === 0x50)) {
    throw new Error("file content does not match WebP image type");
  }
  if ((contentType === "video/mp4" || contentType === "video/quicktime" || contentType === "audio/mp4") && !(prefix.byteLength >= 8 && prefix[4] === 0x66 && prefix[5] === 0x74 && prefix[6] === 0x79 && prefix[7] === 0x70)) {
    throw new Error("file content does not match MP4/MOV media type");
  }
  if (contentType === "video/webm" && !(prefix.byteLength >= 4 && prefix[0] === 0x1a && prefix[1] === 0x45 && prefix[2] === 0xdf && prefix[3] === 0xa3)) {
    throw new Error("file content does not match WebM video type");
  }
  if (contentType === "audio/ogg" && new TextDecoder().decode(prefix.slice(0, 4)) !== "OggS") {
    throw new Error("file content does not match OGG audio type");
  }
  if (contentType === "audio/wav" && !(prefix.byteLength >= 12 && prefix[0] === 0x52 && prefix[1] === 0x49 && prefix[2] === 0x46 && prefix[3] === 0x46 && prefix[8] === 0x57 && prefix[9] === 0x41 && prefix[10] === 0x56 && prefix[11] === 0x45)) {
    throw new Error("file content does not match WAV audio type");
  }
}

export async function saveDocumentFromBytes(
  env: Env,
  input: { name: string; contentType: string; bytes: Uint8Array; category: DocumentCategory }
): Promise<PrivateDocument> {
  const safeName = input.name.replace(/[\r\n"/\\]/g, "_").trim().slice(0, 180) || "uploaded-file";
  if (!["resume", "certificate", "portfolio", "contract", "other"].includes(input.category)) {
    throw new Error("invalid document category");
  }
  validateDocumentBytes(input.contentType, input.bytes);

  const versions = nextDocumentVersion(await listDocuments(env), safeName, input.category);
  const id = crypto.randomUUID();
  const { fileId } = await uploadDriveFile(env, {
    name: safeName,
    contentType: input.contentType,
    bytes: input.bytes,
    category: input.category,
    appId: id
  });

  const document: PrivateDocument = {
    id, key: fileId, name: safeName, contentType: input.contentType, size: input.bytes.byteLength,
    category: input.category, createdAt: new Date().toISOString(), ...versions
  };
  const result = await stateStub(env).fetch("https://state/documents", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(document)
  });
  if (!result.ok) {
    await deleteDriveFile(env, fileId).catch(() => undefined);
    throw new Error("document metadata could not be saved; upload rolled back");
  }
  return document;
}

export async function uploadDocument(request: Request, env: Env): Promise<PrivateDocument> {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new Error("file is required");
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) throw new Error("file must be between 1 byte and 10 MB");
  if (file.name.length > 180) throw new Error("file name is too long");

  const category = String(form.get("category") || "other");
  if (!["resume", "certificate", "portfolio", "contract", "other"].includes(category)) throw new Error("invalid document category");

  const bytes = new Uint8Array(await file.arrayBuffer());
  return saveDocumentFromBytes(env, {
    name: file.name,
    contentType: file.type,
    bytes,
    category: category as DocumentCategory
  });
}

export async function deleteDocument(id: string, env: Env): Promise<void> {
  const documents = await listDocuments(env);
  const document = documents.find((item) => item.id === id);
  if (!document) return;
  await deleteDriveFile(env, document.key);
  await stateStub(env).fetch("https://state/documents", {
    method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id })
  });
}

export async function organizeDocumentsInDrive(env: Env): Promise<{
  total: number;
  moved: number;
  alreadyOrganized: number;
  folders: typeof CATEGORY_FOLDER_NAMES;
}> {
  const documents = await listDocuments(env);
  let moved = 0;
  let alreadyOrganized = 0;
  for (const doc of documents) {
    const res = await moveDriveFileToCategory(env, doc.key, doc.category);
    if (res.moved) moved += 1;
    else alreadyOrganized += 1;
  }
  return { total: documents.length, moved, alreadyOrganized, folders: CATEGORY_FOLDER_NAMES };
}
