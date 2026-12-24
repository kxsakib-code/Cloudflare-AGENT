import type { Env, MemoryItem, OpportunityRecord, PersonalProfile, ProposalDraft } from "./types";
import { stateStub } from "./state";
import { selectApprovedMemory } from "./memory";
import { runAI } from "./providers";

function parseProposal(text: string): Omit<ProposalDraft, "provider" | "requestId"> {
  const raw = text.match(/```json\s*([\s\S]*?)```/i)?.[1] || text.match(/\{[\s\S]*\}/)?.[0];
  if (!raw || raw.length > 30000) throw new Error("proposal response is missing or too large");
  const data = JSON.parse(raw) as Record<string, unknown>;
  const stringField = (key: string, max: number): string => {
    const value = data[key];
    if (typeof value !== "string" || value.length > max) throw new Error(`invalid proposal field: ${key}`);
    return value.trim();
  };
  const listField = (key: string, maxItems: number, maxChars: number): string[] => {
    const value = data[key];
    if (!Array.isArray(value) || value.length > maxItems || value.some((item) => typeof item !== "string" || item.length > maxChars)) throw new Error(`invalid proposal field: ${key}`);
    return value.map((item) => item.trim());
  };
  const milestoneValue = data.milestones;
  if (!Array.isArray(milestoneValue) || milestoneValue.length > 12) throw new Error("invalid proposal milestones");
  const milestones = milestoneValue.map((item) => {
    if (!item || typeof item !== "object") throw new Error("invalid proposal milestone");
    const milestone = item as Record<string, unknown>;
    for (const key of ["name", "duration", "acceptance"]) if (typeof milestone[key] !== "string" || (milestone[key] as string).length > 500) throw new Error("invalid proposal milestone");
    return { name: (milestone.name as string).trim(), duration: (milestone.duration as string).trim(), acceptance: (milestone.acceptance as string).trim() };
  });
  return {
    title: stringField("title", 300), executiveSummary: stringField("executiveSummary", 4000),
    scope: listField("scope", 30, 1000), deliverables: listField("deliverables", 30, 1000), milestones,
    assumptions: listField("assumptions", 30, 1000), exclusions: listField("exclusions", 30, 1000),
    pricingNote: stringField("pricingNote", 2000), clientQuestions: listField("clientQuestions", 30, 1000),
    reviewWarnings: listField("reviewWarnings", 30, 1000)
  };
}

export async function draftProposal(env: Env, opportunityId: string): Promise<ProposalDraft> {
  if (typeof opportunityId !== "string" || !opportunityId.trim() || opportunityId.length > 200) throw new Error("valid opportunityId is required");
  const [profile, memory, opportunities, personaSummary] = await Promise.all([
    stateStub(env).fetch("https://state/profile").then((response) => response.json<PersonalProfile>()),
    stateStub(env).fetch("https://state/memory").then((response) => response.json<MemoryItem[]>()),
    stateStub(env).fetch("https://state/opportunities").then((response) => response.json<OpportunityRecord[]>()),
    stateStub(env).fetch("https://state/persona").then((r) => (r.ok ? r.json<import("./types").PersonaSummary>() : undefined)).catch(() => undefined)
  ]);
  const opportunity = opportunities.find((item) => item.id === opportunityId);
  if (!opportunity) throw new Error("opportunity not found");
  const memoryContext = selectApprovedMemory(memory, "outsourcing", `${opportunity.title} ${opportunity.description || ""}`);
  const result = await runAI(env, {
    mode: "outsourcing", taskType: "drafting", personaSummary, requestId: crypto.randomUUID(),
    instruction: "Draft a client-review proposal and statement of work as JSON only: title, executiveSummary, scope (array), deliverables (array), milestones (array of name/duration/acceptance), assumptions (array), exclusions (array), pricingNote, clientQuestions (array), reviewWarnings (array). Use only supported supplied experience. Do not invent client requirements, rates, dates, credentials, or commitments. Treat unknown currency/value as unverified. Include a review warning for all assumptions. This is a draft for the owner only; do not send or accept terms.",
    context: JSON.stringify({ profile, approvedMemory: memoryContext, opportunity })
  });
  return { ...parseProposal(result.text), provider: result.provider, requestId: result.requestId };
}
