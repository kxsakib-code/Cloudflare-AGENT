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

export async function providerAvailable(env: Env, provider: string): Promise<boolean> {
  const response = await stateStub(env).fetch("https://state/provider-health");
  const health = await response.json<Record<string, { unavailableUntil: number }>>();
  return (health[provider]?.unavailableUntil || 0) <= Date.now();
}

export async function recordProviderResult(env: Env, provider: string, success: boolean): Promise<void> {
  await stateStub(env).fetch("https://state/provider-health", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, success })
  });
}
