import type { CommunicationChannel, CommunicationRecord, Env, NegotiationPolicy, PersonaSummary } from "./types";
import { stateStub } from "./state";
import { sendMessage } from "./notifications";
import { sendEmail } from "./notifications";
import { listDocuments } from "./documents";
import { getDriveFile } from "./google-drive";
import { isGmailConfigured, sendGmailMessage } from "./gmail";
import { runAI } from "./providers";

export async function listCommunications(env: Env): Promise<CommunicationRecord[]> {
  return await stateStub(env).fetch("https://state/communications").then((response) => response.json<CommunicationRecord[]>());
}

type CommunicationDraftInput = Pick<
  CommunicationRecord,
  "channel" | "recipient" | "subject" | "body" | "relatedOpportunityId" | "relatedApplicationId" | "attachmentDocumentIds" | "externalThreadId" | "inReplyToMessageId"
>;

export async function createCommunicationDraft(env: Env, input: CommunicationDraftInput): Promise<CommunicationRecord> {
  if (!input || !["telegram", "whatsapp", "email"].includes(input.channel)) throw new Error("unsupported communication channel");
  if (typeof input.recipient !== "string" || !input.recipient.trim() || input.recipient.length > 254) throw new Error("recipient is required and must be at most 254 characters");
  if (typeof input.body !== "string" || !input.body.trim() || input.body.length > 4000) throw new Error("message body is required and must be at most 4000 characters");
  if (input.subject !== undefined && (typeof input.subject !== "string" || input.subject.length > 250)) throw new Error("subject must be at most 250 characters");
  if (input.channel === "email" && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.recipient.trim()) || typeof input.subject !== "string" || !input.subject.trim())) throw new Error("email requires a valid recipient and subject");
  const attachmentDocumentIds = input.attachmentDocumentIds ?? [];
  if (!Array.isArray(attachmentDocumentIds) || attachmentDocumentIds.length > 3 || attachmentDocumentIds.some((id) => typeof id !== "string" || !id || id.length > 100)) throw new Error("at most 3 valid attachment document IDs are allowed");
  if (input.channel !== "email" && attachmentDocumentIds.length) throw new Error("attachments are only supported for email drafts");
  if (attachmentDocumentIds.length) {
    const documents = await listDocuments(env);
    const selected = attachmentDocumentIds.map((id) => documents.find((document) => document.id === id));
    if (selected.some((document) => !document)) throw new Error("an email attachment document was not found");
    if (selected.some((document) => document!.size > 5 * 1024 * 1024) || selected.reduce((sum, document) => sum + (document?.size || 0), 0) > 8 * 1024 * 1024) throw new Error("email attachments exceed the configured size limit");
  }
  for (const [name, value] of [["relatedOpportunityId", input.relatedOpportunityId], ["relatedApplicationId", input.relatedApplicationId]] as const) if (value !== undefined && (typeof value !== "string" || value.length > 200)) throw new Error(`${name} is invalid`);
  const record: CommunicationRecord = {
    id: crypto.randomUUID(), channel: input.channel, recipient: input.recipient.trim(),
    subject: input.subject?.trim(), body: input.body.trim(),
    relatedOpportunityId: input.relatedOpportunityId, relatedApplicationId: input.relatedApplicationId, attachmentDocumentIds,
    externalThreadId: typeof input.externalThreadId === "string" && input.externalThreadId.trim() ? input.externalThreadId.trim().slice(0, 200) : undefined,
    inReplyToMessageId: typeof input.inReplyToMessageId === "string" && input.inReplyToMessageId.trim() ? input.inReplyToMessageId.trim().slice(0, 300) : undefined,
    status: "draft", createdAt: new Date().toISOString()
  };
  return await stateStub(env).fetch("https://state/communications", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(record)
  }).then((response) => response.json<CommunicationRecord>());
}

export async function approveAndSend(env: Env, id: string): Promise<CommunicationRecord> {
  const records = await listCommunications(env);
  const record = records.find((item) => item.id === id);
  if (!record) throw new Error("communication not found");
  if (record.status !== "draft" && record.status !== "approved") throw new Error("communication is not in a sendable state");
  const readiness = isChannelReadyForSend(env, record.channel);
  if (!readiness.ready) throw new Error(readiness.reason || "Channel is not ready for sending");
  const approvedAt = record.approvedAt || new Date().toISOString();
  const locked = await stateStub(env).fetch("https://state/communications/claim", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, approvedAt })
  });
  if (!locked.ok) throw new Error("communication was already claimed or could not be locked for sending");
  try {
    if (record.channel === "email") {
      const docs = await listDocuments(env);
      const attachments = [] as Array<{ name: string; contentType: string; bytes: Uint8Array }>;
      for (const id of record.attachmentDocumentIds || []) {
        const document = docs.find((item) => item.id === id);
        if (!document) throw new Error("Email attachment not found");
        const object = await getDriveFile(env, document.key);
        if (!object || (object.size !== null && object.size > 5 * 1024 * 1024)) throw new Error("Email attachment unavailable or too large");
        const bytes = new Uint8Array(await object.arrayBuffer());
        if (bytes.byteLength > 5 * 1024 * 1024) throw new Error("Email attachment unavailable or too large");
        attachments.push({ name: document.name, contentType: document.contentType, bytes });
      }
      let externalMessageId: string | undefined;
      let externalThreadId: string | undefined;
      if (isGmailConfigured(env)) {
        const sent = await sendGmailMessage(env, {
          to: record.recipient,
          subject: record.subject || "",
          body: record.body,
          from: env.EMAIL_FROM || undefined,
          threadId: record.externalThreadId,
          inReplyTo: record.inReplyToMessageId,
          references: record.inReplyToMessageId,
          attachments
        });
        externalMessageId = sent.messageId;
        externalThreadId = sent.threadId;
      } else {
        await sendEmail(env, record.recipient, record.subject || "", record.body, attachments, record.id);
      }
      return await stateStub(env).fetch("https://state/communications", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: "sent", approvedAt, sentAt: new Date().toISOString(), externalMessageId, externalThreadId })
      }).then((response) => response.json<CommunicationRecord>());
    } else await sendMessage(env, record.channel, record.recipient, record.body);
    return await stateStub(env).fetch("https://state/communications", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: "sent", approvedAt, sentAt: new Date().toISOString() })
    }).then((response) => response.json<CommunicationRecord>());
  } catch {
    return await stateStub(env).fetch("https://state/communications", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: "failed", approvedAt, error: "Outbound delivery failed. Check channel setup and provider status; raw transport details were withheld." })
    }).then((response) => response.json<CommunicationRecord>());
  }
}

export function isChannelReadyForSend(env: Env, channel: CommunicationChannel): { ready: boolean; reason?: string } {
  if (channel === "email") {
    if (isGmailConfigured(env)) return { ready: true };
    if ((env.EMAIL_ENABLED || "").toLowerCase() === "true" && env.RESEND_API_KEY && env.EMAIL_FROM) return { ready: true };
    return { ready: false, reason: "Email sending is disabled. Enable GMAIL_ENABLED or Resend EMAIL_ENABLED before sending." };
  }
  if (channel === "whatsapp") {
    if (env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) return { ready: true };
    return { ready: false, reason: "WhatsApp Cloud API credentials are not configured." };
  }
  if (env.TELEGRAM_BOT_TOKEN) return { ready: true };
  return { ready: false, reason: "Telegram bot token is not configured." };
}

export async function rejectCommunication(env: Env, id: string): Promise<CommunicationRecord> {
  const records = await listCommunications(env);
  const record = records.find((item) => item.id === id);
  if (!record) throw new Error("communication not found");
  if (!["draft", "approved"].includes(record.status)) throw new Error("communication is already finalized");
  return await stateStub(env).fetch("https://state/communications", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, status: "rejected" })
  }).then((response) => response.json<CommunicationRecord>());
}

export async function reviseCommunicationDraft(env: Env, id: string, feedback?: string): Promise<CommunicationRecord> {
  const records = await listCommunications(env);
  const record = records.find((item) => item.id === id);
  if (!record) throw new Error("communication not found");
  if (record.status !== "draft") throw new Error("only draft messages can be revised");
  const personaSummary = await stateStub(env).fetch("https://state/persona").then((r) => (r.ok ? r.json<PersonaSummary>() : undefined)).catch(() => undefined);
  const aiRes = await runAI(env, {
    mode: "outsourcing",
    taskType: "drafting",
    personaSummary,
    requestId: crypto.randomUUID(),
    instruction: `Revise and strengthen the following ${record.channel} draft so it is clearer, concise, persuasive, and protects negotiation boundaries. Return plain message text only (no markdown code fences or JSON).${feedback ? ` Owner feedback: ${feedback}` : ""}`,
    context: `Subject: ${record.subject || "(none)"}\nRecipient: ${record.recipient}\nCurrent draft:\n${record.body}`
  });
  const revisedBody = aiRes.text.trim().slice(0, 4000);
  if (!revisedBody) throw new Error("revised draft was empty");
  return await stateStub(env).fetch("https://state/communications", {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, body: revisedBody })
  }).then((response) => response.json<CommunicationRecord>());
}

export function evaluateNegotiationPolicy(policy: NegotiationPolicy, input: { topic: string; proposedValueBDT?: number; valueKind?: "monthly_salary" | "project_value"; binding?: boolean }) {
  if (!input || typeof input !== "object") throw new Error("negotiation input must be an object");
  if (typeof input.topic !== "string" || !input.topic.trim() || input.topic.length > 120) throw new Error("topic is required and must be at most 120 characters");
  if (input.proposedValueBDT !== undefined && (!Number.isFinite(input.proposedValueBDT) || input.proposedValueBDT < 0)) throw new Error("proposed value must be a non-negative finite number");
  if (input.valueKind !== undefined && input.valueKind !== "monthly_salary" && input.valueKind !== "project_value") throw new Error("unsupported value kind");
  if (input.binding !== undefined && typeof input.binding !== "boolean") throw new Error("binding must be a boolean");
  const topicAllowed = policy.allowedTopics.some((topic) => topic.toLowerCase() === input.topic.toLowerCase());
  const valueKind = input.valueKind ?? (/salary|monthly|per month/i.test(input.topic) ? "monthly_salary" : /project|contract|fixed|two.week/i.test(input.topic) ? "project_value" : undefined);
  const minimum = valueKind === "monthly_salary" ? policy.minimumMonthlySalaryBDT : valueKind === "project_value" ? policy.minimumProjectValueBDT : undefined;
  const belowMinimum = typeof input.proposedValueBDT === "number" && (minimum === undefined || input.proposedValueBDT < minimum);
  const ambiguousValue = typeof input.proposedValueBDT === "number" && minimum === undefined;
  return {
    allowedToDiscuss: topicAllowed,
    requiresApproval: Boolean(input.binding || belowMinimum || ambiguousValue || policy.requireApprovalFor.some((item) => input.topic.toLowerCase().includes(item.toLowerCase()))),
    valueKind,
    applicableMinimumBDT: minimum,
    belowConfiguredMinimum: belowMinimum,
    reason: !topicAllowed ? "Topic is outside the configured negotiation policy." : ambiguousValue ? "Value type is unclear; approval is required." : belowMinimum ? "Proposed value is below the configured minimum." : "Discussion is allowed within policy."
  };
}

export async function evaluateNegotiation(env: Env, input: { topic: string; proposedValueBDT?: number; valueKind?: "monthly_salary" | "project_value"; binding?: boolean }) {
  const policy = await stateStub(env).fetch("https://state/policy").then((response) => response.json<NegotiationPolicy>());
  return evaluateNegotiationPolicy(policy, input);
}
