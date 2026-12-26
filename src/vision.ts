import type { Env } from "./types";
import { bytesToBase64 } from "./gmail";
import { providerEndpoint } from "./providers";
import { classifyProviderError, isGeminiHost, providerAvailable, recordProviderResult, reserveCloudflareBudget, reserveDailyProviderRequest } from "./budget";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_CF_INLINE_BYTES = 1_500_000;
const CF_VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct" as const;
const CF_AUDIO_MODEL = "@cf/openai/whisper" as const;

export type SupportedImageMime = "image/png" | "image/jpeg" | "image/webp";

export type SupportedMediaMime =
  | SupportedImageMime
  | "application/pdf"
  | "audio/ogg"
  | "audio/mpeg"
  | "audio/mp4"
  | "audio/wav"
  | "video/mp4"
  | "video/webm"
  | "video/quicktime";

export function detectImageMime(bytes: Uint8Array, declaredMime?: string): SupportedImageMime {
  if (bytes.byteLength < 12 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Image must be between 12 bytes and 4 MB");
  }
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp =
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;

  const detected: SupportedImageMime | null = isPng ? "image/png" : isJpeg ? "image/jpeg" : isWebp ? "image/webp" : null;
  if (!detected) throw new Error("Unsupported image format. Upload a valid PNG, JPEG, or WebP image.");
  if (declaredMime && declaredMime !== detected && !(declaredMime === "image/jpg" && detected === "image/jpeg")) {
    throw new Error("Uploaded file content does not match declared image type.");
  }
  return detected;
}

interface ExternalVisionSlot {
  name: string;
  budgetSlot?: "fallback-a" | "fallback-b";
  baseUrl: string;
  model: string;
  apiKey: string;
}

function collectExternalMultimodalSlots(env: Env): ExternalVisionSlot[] {
  const slots: ExternalVisionSlot[] = [];
  if ((env.VISION_PROVIDER_ENABLED || "").toLowerCase() === "true" && env.VISION_PROVIDER_BASE_URL && env.VISION_PROVIDER_API_KEY && env.VISION_PROVIDER_MODEL) {
    slots.push({
      name: "vision-external",
      baseUrl: env.VISION_PROVIDER_BASE_URL,
      model: env.VISION_PROVIDER_MODEL,
      apiKey: env.VISION_PROVIDER_API_KEY
    });
  }
  if ((env.FREE_FALLBACK_A_ENABLED || "").toLowerCase() === "true" && env.FREE_FALLBACK_A_BASE_URL && env.FREE_FALLBACK_A_API_KEY && env.FREE_FALLBACK_A_MODEL) {
    slots.push({
      name: "fallback-a-multimodal",
      budgetSlot: "fallback-a",
      baseUrl: env.FREE_FALLBACK_A_BASE_URL,
      model: env.FREE_FALLBACK_A_MODEL,
      apiKey: env.FREE_FALLBACK_A_API_KEY
    });
  }
  if ((env.FREE_FALLBACK_B_ENABLED || "").toLowerCase() === "true" && env.FREE_FALLBACK_B_BASE_URL && env.FREE_FALLBACK_B_API_KEY && env.FREE_FALLBACK_B_MODEL) {
    slots.push({
      name: "fallback-b-multimodal",
      budgetSlot: "fallback-b",
      baseUrl: env.FREE_FALLBACK_B_BASE_URL,
      model: env.FREE_FALLBACK_B_MODEL,
      apiKey: env.FREE_FALLBACK_B_API_KEY
    });
  }
  return slots;
}

export function isGeminiUrl(baseUrl: string): boolean {
  return isGeminiHost(baseUrl);
}

async function callGeminiNativeMedia(
  slot: ExternalVisionSlot,
  mimeType: string,
  base64Data: string,
  prompt: string,
  maxTokens: number,
  timeoutMs: number
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const cleanModel = slot.model.replace(/^models\//, "");
    if (!/^[A-Za-z0-9._-]{1,120}$/.test(cleanModel)) throw new Error("Invalid Gemini model name");
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": slot.apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: base64Data } }
            ]
          }
        ],
        generationConfig: {
          maxOutputTokens: /gemini-2\.5-/i.test(cleanModel) ? Math.max(maxTokens, 1536) : maxTokens,
          temperature: 0.2,
          ...(/gemini-2\.5-flash/i.test(cleanModel) ? { thinkingConfig: { thinkingBudget: 0 } } : {})
        }
      })
    });
    if (!res.ok) throw new Error(`Gemini multimodal HTTP ${res.status}`);
    const data = await res.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const text = (data.candidates?.[0]?.content?.parts || [])
      .filter((p) => !p.thought)
      .map((p) => p.text || "")
      .join("\n")
      .trim();
    if (!text) throw new Error("Gemini multimodal returned no text");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAICompatibleVision(
  slot: ExternalVisionSlot,
  dataUrl: string,
  prompt: string,
  maxTokens: number,
  timeoutMs: number
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const endpoint = providerEndpoint(slot.baseUrl);
    const res = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${slot.apiKey}`
      },
      body: JSON.stringify({
        model: slot.model,
        max_tokens: maxTokens,
        temperature: 0.2,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: dataUrl } }
            ]
          }
        ]
      })
    });
    if (!res.ok) throw new Error(`Vision provider HTTP ${res.status}`);
    const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("Vision provider returned no text");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeImage(
  env: Env,
  input: { bytes: Uint8Array; mimeType?: string; prompt?: string }
): Promise<{ text: string; provider: string; model: string; requestId: string }> {
  const mime = detectImageMime(input.bytes, input.mimeType);
  const prompt = (input.prompt || "Extract all readable text, job/client details, pricing, contact info, or technical requirements from this image accurately without inventing missing information.").trim().slice(0, 1500);
  const requestId = crypto.randomUUID();
  const base64 = bytesToBase64(input.bytes);
  const dataUrl = `data:${mime};base64,${base64}`;
  const maxTokens = Number(env.AI_MAX_OUTPUT_TOKENS || 800);
  const timeoutMs = Math.max(5000, Number(env.AI_REQUEST_TIMEOUT_MS || 15000));

  for (const slot of collectExternalMultimodalSlots(env)) {
    if (!(await providerAvailable(env, slot.name))) continue;
    if (slot.budgetSlot && !(await reserveDailyProviderRequest(env, slot.budgetSlot))) continue;
    try {
      const text = isGeminiUrl(slot.baseUrl)
        ? await callGeminiNativeMedia(slot, mime, base64, prompt, maxTokens, timeoutMs)
        : await callOpenAICompatibleVision(slot, dataUrl, prompt, maxTokens, timeoutMs);
      await recordProviderResult(env, slot.name, true);
      return { text, provider: slot.name, model: slot.model, requestId };
    } catch (error) {
      await recordProviderResult(env, slot.name, false, classifyProviderError(error));
    }
  }

  if (!env.AI) {
    throw new Error("No vision provider available. Configure VISION_PROVIDER_* or FREE_FALLBACK_A_* (e.g. Gemini) or enable Cloudflare Workers AI binding.");
  }
  if (input.bytes.byteLength > MAX_CF_INLINE_BYTES) {
    throw new Error("Image exceeds Cloudflare Workers AI inline memory limit (1.5 MB). Enable VISION_PROVIDER_* or FREE_FALLBACK_A_* with Gemini for images up to 4 MB.");
  }
  if (!(await providerAvailable(env, "cloudflare-workers-ai-vision"))) {
    throw new Error("Cloudflare Workers AI Vision is temporarily cooling down; retry shortly.");
  }
  if (!(await reserveCloudflareBudget(env))) {
    throw new Error("Cloudflare daily AI neuron threshold reached.");
  }

  try {
    const result = await env.AI.run(CF_VISION_MODEL, {
      prompt,
      image: Array.from(input.bytes),
      max_tokens: maxTokens,
      temperature: 0.2
    });
    const output = result as { response?: string };
    const text = typeof output?.response === "string" ? output.response.trim() : "";
    if (!text) throw new Error("Cloudflare Vision AI returned no text");
    await recordProviderResult(env, "cloudflare-workers-ai-vision", true);
    return { text, provider: "cloudflare-workers-ai-vision", model: CF_VISION_MODEL, requestId };
  } catch (error) {
    await recordProviderResult(env, "cloudflare-workers-ai-vision", false, classifyProviderError(error));
    throw new Error(error instanceof Error ? error.message : "Vision analysis failed");
  }
}

export async function analyzeMultimodalMedia(
  env: Env,
  input: { bytes: Uint8Array; mimeType: SupportedMediaMime; prompt?: string }
): Promise<{ text: string; provider: string; model: string; requestId: string }> {
  if (input.mimeType === "image/png" || input.mimeType === "image/jpeg" || input.mimeType === "image/webp") {
    return analyzeImage(env, { bytes: input.bytes, mimeType: input.mimeType, prompt: input.prompt });
  }
  if (input.bytes.byteLength < 12 || input.bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Inline media analysis supports files up to 4 MB. Larger files are still archived to Google Drive.");
  }

  const prompt = (input.prompt || "Accurately transcribe or extract all relevant job, client, project, pricing, and contact information from this media without inventing details.").trim().slice(0, 1500);
  const requestId = crypto.randomUUID();
  const base64 = bytesToBase64(input.bytes);
  const maxTokens = Number(env.AI_MAX_OUTPUT_TOKENS || 800);
  const timeoutMs = Math.max(5000, Number(env.AI_REQUEST_TIMEOUT_MS || 15000));

  for (const slot of collectExternalMultimodalSlots(env)) {
    if (!isGeminiUrl(slot.baseUrl)) continue;
    if (!(await providerAvailable(env, slot.name))) continue;
    if (slot.budgetSlot && !(await reserveDailyProviderRequest(env, slot.budgetSlot))) continue;
    try {
      const text = await callGeminiNativeMedia(slot, input.mimeType, base64, prompt, maxTokens, timeoutMs);
      await recordProviderResult(env, slot.name, true);
      return { text, provider: slot.name, model: slot.model, requestId };
    } catch (error) {
      await recordProviderResult(env, slot.name, false, classifyProviderError(error));
    }
  }

  if (input.mimeType.startsWith("audio/") && env.AI) {
    if (input.bytes.byteLength <= MAX_CF_INLINE_BYTES && (await providerAvailable(env, "cloudflare-workers-ai-whisper")) && (await reserveCloudflareBudget(env))) {
      try {
        const result = await (env.AI as { run(model: string, payload: unknown): Promise<unknown> }).run(CF_AUDIO_MODEL, {
          audio: Array.from(input.bytes)
        });
        const output = result as { text?: string };
        const text = typeof output?.text === "string" ? output.text.trim() : "";
        if (text) {
          await recordProviderResult(env, "cloudflare-workers-ai-whisper", true);
          return { text, provider: "cloudflare-workers-ai-whisper", model: CF_AUDIO_MODEL, requestId };
        }
      } catch (error) {
        await recordProviderResult(env, "cloudflare-workers-ai-whisper", false, classifyProviderError(error));
      }
    }
  }

  throw new Error("No multimodal AI provider is configured for this media type. Configure FREE_FALLBACK_A_* or VISION_PROVIDER_* with Gemini (generativelanguage.googleapis.com) for audio, video, and scanned PDF analysis.");
}
