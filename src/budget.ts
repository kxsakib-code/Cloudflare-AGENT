import type { Env } from "./types";
import { stateStub } from "./state";

export async function reserveCloudflareBudget(env: Env): Promise<boolean> {
  const estimated = Math.max(1, Number(env.CLOUDFLARE_ESTIMATED_NEURONS_PER_REQUEST || 500));
  const threshold = Math.min(
    Number(env.CLOUDFLARE_SWITCH_THRESHOLD || 8000),
    Number(env.CLOUDFLARE_DAILY_NEURON_LIMIT || 10000)
  );
  const response = await stateStub(env).fetch("https://state/usage/reserve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: "cloudflareEstimatedNeurons", amount: estimated, limit: threshold })
  });
  return response.ok;
}

export async function reservePaidBudget(env: Env): Promise<boolean> {
  const amount = Math.max(0.0001, Number(env.PAID_ESTIMATED_COST_PER_REQUEST_USD || 0.02));
  const limit = Math.max(0, Number(env.PAID_DAILY_COST_LIMIT_USD || 2));
  const response = await stateStub(env).fetch("https://state/usage/reserve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: "paidEstimatedCostUSD", amount, limit })
  });
  return response.ok;
}

export async function reserveDailyProviderRequest(env: Env, provider: "fallback-a" | "fallback-b" | "paid-fallback"): Promise<boolean> {
  const configured = provider === "fallback-a" ? env.FREE_FALLBACK_A_DAILY_REQUEST_LIMIT : provider === "fallback-b" ? env.FREE_FALLBACK_B_DAILY_REQUEST_LIMIT : env.PAID_PROVIDER_DAILY_REQUEST_LIMIT;
  const limit = Number(configured || (provider === "paid-fallback" ? 20 : 10));
  if (!Number.isInteger(limit) || limit < 1 || limit > 100000) return false;
  const key = provider === "fallback-a" ? "fallbackARequests" : provider === "fallback-b" ? "fallbackBRequests" : "paidProviderRequests";
  const response = await stateStub(env).fetch("https://state/usage/reserve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, amount: 1, limit }) });
  return response.ok;
}

export function isGeminiHost(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname === "generativelanguage.googleapis.com";
  } catch {
    return false;
  }
}

export function classifyProviderError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  const httpMatch = msg.match(/\bHTTP\s+(\d{3})\b/i);
  if (httpMatch) return `http_${httpMatch[1]}`;
  if (/timeout|abort/i.test(msg)) return "timeout";
  if (/returned no text|empty/i.test(msg)) return "empty_text";
  if (/budget threshold|daily .* limit/i.test(msg)) return "budget_exceeded";
  if (/endpoint configuration|must be a clean HTTPS|invalid gemini model/i.test(msg)) return "invalid_endpoint";
  if (/exceeded limits/i.test(msg)) return "response_too_large";
  if (/not available|not configured/i.test(msg)) return "not_configured";
  if (/fetch|network|dns/i.test(msg)) return "network_error";
  return "provider_call_failed";
}

export async function providerAvailable(env: Env, provider: string): Promise<boolean> {
  const response = await stateStub(env).fetch("https://state/provider-health");
  const health = await response.json<Record<string, { unavailableUntil: number }>>();
  return (health[provider]?.unavailableUntil || 0) <= Date.now();
}

export async function recordProviderResult(env: Env, provider: string, success: boolean, errorCode?: string): Promise<void> {
  const safeError = !success && errorCode && /^[a-z0-9_:-]{1,64}$/.test(errorCode) ? errorCode : undefined;
  await stateStub(env).fetch("https://state/provider-health", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(safeError ? { provider, success, error: safeError } : { provider, success })
  });
}
