import type { Env, MemoryItem, PersonalProfile, PortfolioDraft } from "./types";
import { stateStub } from "./state";
import { selectApprovedMemory } from "./memory";
import { runAI } from "./providers";

export function parsePortfolioDraft(text: string): Omit<PortfolioDraft, "provider" | "requestId"> {
  const raw = text.match(/```json\s*([\s\S]*?)```/i)?.[1] || text.match(/\{[\s\S]*\}/)?.[0];
  if (!raw || raw.length > 20000) throw new Error("portfolio response is missing or too large");
  const data = JSON.parse(raw) as Record<string, unknown>;
  const stringField = (key: string, max: number): string => {
    const value = data[key];
    if (typeof value !== "string" || value.length > max) throw new Error(`invalid portfolio field: ${key}`);
    return value.trim();
  };
  const listField = (key: string, maxItems: number, maxChars: number): string[] => {
    const value = data[key];
    if (!Array.isArray(value) || value.length > maxItems || value.some((item) => typeof item !== "string" || item.length > maxChars)) throw new Error(`invalid portfolio field: ${key}`);
    return value.map((item) => item.trim());
  };
  return {
    projectName: stringField("projectName", 300), headline: stringField("headline", 300), summary: stringField("summary", 4000),
    problem: stringField("problem", 3000), role: stringField("role", 2000), solution: listField("solution", 30, 1000),
    verifiedOutcomes: listField("verifiedOutcomes", 30, 1000), technologies: listField("technologies", 30, 300),
    unknownsToConfirm: listField("unknownsToConfirm", 30, 1000)
  };
}

export async function draftPortfolioCaseStudy(env: Env, projectName: string): Promise<PortfolioDraft> {
  if (typeof projectName !== "string" || !projectName.trim() || projectName.length > 300) throw new Error("valid project name is required");
  const [profile, memory, personaSummary] = await Promise.all([
    stateStub(env).fetch("https://state/profile").then((response) => response.json<PersonalProfile>()),
    stateStub(env).fetch("https://state/memory").then((response) => response.json<MemoryItem[]>()),
    stateStub(env).fetch("https://state/persona").then((r) => (r.ok ? r.json<import("./types").PersonaSummary>() : undefined)).catch(() => undefined)
  ]);
  const project = profile.portfolioProjects.find((item) => item.name.toLowerCase() === projectName.trim().toLowerCase());
  if (!project) throw new Error("project must first be added to the approved profile portfolio list");
  const approvedMemory = selectApprovedMemory(memory, "portfolio", project.name);
  const result = await runAI(env, {
    mode: "portfolio", taskType: "drafting", personaSummary, requestId: crypto.randomUUID(),
    instruction: "Create a truthful portfolio case-study draft as JSON only with keys projectName, headline, summary, problem, role, solution (array), verifiedOutcomes (array), technologies (array), unknownsToConfirm (array). Use only the supplied portfolio project and approved memory. Do not invent customer, ownership, deployment, revenue, performance, security, or business outcomes; put missing evidence in unknownsToConfirm and leave verifiedOutcomes empty unless explicit evidence exists. No external action or claim of publication.",
    context: JSON.stringify({ project, approvedMemory })
  });
  return { ...parsePortfolioDraft(result.text), provider: result.provider, requestId: result.requestId };
}
