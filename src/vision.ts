import type { Env } from "./types";
import { bytesToBase64 } from "./gmail";
import { providerEndpoint } from "./providers";
import { providerAvailable, recordProviderResult, reserveCloudflareBudget } from "./budget";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const CF_VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct" as const;

export type SupportedImageMime = "image/png" | "image/jpeg" | "image/webp";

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

export async function analyzeImage(
  env: Env,
  input: { bytes: Uint8Array; mimeType?: string; prompt?: string }
): Promise<{ text: string; provider: string; model: string; requestId: string }> {
  const mime = detectImageMime(input.bytes, input.mimeType);
  const prompt = (input.prompt || "Extract all readable text, job/client details, pricing, contact info, or technical requirements from this image accurately without inventing missing information.").trim().slice(0, 1500);
  const requestId = crypto.randomUUID();
  const dataUrl = `data:${mime};base64,${bytesToBase64(input.bytes)}`;
  const timeoutMs = Math.max(5000, Number(env.AI_REQUEST_TIMEOUT_MS || 15000));

  if ((env.VISION_PROVIDER_ENABLED || "").toLowerCase() === "true" && env.VISION_PROVIDER_BASE_URL && env.VISION_PROVIDER_API_KEY && env.VISION_PROVIDER_MODEL) {
    if (await providerAvailable(env, "vision-external")) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const endpoint = providerEndpoint(env.VISION_PROVIDER_BASE_URL);
        const res = await fetch(endpoint, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.VISION_PROVIDER_API_KEY}`
          },
          body: JSON.stringify({
            model: env.VISION_PROVIDER_MODEL,
            max_tokens: Number(env.AI_MAX_OUTPUT_TOKENS || 800),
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
        await recordProviderResult(env, "vision-external", true);
        return { text, provider: "vision-external", model: env.VISION_PROVIDER_MODEL, requestId };
      } catch {
        await recordProviderResult(env, "vision-external", false);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  if (!env.AI) {
    throw new Error("No vision provider available. Configure VISION_PROVIDER_* or enable Cloudflare Workers AI binding.");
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
      max_tokens: Number(env.AI_MAX_OUTPUT_TOKENS || 800),
      temperature: 0.2
    });
    const output = result as { response?: string };
    const text = typeof output?.response === "string" ? output.response.trim() : "";
    if (!text) throw new Error("Cloudflare Vision AI returned no text");
    await recordProviderResult(env, "cloudflare-workers-ai-vision", true);
    return { text, provider: "cloudflare-workers-ai-vision", model: CF_VISION_MODEL, requestId };
  } catch (error) {
    await recordProviderResult(env, "cloudflare-workers-ai-vision", false);
    throw new Error(error instanceof Error ? error.message : "Vision analysis failed");
  }
}
