import type { ApplicationRecord, Env, OpportunityRecord } from "./types";
import { stateStub } from "./state";

export async function listApplications(env: Env): Promise<ApplicationRecord[]> {
  return await stateStub(env).fetch("https://state/applications").then((response) => response.json<ApplicationRecord[]>());
}

export function dueFollowUps(applications: ApplicationRecord[], now: number, localDate: string): ApplicationRecord[] {
  const inactive: ApplicationRecord["stage"][] = ["accepted", "rejected", "withdrawn"];
  return applications.filter((application) => application.nextActionAt && Date.parse(application.nextActionAt) <= now && !inactive.includes(application.stage) && application.lastReminderDate !== localDate);
}

export async function createApplication(env: Env, opportunityId: string): Promise<ApplicationRecord> {
  if (typeof opportunityId !== "string" || !opportunityId.trim() || opportunityId.length > 200) throw new Error("valid opportunity id is required");
  const opportunities = await stateStub(env).fetch("https://state/opportunities").then((response) => response.json<OpportunityRecord[]>());
  if (!opportunities.some((item) => item.id === opportunityId)) throw new Error("opportunity not found");
  const now = new Date().toISOString();
  const application: ApplicationRecord = { id: crypto.randomUUID(), opportunityId, stage: "review", createdAt: now, updatedAt: now };
  return await stateStub(env).fetch("https://state/applications", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(application)
  }).then((response) => response.json<ApplicationRecord>());
}

export async function updateApplication(env: Env, update: Partial<ApplicationRecord> & { id: string }): Promise<ApplicationRecord> {
  if (!update || typeof update.id !== "string" || !update.id || update.id.length > 100) throw new Error("valid application id is required");
  const stages: ApplicationRecord["stage"][] = ["review", "shortlisted", "drafted", "contacted", "applied", "interview", "negotiation", "offer", "accepted", "rejected", "withdrawn"];
  if (update.stage !== undefined && !stages.includes(update.stage)) throw new Error("invalid application stage");
  if (update.notes !== undefined && (typeof update.notes !== "string" || update.notes.length > 5000)) throw new Error("application notes must be at most 5000 characters");
  if (update.cvDocumentId !== undefined && (typeof update.cvDocumentId !== "string" || update.cvDocumentId.length > 100)) throw new Error("CV document id is invalid");
  if (update.coverLetterDocumentId !== undefined && (typeof update.coverLetterDocumentId !== "string" || update.coverLetterDocumentId.length > 100)) throw new Error("cover letter document id is invalid");
  if (update.nextActionAt !== undefined && update.nextActionAt && !Number.isFinite(Date.parse(update.nextActionAt))) throw new Error("next action time must be a valid date");
  if (update.lastReminderDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(update.lastReminderDate)) throw new Error("last reminder date is invalid");
  return await stateStub(env).fetch("https://state/applications", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update)
  }).then(async (response) => {
    if (!response.ok) throw new Error((await response.text()) || "application update failed");
    return response.json<ApplicationRecord>();
  });
}
