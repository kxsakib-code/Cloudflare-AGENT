import { unzipSync } from "fflate";
import { extractText, getDocumentProxy } from "unpdf";
import type { Env } from "./types";
import { listDocuments } from "./documents";
import { getDriveFile } from "./google-drive";

const MAX_EXTRACTED_CHARS = 30000;
const MAX_PDF_PAGES = 60;
const MAX_DOCX_XML_BYTES = 2 * 1024 * 1024;
const TEXT_TYPES = new Set(["text/plain", "text/csv", "text/markdown", "application/json"]);

function decodeXml(value: string): string {
  return value
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

export function extractDocxText(data: Uint8Array): { text: string; truncated: boolean } {
  const files = unzipSync(data, {
    filter: (file) => file.name === "word/document.xml" && file.originalSize <= MAX_DOCX_XML_BYTES
  });
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("DOCX main document is missing or exceeds the extraction limit");
  const source = new TextDecoder("utf-8", { fatal: true }).decode(xml);
  const text = decodeXml(source
    .replace(/<w:tab\b[^>]*\/?\s*>/g, "\t")
    .replace(/<w:br\b[^>]*\/?\s*>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]*>/g, ""))
    .replace(/[\t ]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text: text.slice(0, MAX_EXTRACTED_CHARS), truncated: text.length > MAX_EXTRACTED_CHARS };
}

export async function extractDocumentTextFromBytes(
  contentType: string,
  bytes: Uint8Array
): Promise<{ text: string; truncated: boolean; pages?: number }> {
  if (TEXT_TYPES.has(contentType)) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
    return { text: text.slice(0, MAX_EXTRACTED_CHARS), truncated: text.length > MAX_EXTRACTED_CHARS };
  }
  if (contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return extractDocxText(bytes);
  }
  if (contentType === "application/pdf") {
    const pdf = await getDocumentProxy(bytes);
    try {
      const pages = Math.min(pdf.numPages, MAX_PDF_PAGES);
      const result = await extractText(pdf, { mergePages: true, pages: Array.from({ length: pages }, (_, index) => index + 1) });
      const normalized = result.text.trim();
      if (!normalized) throw new Error("No selectable text was found. This may be a scanned PDF.");
      return { text: normalized.slice(0, MAX_EXTRACTED_CHARS), truncated: result.totalPages > pages || normalized.length > MAX_EXTRACTED_CHARS, pages: result.totalPages };
    } catch (error) {
      throw new Error(`PDF text extraction failed: ${error instanceof Error ? error.message.slice(0, 180) : "invalid PDF"}`);
    }
  }
  throw new Error("unsupported document type");
}

export async function extractDocumentText(env: Env, id: string): Promise<{ id: string; name: string; text: string; truncated: boolean; pages?: number }> {
  const document = (await listDocuments(env)).find((item) => item.id === id);
  if (!document) throw new Error("document not found");
  const object = await getDriveFile(env, document.key);
  if (!object) throw new Error("document object is missing");
  const bytes = new Uint8Array(await object.arrayBuffer());
  const extracted = await extractDocumentTextFromBytes(document.contentType, bytes);
  return { id, name: document.name, ...extracted };
}
