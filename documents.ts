import type { Env, PrivateDocument } from "./types";
import { stateStub } from "./state";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain"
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
  const object = await env.PROFILE_ASSETS.get(document.key);
  if (!object) return Response.json({ error: "Document object is missing" }, { status: 404 });
  const safeName = document.name.replace(/[\r\n"\\]/g, "_").slice(0, 180);
  return new Response(object.body, { headers: {
    "Content-Type": document.contentType,
    "Content-Length": String(object.size),
    "Content-Disposition": `attachment; filename="${safeName}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  } });
}

export async function uploadDocument(request: Request, env: Env): Promise<PrivateDocument> {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new Error("file is required");
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) throw new Error("file must be between 1 byte and 10 MB");
  if (file.name.length > 180) throw new Error("file name is too long");

  const category = String(form.get("category") || "other");
  if (!["resume", "certificate", "portfolio", "other"].includes(category)) throw new Error("invalid document category");
  if (!ALLOWED_TYPES.has(file.type)) throw new Error("only PDF, DOCX, and text files are supported");

  const prefix = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (file.type === "application/pdf" && new TextDecoder().decode(prefix.slice(0, 4)) !== "%PDF") throw new Error("file content does not match PDF type");
  if (file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && !(prefix[0] === 0x50 && prefix[1] === 0x4b)) throw new Error("file content does not match DOCX type");
  if (file.type === "text/plain") {
    try { new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw new Error("text file must be valid UTF-8"); }
  }

  const versions = nextDocumentVersion(await listDocuments(env), file.name, category as PrivateDocument["category"]);
  const id = crypto.randomUUID();
  const key = `private/${id}/${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  await env.PROFILE_ASSETS.put(key, file.stream(), {
    httpMetadata: { contentType: file.type },
    customMetadata: { category, originalName: file.name.slice(0, 180) }
  });

  const document: PrivateDocument = {
    id, key, name: file.name, contentType: file.type, size: file.size,
    category: category as PrivateDocument["category"], createdAt: new Date().toISOString(), ...versions
  };
  const result = await stateStub(env).fetch("https://state/documents", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(document)
  });
  if (!result.ok) {
    await env.PROFILE_ASSETS.delete(key);
    throw new Error("document metadata could not be saved; upload rolled back");
  }
  return document;
}

export async function deleteDocument(id: string, env: Env): Promise<void> {
  const documents = await listDocuments(env);
  const document = documents.find((item) => item.id === id);
  if (!document) return;
  await env.PROFILE_ASSETS.delete(document.key);
  await stateStub(env).fetch("https://state/documents", {
    method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id })
  });
}
