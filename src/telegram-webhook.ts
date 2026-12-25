import type { AgentMode, DocumentCategory, Env, MemoryCategory, MemoryItem, OpportunityRecord, PersonaSummary } from "./types";
import { buildTelegramDecisionKeyboard, processGmailInboxWatch, runAgent } from "./agent";
import { answerTelegramCallback, sendTelegramMessage } from "./notifications";
import { stateStub } from "./state";
import { constantTimeEqual } from "./security";
import { listDocuments, MAX_UPLOAD_BYTES, organizeDocumentsInDrive, saveDocumentFromBytes } from "./documents";
import { extractDocumentTextFromBytes } from "./document-text";
import { folderNameForCategory, isGoogleDriveConfigured } from "./google-drive";
import { isGmailConfigured, listRecentGmailMessages } from "./gmail";
import { consolidatePersona } from "./persona";
import { approveAndSend, isChannelReadyForSend, listCommunications, rejectCommunication, reviseCommunicationDraft } from "./communications";
import { listApplications, updateApplication } from "./applications";
import { updateOpportunity } from "./opportunities";
import { runAI } from "./providers";
import { analyzeImage, analyzeMultimodalMedia, type SupportedMediaMime } from "./vision";

interface TelegramPhotoSize {
  file_id: string;
  file_size?: number;
  width?: number;
  height?: number;
}

interface TelegramDocument {
  file_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

interface TelegramMediaFile {
  file_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
  duration?: number;
}

interface TelegramMessage {
  text?: string;
  caption?: string;
  chat?: { id?: number | string };
  photo?: TelegramPhotoSize[];
  document?: TelegramDocument;
  video?: TelegramMediaFile;
  video_note?: TelegramMediaFile;
  audio?: TelegramMediaFile;
  voice?: TelegramMediaFile;
}

interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
  callback_query?: {
    id?: string;
    from?: { id?: number | string };
    message?: { chat?: { id?: number | string }; message_id?: number; text?: string };
    data?: string;
  };
}

type ParsedCommand =
  | { kind: "help" }
  | { kind: "reset" }
  | { kind: "remember"; content: string }
  | { kind: "memories" }
  | { kind: "persona" }
  | { kind: "evolve" }
  | { kind: "drive"; action: string }
  | { kind: "inbox"; query: string }
  | { kind: "drafts" }
  | { kind: "approve"; prefix: string }
  | { kind: "reject"; prefix: string }
  | { kind: "agent"; mode: AgentMode; instruction: string; userTurn: string };

const MAX_INLINE_MEDIA_BYTES = 4 * 1024 * 1024;
const TEXT_EXTRACTABLE_MIMES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/csv",
  "text/markdown",
  "application/json"
]);
const MULTIMODAL_MIMES = new Set<SupportedMediaMime>([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "video/mp4",
  "video/webm",
  "video/quicktime"
]);

function inferMemoryCategory(content: string): MemoryCategory {
  if (/\b(salary|bdt|rate|compensation|pay|minimum|floor|budget|usd)\b/i.test(content)) return "salary_preferences";
  if (/\b(negotiat|contract|approval|deadline|scope|payment terms?)\b/i.test(content)) return "negotiation_rules";
  if (/\b(skill|stack|react|node|python|typescript|cloudflare|cctv|autocad|visio|network|dns|dhcp|vpn|vlan|windows server|active directory|ai|automation|security|elv|fire alarm)\b/i.test(content)) return "technical_skills";
  if (/\b(project|built|launched|portfolio|case study|fuglu|website|e-commerce)\b/i.test(content)) return "projects";
  if (/\b(worked|experience|company|employer|role|job history|years at|manager|engineer)\b/i.test(content)) return "work_history";
  if (/\b(service|package|deliverable|consulting)\b/i.test(content)) return "service_packages";
  if (/\b(prefer|remote|dhaka|hybrid|relocat|timezone|availability|notice)\b/i.test(content)) return "career_preferences";
  return "professional_profile";
}

function inferDocumentCategory(caption: string, fileName: string): DocumentCategory {
  const combined = `${caption} ${fileName}`.toLowerCase();
  if (/\b(cv|resume|curriculum vitae|biodata)\b/.test(combined)) return "resume";
  if (/\b(cert|certificate|diploma|license|credential|degree)\b/.test(combined)) return "certificate";
  if (/\b(portfolio|case study|project|demo|fuglu|showcase)\b/.test(combined)) return "portfolio";
  if (/\b(contract|sow|agreement|invoice|nda|proposal|client)\b/.test(combined)) return "contract";
  return "other";
}

function inferMimeType(declared: string | undefined, fileName: string, bytes: Uint8Array, fallbackMime: string): string {
  const prefix = bytes.subarray(0, 12);
  if (prefix.byteLength >= 4 && prefix[0] === 0x25 && prefix[1] === 0x50 && prefix[2] === 0x44 && prefix[3] === 0x46) return "application/pdf";
  if (prefix.byteLength >= 4 && prefix[0] === 0x89 && prefix[1] === 0x50 && prefix[2] === 0x4e && prefix[3] === 0x47) return "image/png";
  if (prefix.byteLength >= 3 && prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff) return "image/jpeg";
  if (prefix.byteLength >= 12 && prefix[0] === 0x52 && prefix[1] === 0x49 && prefix[2] === 0x46 && prefix[3] === 0x46 && prefix[8] === 0x57 && prefix[9] === 0x45 && prefix[10] === 0x42 && prefix[11] === 0x50) return "image/webp";
  if (prefix.byteLength >= 4 && new TextDecoder().decode(prefix.slice(0, 4)) === "OggS") return "audio/ogg";
  if (prefix.byteLength >= 12 && prefix[0] === 0x52 && prefix[1] === 0x49 && prefix[2] === 0x46 && prefix[3] === 0x46 && prefix[8] === 0x57 && prefix[9] === 0x41 && prefix[10] === 0x56 && prefix[11] === 0x45) return "audio/wav";
  if (prefix.byteLength >= 4 && prefix[0] === 0x1a && prefix[1] === 0x45 && prefix[2] === 0xdf && prefix[3] === 0xa3) return "video/webm";
  if (prefix.byteLength >= 8 && prefix[4] === 0x66 && prefix[5] === 0x74 && prefix[6] === 0x79 && prefix[7] === 0x70) {
    return declared?.startsWith("audio/") || /\.m4a$/i.test(fileName) ? "audio/mp4" : declared === "video/quicktime" || /\.mov$/i.test(fileName) ? "video/quicktime" : "video/mp4";
  }

  const cleanDeclared = (declared || "").split(";")[0].trim().toLowerCase();
  if (cleanDeclared === "image/jpg") return "image/jpeg";
  if (cleanDeclared === "audio/mp3") return "audio/mpeg";
  if (cleanDeclared === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || /\.docx$/i.test(fileName)) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (/\.csv$/i.test(fileName) || cleanDeclared === "text/csv") return "text/csv";
  if (/\.md$/i.test(fileName) || cleanDeclared === "text/markdown") return "text/markdown";
  if (/\.json$/i.test(fileName) || cleanDeclared === "application/json") return "application/json";
  if (/\.txt$/i.test(fileName) || cleanDeclared === "text/plain") return "text/plain";
  if (/\.mp3$/i.test(fileName) || cleanDeclared === "audio/mpeg") return "audio/mpeg";
  if (cleanDeclared && cleanDeclared !== "application/octet-stream") return cleanDeclared;
  return fallbackMime;
}

function defaultExtensionForMime(mime: string): string {
  const map: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "application/pdf": ".pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "text/plain": ".txt",
    "text/csv": ".csv",
    "text/markdown": ".md",
    "application/json": ".json",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
    "audio/wav": ".wav"
  };
  return map[mime] || "";
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("Content-Length") || 0);
  if (declared > maxBytes) throw new Error("Telegram file exceeds the 10 MB limit.");
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Telegram file exceeds the 10 MB limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

async function downloadTelegramFile(env: Env, fileId: string, declaredSize?: number): Promise<{ bytes: Uint8Array; filePath: string }> {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is not configured.");
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(fileId)) throw new Error("Invalid Telegram file identifier.");
  if (declaredSize && declaredSize > MAX_UPLOAD_BYTES) {
    throw new Error(`File is ${formatBytes(declaredSize)}, which exceeds the 10 MB Worker limit.`);
  }

  const infoUrl = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`;
  const infoRes = await fetch(infoUrl, { method: "GET", signal: AbortSignal.timeout(15000) });
  if (!infoRes.ok) throw new Error(`Could not inspect Telegram file (HTTP ${infoRes.status}).`);
  const info = await infoRes.json() as { ok?: boolean; result?: { file_path?: string; file_size?: number } };
  const filePath = info.result?.file_path || "";
  if (!info.ok || !filePath || filePath.includes("..") || /^https?:/i.test(filePath) || !/^[A-Za-z0-9_./-]{1,300}$/.test(filePath)) {
    throw new Error("Telegram returned an invalid file path.");
  }
  if (info.result?.file_size && info.result.file_size > MAX_UPLOAD_BYTES) {
    throw new Error(`File is ${formatBytes(info.result.file_size)}, which exceeds the 10 MB limit.`);
  }

  const cleanPath = filePath.replace(/^\/+/, "");
  const fileUrl = `https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${cleanPath}`;
  const fileRes = await fetch(fileUrl, { method: "GET", signal: AbortSignal.timeout(20000) });
  if (!fileRes.ok) throw new Error(`Could not download Telegram file (HTTP ${fileRes.status}).`);
  const bytes = await readBoundedBytes(fileRes, MAX_UPLOAD_BYTES);
  return { bytes, filePath: cleanPath };
}

function parseMessage(text: string): ParsedCommand {
  const trimmed = text.trim();
  const command = trimmed.match(/^\/(career|outsourcing|portfolio|help|start|reset|remember|memories|persona|evolve|drive|inbox|drafts|approve|reject)(?:@[^\s]+)?(?:\s+([\s\S]*))?$/i);
  if (command) {
    const name = command[1].toLowerCase();
    const arg = (command[2] || "").trim();
    if (name === "help" || name === "start") return { kind: "help" };
    if (name === "reset") return { kind: "reset" };
    if (name === "remember") return { kind: "remember", content: arg };
    if (name === "memories") return { kind: "memories" };
    if (name === "persona") return { kind: "persona" };
    if (name === "evolve") return { kind: "evolve" };
    if (name === "drive") return { kind: "drive", action: arg.toLowerCase() };
    if (name === "inbox") return { kind: "inbox", query: arg };
    if (name === "drafts") return { kind: "drafts" };
    if (name === "approve") return { kind: "approve", prefix: arg };
    if (name === "reject") return { kind: "reject", prefix: arg };
    const instruction = arg || "Review my current priorities and suggest my next safe actions.";
    return { kind: "agent", mode: name as AgentMode, instruction, userTurn: trimmed };
  }
  return {
    kind: "agent",
    mode: "career",
    instruction: `Reply conversationally to my message. Answer questions and help with career, work, and planning using my approved profile, evolving owner persona, and shared short-term working memory across Telegram and Dashboard. Do not contact anyone or make commitments.\n\nMy message:\n${trimmed}`,
    userTurn: trimmed
  };
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function extractTelegramAttachment(message: TelegramMessage): {
  kind: "photo" | "document" | "video" | "audio" | "voice";
  fileId: string;
  fileSize?: number;
  fileName?: string;
  declaredMime?: string;
  fallbackMime: string;
} | null {
  if (Array.isArray(message.photo) && message.photo.length) {
    const sorted = [...message.photo].sort((a, b) => (b.file_size || 0) - (a.file_size || 0));
    const preferred = sorted.find((p) => !p.file_size || p.file_size <= MAX_INLINE_MEDIA_BYTES) || sorted[sorted.length - 1];
    if (preferred?.file_id) {
      return {
        kind: "photo",
        fileId: preferred.file_id,
        fileSize: preferred.file_size,
        fileName: `telegram-photo-${Date.now()}.jpg`,
        declaredMime: "image/jpeg",
        fallbackMime: "image/jpeg"
      };
    }
  }
  if (message.document?.file_id) {
    return {
      kind: "document",
      fileId: message.document.file_id,
      fileSize: message.document.file_size,
      fileName: message.document.file_name,
      declaredMime: message.document.mime_type,
      fallbackMime: "application/octet-stream"
    };
  }
  if (message.video?.file_id) {
    return {
      kind: "video",
      fileId: message.video.file_id,
      fileSize: message.video.file_size,
      fileName: message.video.file_name || `telegram-video-${Date.now()}.mp4`,
      declaredMime: message.video.mime_type || "video/mp4",
      fallbackMime: "video/mp4"
    };
  }
  if (message.video_note?.file_id) {
    return {
      kind: "video",
      fileId: message.video_note.file_id,
      fileSize: message.video_note.file_size,
      fileName: `telegram-videonote-${Date.now()}.mp4`,
      declaredMime: "video/mp4",
      fallbackMime: "video/mp4"
    };
  }
  if (message.voice?.file_id) {
    return {
      kind: "voice",
      fileId: message.voice.file_id,
      fileSize: message.voice.file_size,
      fileName: `telegram-voice-${Date.now()}.ogg`,
      declaredMime: message.voice.mime_type || "audio/ogg",
      fallbackMime: "audio/ogg"
    };
  }
  if (message.audio?.file_id) {
    return {
      kind: "audio",
      fileId: message.audio.file_id,
      fileSize: message.audio.file_size,
      fileName: message.audio.file_name || `telegram-audio-${Date.now()}.mp3`,
      declaredMime: message.audio.mime_type || "audio/mpeg",
      fallbackMime: "audio/mpeg"
    };
  }
  return null;
}

async function handleMediaMessage(env: Env, message: TelegramMessage): Promise<{ text: string; inlineKeyboard?: ReturnType<typeof buildTelegramDecisionKeyboard> }> {
  const attachment = extractTelegramAttachment(message);
  if (!attachment) {
    return { text: "Unsupported Telegram message type. Send text, commands, photos, PDFs, DOCX, TXT, voice/audio notes, or videos." };
  }

  const caption = (message.caption || "").trim().slice(0, 3000);
  const parsedCaption = caption ? parseMessage(caption) : null;
  const mode: AgentMode = parsedCaption?.kind === "agent" ? parsedCaption.mode : "career";

  let downloaded: { bytes: Uint8Array; filePath: string };
  try {
    downloaded = await downloadTelegramFile(env, attachment.fileId, attachment.fileSize);
  } catch (error) {
    return { text: `⚠️ Could not fetch Telegram attachment: ${error instanceof Error ? error.message : "download failed"}` };
  }

  const pathBaseName = downloaded.filePath.split("/").pop() || "";
  const rawName = (attachment.fileName || pathBaseName || `telegram-${attachment.kind}`).trim();
  const mimeType = inferMimeType(attachment.declaredMime, rawName, downloaded.bytes, attachment.fallbackMime);
  const ext = defaultExtensionForMime(mimeType);
  const fileName = rawName.includes(".") || !ext ? rawName.slice(0, 180) : `${rawName.slice(0, 165)}${ext}`;
  const category = inferDocumentCategory(caption, fileName);

  // Archive to Google Drive when configured (never fail the whole message if Drive isn't configured yet)
  let driveStatus = "";
  if (isGoogleDriveConfigured(env)) {
    try {
      const savedDoc = await saveDocumentFromBytes(env, {
        name: fileName,
        contentType: mimeType,
        bytes: downloaded.bytes,
        category
      });
      driveStatus = `📁 Saved to Google Drive: Personal Agent/${folderNameForCategory(savedDoc.category)}/${savedDoc.name} (ID: ${savedDoc.id.slice(0, 8)}, ${formatBytes(savedDoc.size)})`;
    } catch (error) {
      driveStatus = `⚠️ File not archived to Google Drive: ${error instanceof Error ? error.message : "upload skipped"}`;
    }
  } else {
    driveStatus = "ℹ️ Google Drive is not configured yet (file processed directly; add Drive OAuth secrets to archive uploads).";
  }

  // Handle /remember <fact> with an attached file/image
  if (parsedCaption?.kind === "remember" && parsedCaption.content) {
    const rememberRes = await handleCommand(env, parsedCaption);
    return { text: `${driveStatus}\n\n${rememberRes.text}`.slice(0, 3900) };
  }

  // Extract readable / OCR / transcribed content safely
  let extractedContent = "";
  let extractionNote = "";

  if (TEXT_EXTRACTABLE_MIMES.has(mimeType)) {
    try {
      const res = await extractDocumentTextFromBytes(mimeType, downloaded.bytes);
      extractedContent = res.text;
      extractionNote = `Extracted ${res.text.length} chars${res.pages ? ` (${res.pages} page${res.pages === 1 ? "" : "s"})` : ""}${res.truncated ? " [truncated]" : ""}.`;
    } catch (error) {
      // Fallback for scanned PDFs: try multimodal Gemini OCR if <= 4 MB
      if (mimeType === "application/pdf" && downloaded.bytes.byteLength <= MAX_INLINE_MEDIA_BYTES) {
        try {
          const ocr = await analyzeMultimodalMedia(env, {
            bytes: downloaded.bytes,
            mimeType: "application/pdf",
            prompt: caption || "Extract all readable text, job/client requirements, pricing, dates, and contact information from this PDF."
          });
          extractedContent = ocr.text;
          extractionNote = `Scanned PDF analyzed via ${ocr.provider} (${ocr.model}).`;
        } catch (ocrErr) {
          extractionNote = `PDF text extraction could not read scanned pages: ${ocrErr instanceof Error ? ocrErr.message : error instanceof Error ? error.message : "no selectable text"}`;
        }
      } else {
        extractionNote = `Document text extraction failed: ${error instanceof Error ? error.message : "unsupported content"}`;
      }
    }
  } else if (mimeType === "image/png" || mimeType === "image/jpeg" || mimeType === "image/webp") {
    if (downloaded.bytes.byteLength <= MAX_INLINE_MEDIA_BYTES) {
      try {
        const vision = await analyzeImage(env, {
          bytes: downloaded.bytes,
          mimeType,
          prompt: caption || "Extract all readable text, job/client details, pricing, technical requirements, and summarize what this image shows accurately."
        });
        extractedContent = vision.text;
        extractionNote = `Image analyzed via ${vision.provider} (${vision.model}).`;
      } catch (error) {
        extractionNote = `Image AI analysis failed: ${error instanceof Error ? error.message : "vision provider unavailable"}`;
      }
    } else {
      extractionNote = `Image is ${formatBytes(downloaded.bytes.byteLength)} (over 4 MB inline AI limit).`;
    }
  } else if (MULTIMODAL_MIMES.has(mimeType as SupportedMediaMime)) {
    if (downloaded.bytes.byteLength <= MAX_INLINE_MEDIA_BYTES) {
      try {
        const mediaRes = await analyzeMultimodalMedia(env, {
          bytes: downloaded.bytes,
          mimeType: mimeType as SupportedMediaMime,
          prompt: caption || "Transcribe or extract all important spoken, visual, job, client, budget, and action items from this media accurately."
        });
        extractedContent = mediaRes.text;
        extractionNote = `Media analyzed via ${mediaRes.provider} (${mediaRes.model}).`;
      } catch (error) {
        extractionNote = `Media AI analysis unavailable: ${error instanceof Error ? error.message : "no multimodal provider configured"}`;
      }
    } else {
      extractionNote = `Media file (${formatBytes(downloaded.bytes.byteLength)}) exceeds the 4 MB inline AI limit.`;
    }
  } else {
    extractionNote = `Received file type ${mimeType} (${formatBytes(downloaded.bytes.byteLength)}). Inline AI reading supports PDF, DOCX, TXT/CSV/JSON/MD, PNG/JPEG/WebP, audio, and video up to 4 MB.`;
  }

  const extraContext = [
    `Uploaded Telegram ${attachment.kind}: ${fileName} (${mimeType}, ${formatBytes(downloaded.bytes.byteLength)})`,
    driveStatus,
    extractionNote ? `Extraction note: ${extractionNote}` : "",
    extractedContent ? `\nExtracted content:\n${extractedContent.slice(0, 8000)}` : ""
  ].filter(Boolean).join("\n");

  const instruction = caption
    ? `The owner sent this file/media with message:\n"${caption}"\n\nUse the extracted attachment content (if available) plus approved profile/memory to respond helpfully, evaluate fit/pricing/risks if it's job or client related, and suggest next safe actions. Do not send anything externally.`
    : "The owner uploaded this file/media via Telegram without a caption. Summarize the key facts found, highlight any job/client opportunity fit, pricing/scam flags, or CV/document action items, and suggest what to do next.";

  const agentResponse = await runAgent(env, mode, instruction, {
    notifyOwner: false,
    markOpportunitiesReviewed: false,
    channel: "telegram",
    userTurn: `[Uploaded ${attachment.kind}: ${fileName} (${mimeType})]${caption ? ` ${caption}` : ""}`.slice(0, 1200),
    extraContext
  });

  if (agentResponse.provider === "deterministic-fallback") {
    return {
      text: [
        driveStatus,
        extractionNote,
        extractedContent ? `\nExtracted preview:\n${extractedContent.slice(0, 1800)}` : "",
        `\n${agentResponse.text}`
      ].filter(Boolean).join("\n").slice(0, 3900)
    };
  }

  return {
    text: [
      driveStatus,
      extractionNote ? `🔍 ${extractionNote}` : "",
      "",
      agentResponse.text
    ].filter((line) => line !== undefined && line !== "").join("\n").slice(0, 3900)
  };
}

export async function handleCallbackAction(
  env: Env,
  data: string
): Promise<{ toast: string; message: string; inlineKeyboard?: ReturnType<typeof buildTelegramDecisionKeyboard> }> {
  const parts = data.trim().split(":");
  if (parts.length !== 3) return { toast: "Unsupported button action", message: "Unsupported button action." };
  const [entity, action, id] = parts;

  if (entity === "comm") {
    const records = await listCommunications(env);
    const draft = records.find((item) => item.id === id);
    if (!draft) return { toast: "Draft not found", message: `Draft ${id.slice(0, 8)} was not found.` };

    if (action === "send") {
      if (draft.status !== "draft" && draft.status !== "approved") {
        return { toast: `Already ${draft.status}`, message: `Draft ${id.slice(0, 8)} is already ${draft.status}.` };
      }
      const readiness = isChannelReadyForSend(env, draft.channel);
      if (!readiness.ready) {
        return { toast: "Channel not enabled", message: `Cannot send draft ${id.slice(0, 8)}: ${readiness.reason}` };
      }
      const result = await approveAndSend(env, id);
      if (result.status === "sent") {
        if (result.relatedApplicationId) {
          await updateApplication(env, { id: result.relatedApplicationId, stage: "contacted" }).catch(() => undefined);
        }
        return { toast: "Sent!", message: `✅ Sent via ${result.channel} to ${result.recipient} (ID: ${id.slice(0, 8)}).` };
      }
      return { toast: "Delivery failed", message: `⚠️ Delivery failed for ${id.slice(0, 8)}: ${result.error || "check channel setup"}` };
    }
    if (action === "rev") {
      if (draft.status !== "draft") {
        return { toast: `Cannot revise (${draft.status})`, message: `Draft ${id.slice(0, 8)} cannot be revised because its status is ${draft.status}.` };
      }
      const revised = await reviseCommunicationDraft(env, id);
      return {
        toast: "Revised draft ready",
        message: `✏️ Revised ${revised.channel} draft for ${revised.recipient}:\n${revised.subject ? `Subject: ${revised.subject}\n\n` : ""}${revised.body}`.slice(0, 3800),
        inlineKeyboard: buildTelegramDecisionKeyboard({ commId: revised.id })
      };
    }
    if (action === "rej") {
      if (!["draft", "approved"].includes(draft.status)) {
        return { toast: `Already ${draft.status}`, message: `Draft ${id.slice(0, 8)} is already ${draft.status}.` };
      }
      await rejectCommunication(env, id);
      return { toast: "Draft rejected", message: `❌ Draft ${id.slice(0, 8)} marked rejected.` };
    }
  }

  if (entity === "app") {
    const applications = await listApplications(env);
    const app = applications.find((item) => item.id === id);
    if (!app) return { toast: "Application not found", message: `Application ${id.slice(0, 8)} was not found.` };
    if (action === "keep") {
      await updateApplication(env, { id: app.id, stage: "shortlisted" });
      await updateOpportunity(env, { id: app.opportunityId, status: "shortlisted" }).catch(() => undefined);
      return { toast: "Shortlisted!", message: `⭐ Lead shortlisted (App ID: ${app.id.slice(0, 8)}).` };
    }
    if (action === "rej") {
      await updateApplication(env, { id: app.id, stage: "rejected" });
      await updateOpportunity(env, { id: app.opportunityId, status: "rejected" }).catch(() => undefined);
      return { toast: "Lead rejected", message: `🗑️ Lead marked rejected (App ID: ${app.id.slice(0, 8)}).` };
    }
    if (action === "rev") {
      const opportunities = await stateStub(env).fetch("https://state/opportunities").then((r) => r.json<OpportunityRecord[]>());
      const opp = opportunities.find((item) => item.id === app.opportunityId);
      const personaSummary = await stateStub(env).fetch("https://state/persona").then((r) => (r.ok ? r.json<PersonaSummary>() : undefined)).catch(() => undefined);
      const aiRes = await runAI(env, {
        mode: opp?.kind === "employment" ? "career" : "outsourcing",
        taskType: "drafting",
        personaSummary,
        requestId: crypto.randomUUID(),
        instruction: "Revise and sharpen this application/client pitch so it is concise, persuasive, and aligned with owner pricing floors. Return plain text only.",
        context: `Opportunity: ${opp?.title || app.opportunityId}\nCurrent pitch:\n${app.notes || "(none)"}`
      });
      const updatedNotes = aiRes.text.trim().slice(0, 4800);
      if (updatedNotes) {
        await updateApplication(env, { id: app.id, notes: updatedNotes });
      }
      return {
        toast: "Pitch revised",
        message: `✏️ Revised pitch for ${opp?.title || app.opportunityId}:\n\n${(updatedNotes || app.notes || "").slice(0, 3200)}`,
        inlineKeyboard: buildTelegramDecisionKeyboard({ applicationId: app.id, url: opp?.url })
      };
    }
  }

  return { toast: "Unknown action", message: "Unknown button action." };
}

async function handleCommand(env: Env, input: ParsedCommand): Promise<{ text: string; inlineKeyboard?: ReturnType<typeof buildTelegramDecisionKeyboard> }> {
  if (input.kind === "help") {
    return {
      text: [
        "Personal Agent commands:",
        "/career <question> — job search & career context",
        "/outsourcing <task> — client leads, scope & pricing floor",
        "/portfolio <question> — verified projects & case studies",
        "/remember <fact> — save an approved fact to permanent memory",
        "/memories — show saved permanent memory counts & latest facts",
        "/persona — view how the agent currently understands your personality & preferences",
        "/evolve — synthesize recent conversations into an improved persona summary now",
        "/drafts — list pending outbound drafts ready for 1-tap approval",
        "/approve <id> — approve and send a pending communication draft",
        "/reject <id> — reject a pending communication draft",
        "/reset — clear shared short-term working memory (keeps permanent memories & persona)",
        "/drive [organize] — list Drive category folders or sort existing files",
        "/inbox [sync|query] — run tracked-thread/job-alert sync or read recent Gmail messages",
        "You can also upload images, PDFs, DOCX, TXT, voice/audio notes, or videos directly here (up to 10 MB saved to Google Drive; files <= 4 MB analyzed by AI/OCR)."
      ].join("\n")
    };
  }
  if (input.kind === "reset") {
    const res = await stateStub(env).fetch("https://state/memory/short-term", { method: "DELETE" });
    if (!res.ok) throw new Error("Failed to clear short-term memory");
    return { text: "Shared short-term working memory cleared. Your approved facts and evolving persona summary remain intact." };
  }
  if (input.kind === "remember") {
    if (!input.content) return { text: "Usage: /remember <fact to save>\nExample: /remember I have 6 years of enterprise CCTV and access control experience." };
    const category = inferMemoryCategory(input.content);
    const res = await stateStub(env).fetch("https://state/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category,
        content: input.content.slice(0, 2000),
        source: "telegram",
        approved: true
      })
    });
    if (!res.ok) return { text: "Could not save memory (limit reached or invalid input). Review memories on the dashboard." };
    const saved = await res.json<MemoryItem>();
    return { text: `Saved & approved memory (${saved.category}):\n${saved.content.slice(0, 300)}\nID: ${saved.id.slice(0, 8)}` };
  }
  if (input.kind === "memories") {
    const items = await stateStub(env).fetch("https://state/memory").then((r) => r.json<MemoryItem[]>());
    const approved = items.filter((item) => item.approved);
    const pending = items.length - approved.length;
    if (!items.length) return { text: "No permanent memories saved yet. Use /remember <fact> to store facts." };
    const latest = approved.slice(-10).reverse().map((item, idx) => `${idx + 1}. [${item.category}] ${item.content.slice(0, 180)}`);
    const header = `Permanent memories: ${approved.length} approved, ${pending} pending.`;
    return { text: (latest.length ? `${header}\n\nLatest approved:\n${latest.join("\n")}` : `${header}\nApprove pending items in the dashboard or use /remember.`).slice(0, 3900) };
  }
  if (input.kind === "persona") {
    const persona = await stateStub(env).fetch("https://state/persona").then((r) => r.json<PersonaSummary>());
    if (!persona.summary) {
      return { text: "Persona understanding is not synthesized yet. Keep chatting across Telegram/Dashboard or run /evolve after a few turns." };
    }
    return {
      text: [
        `Owner Persona Summary (v${persona.version}):`,
        persona.summary,
        persona.communicationStyle ? `\nCommunication style: ${persona.communicationStyle}` : "",
        persona.strengthsAndTraits.length ? `\nTraits & strengths: ${persona.strengthsAndTraits.join("; ")}` : "",
        persona.prioritiesAndBoundaries.length ? `\nPriorities & boundaries: ${persona.prioritiesAndBoundaries.join("; ")}` : ""
      ].filter(Boolean).join("\n").slice(0, 3900)
    };
  }
  if (input.kind === "evolve") {
    const result = await consolidatePersona(env);
    if (!result.updated) {
      return { text: "Need at least some conversation turns or approved memories (and an available AI provider) to update the persona summary." };
    }
    return { text: `Persona updated to v${result.persona.version} (using ${result.provider}):\n\n${result.persona.summary}`.slice(0, 3900) };
  }
  if (input.kind === "drafts") {
    const drafts = (await listCommunications(env)).filter((item) => item.status === "draft" || item.status === "approved");
    if (!drafts.length) return { text: "No pending outbound drafts queued right now." };
    const latest = drafts[drafts.length - 1];
    const lines = drafts.slice(-6).reverse().map((item, idx) => `${idx + 1}. [${item.id.slice(0, 8)}] ${item.channel} -> ${item.recipient}\n   ${item.subject || item.body.slice(0, 90)}`);
    return {
      text: `Pending drafts (${drafts.length}):\n\n${lines.join("\n\n")}\n\nLatest draft buttons below (or use /approve <id> / /reject <id>).`.slice(0, 3900),
      inlineKeyboard: buildTelegramDecisionKeyboard({ commId: latest.id })
    };
  }
  if (input.kind === "approve") {
    if (!input.prefix) return { text: "Usage: /approve <draft-id-prefix>" };
    const drafts = (await listCommunications(env)).filter((item) => (item.status === "draft" || item.status === "approved") && item.id.startsWith(input.prefix));
    if (!drafts.length) return { text: `No pending draft matched ID prefix "${input.prefix}".` };
    if (drafts.length > 1) return { text: `Multiple drafts matched "${input.prefix}". Provide a longer prefix.` };
    const res = await handleCallbackAction(env, `comm:send:${drafts[0].id}`);
    return { text: res.message, inlineKeyboard: res.inlineKeyboard };
  }
  if (input.kind === "reject") {
    if (!input.prefix) return { text: "Usage: /reject <draft-id-prefix>" };
    const drafts = (await listCommunications(env)).filter((item) => (item.status === "draft" || item.status === "approved") && item.id.startsWith(input.prefix));
    if (!drafts.length) return { text: `No pending draft matched ID prefix "${input.prefix}".` };
    if (drafts.length > 1) return { text: `Multiple drafts matched "${input.prefix}". Provide a longer prefix.` };
    const res = await handleCallbackAction(env, `comm:rej:${drafts[0].id}`);
    return { text: res.message };
  }
  if (input.kind === "drive") {
    if (input.action === "organize") {
      const summary = await organizeDocumentsInDrive(env);
      return { text: `Google Drive organized (${summary.total} file(s)): ${summary.moved} moved into category folders, ${summary.alreadyOrganized} already organized.` };
    }
    const docs = await listDocuments(env);
    if (!docs.length) return { text: "No documents uploaded yet. Upload files here in Telegram or from the dashboard Documents tab." };
    const lines = docs.slice(0, 20).map((doc, idx) => `${idx + 1}. ${doc.name}\n   Folder: Personal Agent/${folderNameForCategory(doc.category)} (${formatBytes(doc.size)})`);
    return { text: `Google Drive documents (${docs.length}):\n${lines.join("\n")}\n\nTip: run /drive organize to sort any older files into category subfolders.`.slice(0, 3900) };
  }
  if (input.kind === "inbox") {
    if (!isGmailConfigured(env)) {
      return { text: "Gmail inbox is not enabled yet.\nTo turn it on:\n1. Add gmail.readonly + gmail.send (or gmail.modify) scope to your Google OAuth refresh token.\n2. Set GMAIL_REFRESH_TOKEN secret (or reuse GOOGLE_REFRESH_TOKEN).\n3. Set GMAIL_ENABLED=\"true\" in wrangler.jsonc and deploy." };
    }
    if (input.query.toLowerCase() === "sync") {
      const synced = await processGmailInboxWatch(env);
      return {
        text: `Gmail watcher synced: ${synced.trackedReplies} tracked reply(ies), ${synced.counterDrafts} counter-draft card(s), ${synced.alertsIngested} trusted alert(s) ingested.`
      };
    }
    const messages = await listRecentGmailMessages(env, { query: input.query || "newer_than:7d", maxResults: 8 });
    if (!messages.length) return { text: `No Gmail messages matched "${input.query || "newer_than:7d"}".` };
    const lines = messages.map((msg, idx) => `${idx + 1}. ${msg.subject}\nFrom: ${msg.from}\n${msg.snippet.slice(0, 140)}`);
    return { text: `Recent Gmail messages (${messages.length}):\n\n${lines.join("\n\n")}`.slice(0, 3900) };
  }

  const response = await runAgent(env, input.mode, input.instruction, {
    notifyOwner: false,
    markOpportunitiesReviewed: false,
    channel: "telegram",
    userTurn: input.userTurn
  });
  return { text: response.text.slice(0, 3900) };
}

export async function handleTelegramWebhook(request: Request, env: Env): Promise<Response> {
  const configuredSecret = env.TELEGRAM_WEBHOOK_SECRET;
  if (!configuredSecret || !/^[A-Za-z0-9_-]{1,256}$/.test(configuredSecret) || !env.TELEGRAM_CHAT_ID || env.TELEGRAM_CHAT_ID.length > 80 || !env.TELEGRAM_BOT_TOKEN) return Response.json({ error: "Telegram webhook is not configured" }, { status: 503 });
  const suppliedSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
  if (!constantTimeEqual(suppliedSecret, configuredSecret)) return Response.json({ error: "Unauthorized webhook" }, { status: 403 });
  let update: TelegramUpdate;
  try { update = await request.json() as TelegramUpdate; }
  catch { return Response.json({ error: "Invalid Telegram update" }, { status: 400 }); }
  if (!Number.isSafeInteger(update?.update_id)) return Response.json({ ok: true, ignored: true });

  const isCallback = Boolean(update.callback_query?.id && typeof update.callback_query.data === "string");
  const hasChatId = Boolean(update.message && (typeof update.message.chat?.id === "string" || typeof update.message.chat?.id === "number"));
  const isTextMessage = Boolean(hasChatId && typeof update.message?.text === "string" && update.message.text.length <= 3500);
  const mediaAttachment = hasChatId && update.message ? extractTelegramAttachment(update.message) : null;
  const isMediaMessage = Boolean(mediaAttachment);
  if (!isCallback && !isTextMessage && !isMediaMessage) return Response.json({ ok: true, ignored: true });

  const chatId = isCallback
    ? (update.callback_query?.message?.chat?.id ?? update.callback_query?.from?.id)
    : update.message?.chat?.id;
  if (String(chatId) !== env.TELEGRAM_CHAT_ID) return Response.json({ ok: true, ignored: true });

  const claim = await stateStub(env).fetch("https://state/telegram/update/claim", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
  });
  if (!claim.ok && claim.status !== 409) return Response.json({ error: "Could not accept Telegram update" }, { status: 503 });
  if (!(await claim.json<{ claimed: boolean }>()).claimed) return Response.json({ ok: true, duplicate: true });

  try {
    if (isCallback && update.callback_query?.id && update.callback_query.data) {
      const outcome = await handleCallbackAction(env, update.callback_query.data);
      await answerTelegramCallback(env, update.callback_query.id, outcome.toast);
      await sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, outcome.message.slice(0, 3900), {
        inlineKeyboard: outcome.inlineKeyboard
      });
    } else if (isMediaMessage && update.message) {
      const reply = await handleMediaMessage(env, update.message);
      await sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, reply.text.slice(0, 3900), {
        inlineKeyboard: reply.inlineKeyboard
      });
    } else if (update.message?.text) {
      const input = parseMessage(update.message.text);
      const reply = await handleCommand(env, input);
      await sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, reply.text.slice(0, 3900), {
        inlineKeyboard: reply.inlineKeyboard
      });
    }
    await stateStub(env).fetch("https://state/telegram/update/complete", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
    }).catch(() => undefined);
    return Response.json({ ok: true });
  } catch {
    if (isCallback && update.callback_query?.id) {
      await answerTelegramCallback(env, update.callback_query.id, "Action failed");
    }
    await stateStub(env).fetch("https://state/telegram/update/release", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
    }).catch(() => undefined);
    console.error(JSON.stringify({ event: "telegram_webhook_processing_failed", updateId: update.update_id }));
    return Response.json({ error: "Telegram message could not be processed; resend it or use the dashboard." }, { status: 503 });
  }
}
