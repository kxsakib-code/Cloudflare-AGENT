import type { Env, AgentMode, AIRequest, AgentRunRecord, ApplicationRecord, OpportunityRecord, PersonalProfile, MemoryItem } from "./types";
import { runAI } from "./providers";
import { stateStub } from "./state";
import { notify } from "./notifications";
import { discoverConfiguredFeeds } from "./sources";
import { selectApprovedMemory } from "./memory";
import { dueFollowUps } from "./applications";

function eligibleAgentOpportunities(opportunities: OpportunityRecord[], mode: AgentMode): OpportunityRecord[] {
  return opportunities
    .filter((item) => mode !== "portfolio")
    .filter((item) => !["archived", "rejected", "won"].includes(item.status))
    .filter((item) => mode !== "outsourcing" || item.kind !== "employment")
    .filter((item) => mode !== "career" || item.kind === "employment" || item.kind === "contract")
    .sort((left, right) => right.score - left.score)
    .map((item) => ({ ...item, description: item.description?.slice(0, 1500), notes: undefined }));
}

export function selectAgentOpportunities(opportunities: OpportunityRecord[], mode: AgentMode): OpportunityRecord[] {
  return eligibleAgentOpportunities(opportunities, mode).slice(0, 15);
}

export function selectPendingAgentOpportunities(opportunities: OpportunityRecord[], mode: AgentMode): OpportunityRecord[] {
  return eligibleAgentOpportunities(opportunities, mode)
    .filter((item) => !(item.reviewedModes || []).includes(mode))
    .slice(0, 15);
}

export function summarizeAgentRuns(runs: AgentRunRecord[]) {
  const summary = { retainedRuns: runs.length, completed: 0, failed: 0, skipped: 0, byProvider: {} as Record<string, number>, byMode: {} as Record<AgentMode, number>, fallbackLevels: {} as Record<string, number> };
  for (const run of runs) {
    summary[run.status] += 1;
    summary.byMode[run.mode] = (summary.byMode[run.mode] || 0) + 1;
    if (run.provider) summary.byProvider[run.provider] = (summary.byProvider[run.provider] || 0) + 1;
    if (run.fallbackLevel !== undefined) {
      const level = String(run.fallbackLevel);
      summary.fallbackLevels[level] = (summary.fallbackLevels[level] || 0) + 1;
    }
  }
  return summary;
}

async function profileContext(env: Env, mode: AgentMode, instruction: string): Promise<{ context: string; opportunityIds: string[] }> {
  const [profile, memory, opportunities, applications] = await Promise.all([
    stateStub(env).fetch("https://state/profile").then((r) => r.json<PersonalProfile>()),
    stateStub(env).fetch("https://state/memory").then((r) => r.json<MemoryItem[]>()),
    stateStub(env).fetch("https://state/opportunities").then((r) => r.json<OpportunityRecord[]>()),
    stateStub(env).fetch("https://state/applications").then((r) => r.json<ApplicationRecord[]>())
  ]);
  const approvedMemory = selectApprovedMemory(memory, mode, instruction);
  const selected = selectPendingAgentOpportunities(opportunities, mode);
  const pipeline = applications.filter((application) => selected.some((opportunity) => opportunity.id === application.opportunityId)).slice(0, 30).map(({ opportunityId, stage, updatedAt, nextActionAt }) => ({ opportunityId, stage, updatedAt, nextActionAt }));
  return { context: JSON.stringify({ profile, relevantApprovedMemory: approvedMemory, opportunitiesToReview: selected, applicationPipeline: pipeline }), opportunityIds: selected.map((item) => item.id) };
}

export async function runAgent(env: Env, mode: AgentMode, instruction: string, options: { notifyOwner?: boolean; markOpportunitiesReviewed?: boolean } = {}): Promise<Awaited<ReturnType<typeof runAI>>> {
  const startedAt = new Date().toISOString();
  const runId = crypto.randomUUID();
  try {
    const context = await profileContext(env, mode, instruction);
    const request: AIRequest = {
      mode,
      instruction,
      context: context.context,
      requestId: crypto.randomUUID()
    };
    const response = await runAI(env, request);
    if (options.markOpportunitiesReviewed !== false && response.provider !== "deterministic-fallback" && context.opportunityIds.length) {
      await stateStub(env).fetch("https://state/opportunities/reviewed", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: context.opportunityIds, reviewedAt: new Date().toISOString(), mode }) });
    }
    const run: AgentRunRecord = { id: runId, mode, status: "completed", startedAt, finishedAt: new Date().toISOString(), provider: response.provider, fallbackLevel: response.fallbackLevel, requestId: response.requestId };
    await stateStub(env).fetch("https://state/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(run) });
    if (options.notifyOwner !== false) await notify(env, `[Personal Agent] ${mode} run\nProvider: ${response.provider}\n\n${response.text.slice(0, 3000)}`);
    return response;
  } catch (error) {
    const run: AgentRunRecord = { id: runId, mode, status: "failed", startedAt, finishedAt: new Date().toISOString(), detail: "Agent run failed; inspect provider health and configuration without exposing upstream error text." };
    await stateStub(env).fetch("https://state/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(run) }).catch(() => undefined);
    throw error;
  }
}

export async function scheduledRun(env: Env, mode: AgentMode = "career"): Promise<void> {
  if (env.AGENT_ENABLED.toLowerCase() !== "true") return;
  const dateParts = new Intl.DateTimeFormat("en", { timeZone: env.DEFAULT_TIMEZONE || "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const localDate = `${dateParts.find((part) => part.type === "year")?.value}-${dateParts.find((part) => part.type === "month")?.value}-${dateParts.find((part) => part.type === "day")?.value}`;
  const applications = await stateStub(env).fetch("https://state/applications").then((response) => response.json<ApplicationRecord[]>());
  const due = dueFollowUps(applications, Date.now(), localDate);
  if (due.length) {
    const opportunities = await stateStub(env).fetch("https://state/opportunities").then((response) => response.json<OpportunityRecord[]>());
    const labels = due.map((application) => `${opportunities.find((item) => item.id === application.opportunityId)?.title || application.opportunityId} (${application.stage})`);
    const delivered = await notify(env, `[Personal Agent] Follow-up reminder\n${labels.join("\n")}`);
    if (delivered) {
      for (const application of due) {
        await stateStub(env).fetch("https://state/applications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: application.id, lastReminderDate: localDate }) });
      }
    }
  }
  const discovered = await discoverConfiguredFeeds(env);
  const current = await stateStub(env).fetch("https://state/opportunities").then((response) => response.json<OpportunityRecord[]>());
  const pending = selectPendingAgentOpportunities(current, mode);
  if (pending.length === 0) {
    console.log(JSON.stringify({ event: "scheduled_run_no_pending_opportunities", mode, newlyDiscovered: discovered.length, followUpsReminded: due.length, at: new Date().toISOString() }));
    return;
  }
  await notify(env, `[Personal Agent] ${discovered.length} new feed items; ${pending.length} unreviewed ${mode} opportunities queued.`);
  const instruction = mode === "outsourcing"
    ? "Review pending client, contract, and outsourcing leads against the approved profile and negotiation floor. Rank them, identify missing client questions and scam/payment risks, and suggest next actions. Draft only; do not contact anyone or accept terms."
    : "Review pending employment and contract opportunities against the approved profile and salary floor. Rank them, identify missing compensation and suspicious terms, and suggest next actions. Draft only; do not apply or contact anyone.";
  try {
    await runAgent(env, mode, instruction);
  } catch {
    console.error(JSON.stringify({ event: "scheduled_agent_failed", mode, at: new Date().toISOString() }));
    await notify(env, `[Personal Agent] Scheduled ${mode} review failed. No employer/client contact was made. Check provider and Worker diagnostics.`);
  }
}
