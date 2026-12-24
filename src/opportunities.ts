import type { Env, OpportunityFilterDecision, OpportunityRecord, PersonalProfile } from "./types";
import { stateStub } from "./state";

export class PreFilterRejectedError extends Error {
  readonly reason: OpportunityFilterDecision["reason"];

  constructor(decision: OpportunityFilterDecision) {
    super(decision.detail || "Opportunity discarded by pre-filter");
    this.name = "PreFilterRejectedError";
    this.reason = decision.reason;
  }
}

export function normalizeOpportunityUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    for (const key of [...parsed.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid|ref_src|source)$/i.test(key)) parsed.searchParams.delete(key);
    }
    parsed.searchParams.sort();
    return parsed.toString().replace(/\/$/, "");
  } catch { return url.trim().toLowerCase(); }
}

function parseScaledAmount(raw: string, hasK: boolean): number | undefined {
  const num = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return hasK ? Math.round(num * 1000) : Math.round(num);
}

export function extractExplicitMonthlyBDT(salaryText?: string, description?: string): number | undefined {
  const candidates = [salaryText, description].filter((part): part is string => typeof part === "string" && Boolean(part.trim()));
  for (const part of candidates) {
    const isHourlyOrDaily = /\/\s*(hr|hour|day|wk|week)\b|\bper\s+(hour|day|week)\b/i.test(part);
    if (isHourlyOrDaily) continue;
    const prefixMatch = part.match(/\b(?:bdt|tk|taka)\s*([\d,]+(?:\.\d+)?)\s*(k)?(?:\s*(?:\/|-|per)?\s*(?:mo|month|pm))?\b/i)
      || part.match(/৳\s*([\d,]+(?:\.\d+)?)\s*(k)?/i);
    if (prefixMatch) {
      const parsed = parseScaledAmount(prefixMatch[1], Boolean(prefixMatch[2]));
      if (parsed && parsed >= 1000) return parsed;
    }
    const suffixMatch = part.match(/\b([\d,]+(?:\.\d+)?)\s*(k)?\s*(?:bdt|tk|taka)\b/i);
    if (suffixMatch) {
      const parsed = parseScaledAmount(suffixMatch[1], Boolean(suffixMatch[2]));
      if (parsed && parsed >= 1000) return parsed;
    }
  }
  return undefined;
}

export function screenOpportunityCandidate(
  input: Pick<OpportunityRecord, "title" | "description" | "salaryText" | "kind" | "projectValueBDT">,
  profile: Pick<PersonalProfile, "minimumMonthlySalaryBDT" | "minimumProjectValueBDT">
): OpportunityFilterDecision {
  const text = `${input.title || ""} ${input.description || ""} ${input.salaryText || ""}`.toLowerCase();
  if (/upfront (fee|payment)|registration fee|pay to apply|purchase.*training|telegram signal group|crypto only|guaranteed income/i.test(text)) {
    return { accept: false, reason: "scam_spam", detail: "Discarded suspicious or scam-flagged listing before storage." };
  }
  if (/\b(unpaid|volunteer only|no compensation|equity only)\b/i.test(text) && (profile.minimumMonthlySalaryBDT > 0 || profile.minimumProjectValueBDT > 0)) {
    return { accept: false, reason: "unpaid", detail: "Discarded unpaid or non-cash listing." };
  }
  if (/\b(position filled|applications? closed|no longer accepting applications|listing expired)\b/i.test(text)) {
    return { accept: false, reason: "expired", detail: "Discarded expired or closed listing." };
  }

  let withinToleranceZone = false;
  if (["contract", "client", "outsourcing"].includes(input.kind) && typeof input.projectValueBDT === "number" && profile.minimumProjectValueBDT > 0) {
    const hardMinimum = Math.floor(profile.minimumProjectValueBDT * 0.85);
    if (input.projectValueBDT < hardMinimum) {
      return {
        accept: false,
        reason: "below_15_percent_floor",
        detail: `Discarded project value (${input.projectValueBDT} BDT) more than 15% below minimum (${profile.minimumProjectValueBDT} BDT).`
      };
    }
    if (input.projectValueBDT < profile.minimumProjectValueBDT) {
      withinToleranceZone = true;
    }
  }

  const extractedMonthlyBDT = extractExplicitMonthlyBDT(input.salaryText, input.description);
  if (extractedMonthlyBDT !== undefined && profile.minimumMonthlySalaryBDT > 0) {
    const hardMinimum = Math.floor(profile.minimumMonthlySalaryBDT * 0.85);
    if (extractedMonthlyBDT < hardMinimum) {
      return {
        accept: false,
        reason: "below_15_percent_floor",
        extractedMonthlyBDT,
        detail: `Discarded monthly compensation (${extractedMonthlyBDT} BDT) more than 15% below minimum (${profile.minimumMonthlySalaryBDT} BDT).`
      };
    }
    if (extractedMonthlyBDT < profile.minimumMonthlySalaryBDT) {
      withinToleranceZone = true;
    }
  }

  return { accept: true, extractedMonthlyBDT, withinToleranceZone };
}

export function scoreOpportunity(opportunity: OpportunityRecord, profile: PersonalProfile): number {
  const text = `${opportunity.title} ${opportunity.description || ""}`.toLowerCase();
  const skillMatches = profile.skills.filter((skill) => text.includes(skill.toLowerCase())).length;
  const trackMatches = profile.primaryTracks.filter((track) => text.includes(track.toLowerCase())).length;
  const locationMatch = !opportunity.location || text.includes("remote") || text.includes("dhaka") || text.includes("bangladesh");
  const remoteBonus = opportunity.remote ? 10 : 0;
  let score = 25 + skillMatches * 8 + trackMatches * 10 + (locationMatch ? 15 : 0) + remoteBonus;
  if (["contract", "client", "outsourcing"].includes(opportunity.kind) && opportunity.durationDays !== undefined && opportunity.durationDays <= 14 && opportunity.projectValueBDT !== undefined && opportunity.projectValueBDT < profile.minimumProjectValueBDT) score -= 25;
  return Math.max(0, Math.min(100, score));
}

export function assessOpportunityQuality(
  input: OpportunityRecord,
  minimumProjectValueBDT: number,
  minimumMonthlySalaryBDT = minimumProjectValueBDT
): string[] {
  const text = `${input.title} ${input.description || ""} ${input.salaryText || ""}`.toLowerCase();
  const flags: string[] = [];
  if (/upfront (fee|payment)|registration fee|pay to apply|purchase.*training|crypto only|guaranteed income/i.test(text)) flags.push("Potential scam/payment request language; manually verify employer/client.");
  if (/["']?unpaid|volunteer only|no compensation|equity only/i.test(text)) flags.push("Unpaid or non-cash compensation may not meet your minimum.");
  const screening = screenOpportunityCandidate(input, { minimumMonthlySalaryBDT, minimumProjectValueBDT });
  if (screening.withinToleranceZone) {
    flags.push("Compensation is within 15% negotiation tolerance below your floor; counter-offer above minimum recommended.");
  }
  if (["contract", "client", "outsourcing"].includes(input.kind)) {
    if (input.durationDays !== undefined && input.durationDays <= 14 && input.projectValueBDT !== undefined && input.projectValueBDT < minimumProjectValueBDT && !screening.withinToleranceZone) {
      flags.push(`Project estimate is below the ${minimumProjectValueBDT} BDT two-week minimum.`);
    }
    if (input.projectValueBDT === undefined) flags.push("Project value is not verified in BDT; compare the full project value against your minimum before agreeing.");
  }
  return flags;
}

export async function saveOpportunity(env: Env, input: OpportunityRecord): Promise<OpportunityRecord> {
  if (!input || typeof input !== "object" || typeof input.id !== "string" || !input.id.trim() || input.id.length > 200) throw new Error("opportunity id is required and must be at most 200 characters");
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 300) throw new Error("opportunity title is required and must be at most 300 characters");
  if (typeof input.source !== "string" || !input.source.trim() || input.source.length > 200) throw new Error("opportunity source is required and must be at most 200 characters");
  if (!["employment", "contract", "client", "outsourcing"].includes(input.kind)) throw new Error("invalid opportunity type");
  if (!["new", "shortlisted", "contacted", "applied", "interview", "won", "rejected", "archived"].includes(input.status)) throw new Error("invalid opportunity status");
  if (typeof input.remote !== "boolean") throw new Error("opportunity remote flag must be boolean");
  if (typeof input.discoveredAt !== "string" || !Number.isFinite(Date.parse(input.discoveredAt))) throw new Error("opportunity discovery time is invalid");
  for (const [name, value, max] of [["organization", input.organization, 200], ["location", input.location, 200], ["salaryText", input.salaryText, 500], ["notes", input.notes, 5000]] as const) if (value !== undefined && (typeof value !== "string" || value.length > max)) throw new Error(`${name} exceeds its length limit`);
  if (input.description !== undefined && (typeof input.description !== "string" || input.description.length > 4000)) throw new Error("opportunity description must be at most 4,000 characters");
  if (input.projectValueBDT !== undefined && (!Number.isFinite(input.projectValueBDT) || input.projectValueBDT < 0 || input.projectValueBDT > 1000000000)) throw new Error("projectValueBDT must be a valid non-negative BDT amount");
  if (input.durationDays !== undefined && (!Number.isInteger(input.durationDays) || input.durationDays < 1 || input.durationDays > 3650)) throw new Error("durationDays must be an integer from 1 to 3650");
  if (input.url !== undefined) {
    if (typeof input.url !== "string" || input.url.length > 2048) throw new Error("opportunity URL is too long or invalid");
    let parsed: URL;
    try { parsed = new URL(input.url); } catch { throw new Error("opportunity URL is invalid"); }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("opportunity URL must use HTTP or HTTPS");
  }
  const profile = await stateStub(env).fetch("https://state/profile").then((response) => response.json<PersonalProfile>());
  const clean: OpportunityRecord = {
    id: input.id.trim(), title: input.title.trim(), organization: input.organization?.trim(), location: input.location?.trim(), url: input.url,
    source: input.source.trim(), salaryText: input.salaryText?.trim(), remote: input.remote, description: input.description?.trim(),
    kind: input.kind, status: input.status, notes: input.notes?.trim(), projectValueBDT: input.projectValueBDT, durationDays: input.durationDays,
    discoveredAt: new Date(input.discoveredAt).toISOString(), score: 0
  };
  const screening = screenOpportunityCandidate(clean, profile);
  if (!screening.accept) throw new PreFilterRejectedError(screening);
  const opportunity = {
    ...clean,
    normalizedUrl: normalizeOpportunityUrl(clean.url),
    score: scoreOpportunity(clean, profile),
    qualityFlags: assessOpportunityQuality(clean, profile.minimumProjectValueBDT, profile.minimumMonthlySalaryBDT)
  };
  const response = await stateStub(env).fetch("https://state/opportunities", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(opportunity)
  });
  if (!response.ok) throw new Error((await response.json<{ error?: string }>()).error || "opportunity could not be saved");
  return response.json<OpportunityRecord>();
}

export async function listOpportunities(env: Env): Promise<OpportunityRecord[]> {
  return await stateStub(env).fetch("https://state/opportunities").then((response) => response.json<OpportunityRecord[]>());
}

export async function updateOpportunity(env: Env, update: { id: string; status?: OpportunityRecord["status"]; notes?: string }): Promise<OpportunityRecord> {
  const statuses: OpportunityRecord["status"][] = ["new", "shortlisted", "contacted", "applied", "interview", "won", "rejected", "archived"];
  if (!update || typeof update.id !== "string" || !update.id.trim() || update.id.length > 200) throw new Error("valid opportunity id is required");
  if (update.status !== undefined && !statuses.includes(update.status)) throw new Error("invalid opportunity status");
  if (update.notes !== undefined && (typeof update.notes !== "string" || update.notes.length > 5000)) throw new Error("opportunity notes must be at most 5000 characters");
  const response = await stateStub(env).fetch("https://state/opportunities", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update) });
  if (!response.ok) throw new Error((await response.json<{ error?: string }>()).error || "opportunity update failed");
  return response.json<OpportunityRecord>();
}
