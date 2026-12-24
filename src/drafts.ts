import type { DraftPackage, Env, OpportunityRecord, PersonalProfile, MemoryItem } from "./types";
import { runAI } from "./providers";
import { stateStub } from "./state";
import { selectApprovedMemory } from "./memory";

function parseJson(text: string): Omit<DraftPackage, "provider" | "requestId"> {
  const candidate = text.match(/```json\s*([\s\S]*?)```/i)?.[1] || text.match(/\{[\s\S]*\}/)?.[0];
  if (!candidate) throw new Error("draft provider did not return JSON");
  const data = JSON.parse(candidate) as Partial<DraftPackage>;
  return {
    subject: String(data.subject || "Application inquiry"),
    emailBody: String(data.emailBody || ""),
    coverLetter: String(data.coverLetter || ""),
    recommendedCvChanges: Array.isArray(data.recommendedCvChanges) ? data.recommendedCvChanges.map(String) : [],
    factsUsed: Array.isArray(data.factsUsed) ? data.factsUsed.map(String) : []
  };
}

export async function draftApplicationMaterials(env: Env, opportunityId: string): Promise<DraftPackage> {
  const [profile, memory, opportunities, personaSummary] = await Promise.all([
    stateStub(env).fetch("https://state/profile").then((response) => response.json<PersonalProfile>()),
    stateStub(env).fetch("https://state/memory").then((response) => response.json<MemoryItem[]>()),
    stateStub(env).fetch("https://state/opportunities").then((response) => response.json<OpportunityRecord[]>()),
    stateStub(env).fetch("https://state/persona").then((r) => (r.ok ? r.json<import("./types").PersonaSummary>() : undefined)).catch(() => undefined)
  ]);
  const opportunity = opportunities.find((item) => item.id === opportunityId);
  if (!opportunity) throw new Error("opportunity not found");
  const approvedMemory = selectApprovedMemory(memory, "career", `${opportunity.title} ${opportunity.description || ""}`);
  const response = await runAI(env, {
    mode: "career",
    taskType: "drafting",
    personaSummary,
    requestId: crypto.randomUUID(),
    instruction: `Create an application draft for the opportunity below. Return JSON only with keys subject, emailBody, coverLetter, recommendedCvChanges, factsUsed. Use only verified profile facts and approved memory. Do not claim experience not present. Do not send anything. Do not accept any terms. Keep email and cover letter professional and concise.`,
    context: `Profile:\n${JSON.stringify(profile)}\nApproved memory:\n${JSON.stringify(approvedMemory)}\nOpportunity:\n${JSON.stringify(opportunity)}`
  });
  return { ...parseJson(response.text), provider: response.provider, requestId: response.requestId };
}
