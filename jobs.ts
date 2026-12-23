import type { AgentJob, Env } from "./types";
import { stateStub } from "./state";
import { runAgent } from "./agent";

const MODES = ["career", "outsourcing", "portfolio"];

export async function listJobs(env: Env): Promise<AgentJob[]> {
  return await stateStub(env).fetch("https://state/jobs").then((response) => response.json<AgentJob[]>());
}

export async function createJob(env: Env, input: unknown): Promise<AgentJob> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("job request must be an object");
  const body = input as { mode?: unknown; instruction?: unknown; maxAttempts?: unknown };
  if (typeof body.mode !== "string" || !MODES.includes(body.mode)) throw new Error("job mode must be career, outsourcing, or portfolio");
  if (typeof body.instruction !== "string" || !body.instruction.trim() || body.instruction.length > 4000) throw new Error("job instruction is required and must be at most 4000 characters");
  if (body.maxAttempts !== undefined && (!Number.isInteger(body.maxAttempts) || (body.maxAttempts as number) < 1 || (body.maxAttempts as number) > 5)) throw new Error("maxAttempts must be an integer from 1 to 5");
  const response = await stateStub(env).fetch("https://state/jobs", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: body.mode, instruction: body.instruction.trim(), maxAttempts: body.maxAttempts })
  });
  const result = await response.json<AgentJob & { error?: string }>();
  if (!response.ok) throw new Error(result.error || "Job could not be created");
  return result;
}

export async function runJob(env: Env, id: string): Promise<AgentJob> {
  if (typeof id !== "string" || !id.trim() || id.length > 100) throw new Error("valid job id is required");
  const claimResponse = await stateStub(env).fetch("https://state/jobs/claim", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id.trim() })
  });
  if (!claimResponse.ok) throw new Error(claimResponse.status === 404 ? "Job not found" : "Job is not claimable (busy, completed, or attempt limit reached)");
  const claimed = await claimResponse.json<{ job: AgentJob }>();
  let outcome: "completed" | "failed" = "completed";
  let error: string | undefined;
  try {
    await runAgent(env, claimed.job.mode, claimed.job.instruction);
  } catch {
    outcome = "failed";
    error = "Agent job failed; review provider health and retry within the attempt cap.";
  }
  const completeResponse = await stateStub(env).fetch("https://state/jobs/complete", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: claimed.job.id, outcome, error })
  });
  if (!completeResponse.ok) throw new Error("Job result could not be recorded; claim will be retried after its lease expires");
  return (await completeResponse.json<{ job: AgentJob }>()).job;
}
