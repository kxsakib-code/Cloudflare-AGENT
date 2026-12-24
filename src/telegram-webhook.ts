import type { AgentMode, Env, MemoryCategory, MemoryItem, OpportunityRecord, PersonaSummary } from "./types";
import { buildTelegramDecisionKeyboard, processGmailInboxWatch, runAgent } from "./agent";
import { answerTelegramCallback, sendTelegramMessage } from "./notifications";
import { stateStub } from "./state";
import { constantTimeEqual } from "./security";
import { listDocuments, organizeDocumentsInDrive } from "./documents";
import { folderNameForCategory } from "./google-drive";
import { isGmailConfigured, listRecentGmailMessages } from "./gmail";
import { consolidatePersona } from "./persona";
import { approveAndSend, isChannelReadyForSend, listCommunications, rejectCommunication, reviseCommunicationDraft } from "./communications";
import { listApplications, updateApplication } from "./applications";
import { updateOpportunity } from "./opportunities";
import { runAI } from "./providers";

interface TelegramUpdate {
  update_id?: number;
  message?: { text?: string; chat?: { id?: number | string } };
  callback_query?: {
    id?: string;
    from?: { id?: number | string };
    message?: { chat?: { id?: number | string }; message_id?: number; text?: string };
    data?: string;
  };
}

type ParsedCommand =
  | { kind: "help" }
  | { kind: "reset" }
  | { kind: "remember"; content: string }
  | { kind: "memories" }
  | { kind: "persona" }
  | { kind: "evolve" }
  | { kind: "drive"; action: string }
  | { kind: "inbox"; query: string }
  | { kind: "drafts" }
  | { kind: "approve"; prefix: string }
  | { kind: "reject"; prefix: string }
  | { kind: "agent"; mode: AgentMode; instruction: string; userTurn: string };

function inferMemoryCategory(content: string): MemoryCategory {
  if (/\b(salary|bdt|rate|compensation|pay|minimum|floor|budget|usd)\b/i.test(content)) return "salary_preferences";
  if (/\b(negotiat|contract|approval|deadline|scope|payment terms?)\b/i.test(content)) return "negotiation_rules";
  if (/\b(skill|stack|react|node|python|typescript|cloudflare|cctv|autocad|visio|network|dns|dhcp|vpn|vlan|windows server|active directory|ai|automation|security|elv|fire alarm)\b/i.test(content)) return "technical_skills";
  if (/\b(project|built|launched|portfolio|case study|fuglu|website|e-commerce)\b/i.test(content)) return "projects";
  if (/\b(worked|experience|company|employer|role|job history|years at|manager|engineer)\b/i.test(content)) return "work_history";
  if (/\b(service|package|deliverable|consulting)\b/i.test(content)) return "service_packages";
  if (/\b(prefer|remote|dhaka|hybrid|relocat|timezone|availability|notice)\b/i.test(content)) return "career_preferences";
  return "professional_profile";
}

function parseMessage(text: string): ParsedCommand {
  const trimmed = text.trim();
  const command = trimmed.match(/^\/(career|outsourcing|portfolio|help|start|reset|remember|memories|persona|evolve|drive|inbox|drafts|approve|reject)(?:@[^\s]+)?(?:\s+([\s\S]*))?$/i);
  if (command) {
    const name = command[1].toLowerCase();
    const arg = (command[2] || "").trim();
    if (name === "help" || name === "start") return { kind: "help" };
    if (name === "reset") return { kind: "reset" };
    if (name === "remember") return { kind: "remember", content: arg };
    if (name === "memories") return { kind: "memories" };
    if (name === "persona") return { kind: "persona" };
    if (name === "evolve") return { kind: "evolve" };
    if (name === "drive") return { kind: "drive", action: arg.toLowerCase() };
    if (name === "inbox") return { kind: "inbox", query: arg };
    if (name === "drafts") return { kind: "drafts" };
    if (name === "approve") return { kind: "approve", prefix: arg };
    if (name === "reject") return { kind: "reject", prefix: arg };
    const instruction = arg || "Review my current priorities and suggest my next safe actions.";
    return { kind: "agent", mode: name as AgentMode, instruction, userTurn: trimmed };
  }
  return {
    kind: "agent",
    mode: "career",
    instruction: `Reply conversationally to my message. Answer questions and help with career, work, and planning using my approved profile, evolving owner persona, and shared short-term working memory across Telegram and Dashboard. Do not contact anyone or make commitments.\n\nMy message:\n${trimmed}`,
    userTurn: trimmed
  };
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export async function handleCallbackAction(
  env: Env,
  data: string
): Promise<{ toast: string; message: string; inlineKeyboard?: ReturnType<typeof buildTelegramDecisionKeyboard> }> {
  const parts = data.trim().split(":");
  if (parts.length !== 3) return { toast: "Unsupported button action", message: "Unsupported button action." };
  const [entity, action, id] = parts;

  if (entity === "comm") {
    const records = await listCommunications(env);
    const draft = records.find((item) => item.id === id);
    if (!draft) return { toast: "Draft not found", message: `Draft ${id.slice(0, 8)} was not found.` };

    if (action === "send") {
      if (draft.status !== "draft" && draft.status !== "approved") {
        return { toast: `Already ${draft.status}`, message: `Draft ${id.slice(0, 8)} is already ${draft.status}.` };
      }
      const readiness = isChannelReadyForSend(env, draft.channel);
      if (!readiness.ready) {
        return { toast: "Channel not enabled", message: `Cannot send draft ${id.slice(0, 8)}: ${readiness.reason}` };
      }
      const result = await approveAndSend(env, id);
      if (result.status === "sent") {
        if (result.relatedApplicationId) {
          await updateApplication(env, { id: result.relatedApplicationId, stage: "contacted" }).catch(() => undefined);
        }
        return { toast: "Sent!", message: `✅ Sent via ${result.channel} to ${result.recipient} (ID: ${id.slice(0, 8)}).` };
      }
      return { toast: "Delivery failed", message: `⚠️ Delivery failed for ${id.slice(0, 8)}: ${result.error || "check channel setup"}` };
    }
    if (action === "rev") {
      if (draft.status !== "draft") {
        return { toast: `Cannot revise (${draft.status})`, message: `Draft ${id.slice(0, 8)} cannot be revised because its status is ${draft.status}.` };
      }
      const revised = await reviseCommunicationDraft(env, id);
      return {
        toast: "Revised draft ready",
        message: `✏️ Revised ${revised.channel} draft for ${revised.recipient}:\n${revised.subject ? `Subject: ${revised.subject}\n\n` : ""}${revised.body}`.slice(0, 3800),
        inlineKeyboard: buildTelegramDecisionKeyboard({ commId: revised.id })
      };
    }
    if (action === "rej") {
      if (!["draft", "approved"].includes(draft.status)) {
        return { toast: `Already ${draft.status}`, message: `Draft ${id.slice(0, 8)} is already ${draft.status}.` };
      }
      await rejectCommunication(env, id);
      return { toast: "Draft rejected", message: `❌ Draft ${id.slice(0, 8)} marked rejected.` };
    }
  }

  if (entity === "app") {
    const applications = await listApplications(env);
    const app = applications.find((item) => item.id === id);
    if (!app) return { toast: "Application not found", message: `Application ${id.slice(0, 8)} was not found.` };
    if (action === "keep") {
      await updateApplication(env, { id: app.id, stage: "shortlisted" });
      await updateOpportunity(env, { id: app.opportunityId, status: "shortlisted" }).catch(() => undefined);
      return { toast: "Shortlisted!", message: `⭐ Lead shortlisted (App ID: ${app.id.slice(0, 8)}).` };
    }
    if (action === "rej") {
      await updateApplication(env, { id: app.id, stage: "rejected" });
      await updateOpportunity(env, { id: app.opportunityId, status: "rejected" }).catch(() => undefined);
      return { toast: "Lead rejected", message: `🗑️ Lead marked rejected (App ID: ${app.id.slice(0, 8)}).` };
    }
    if (action === "rev") {
      const opportunities = await stateStub(env).fetch("https://state/opportunities").then((r) => r.json<OpportunityRecord[]>());
      const opp = opportunities.find((item) => item.id === app.opportunityId);
      const personaSummary = await stateStub(env).fetch("https://state/persona").then((r) => (r.ok ? r.json<PersonaSummary>() : undefined)).catch(() => undefined);
      const aiRes = await runAI(env, {
        mode: opp?.kind === "employment" ? "career" : "outsourcing",
        taskType: "drafting",
        personaSummary,
        requestId: crypto.randomUUID(),
        instruction: "Revise and sharpen this application/client pitch so it is concise, persuasive, and aligned with owner pricing floors. Return plain text only.",
        context: `Opportunity: ${opp?.title || app.opportunityId}\nCurrent pitch:\n${app.notes || "(none)"}`
      });
      const updatedNotes = aiRes.text.trim().slice(0, 4800);
      if (updatedNotes) {
        await updateApplication(env, { id: app.id, notes: updatedNotes });
      }
      return {
        toast: "Pitch revised",
        message: `✏️ Revised pitch for ${opp?.title || app.opportunityId}:\n\n${(updatedNotes || app.notes || "").slice(0, 3200)}`,
        inlineKeyboard: buildTelegramDecisionKeyboard({ applicationId: app.id, url: opp?.url })
      };
    }
  }

  return { toast: "Unknown action", message: "Unknown button action." };
}

async function handleCommand(env: Env, input: ParsedCommand): Promise<{ text: string; inlineKeyboard?: ReturnType<typeof buildTelegramDecisionKeyboard> }> {
  if (input.kind === "help") {
    return {
      text: [
        "Personal Agent commands:",
        "/career <question> — job search & career context",
        "/outsourcing <task> — client leads, scope & pricing floor",
        "/portfolio <question> — verified projects & case studies",
        "/remember <fact> — save an approved fact to permanent memory",
        "/memories — show saved permanent memory counts & latest facts",
        "/persona — view how the agent currently understands your personality & preferences",
        "/evolve — synthesize recent conversations into an improved persona summary now",
        "/drafts — list pending outbound drafts ready for 1-tap approval",
        "/approve <id> — approve and send a pending communication draft",
        "/reject <id> — reject a pending communication draft",
        "/reset — clear shared short-term working memory (keeps permanent memories & persona)",
        "/drive [organize] — list Drive category folders or sort existing files",
        "/inbox [sync|query] — run tracked-thread/job-alert sync or read recent Gmail messages",
        "Plain messages share short-term working memory across both Telegram and Dashboard and continuously refine the agent's understanding of you."
      ].join("\n")
    };
  }
  if (input.kind === "reset") {
    const res = await stateStub(env).fetch("https://state/memory/short-term", { method: "DELETE" });
    if (!res.ok) throw new Error("Failed to clear short-term memory");
    return { text: "Shared short-term working memory cleared. Your approved facts and evolving persona summary remain intact." };
  }
  if (input.kind === "remember") {
    if (!input.content) return { text: "Usage: /remember <fact to save>\nExample: /remember I have 6 years of enterprise CCTV and access control experience." };
    const category = inferMemoryCategory(input.content);
    const res = await stateStub(env).fetch("https://state/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category,
        content: input.content.slice(0, 2000),
        source: "telegram",
        approved: true
      })
    });
    if (!res.ok) return { text: "Could not save memory (limit reached or invalid input). Review memories on the dashboard." };
    const saved = await res.json<MemoryItem>();
    return { text: `Saved & approved memory (${saved.category}):\n${saved.content.slice(0, 300)}\nID: ${saved.id.slice(0, 8)}` };
  }
  if (input.kind === "memories") {
    const items = await stateStub(env).fetch("https://state/memory").then((r) => r.json<MemoryItem[]>());
    const approved = items.filter((item) => item.approved);
    const pending = items.length - approved.length;
    if (!items.length) return { text: "No permanent memories saved yet. Use /remember <fact> to store facts." };
    const latest = approved.slice(-10).reverse().map((item, idx) => `${idx + 1}. [${item.category}] ${item.content.slice(0, 180)}`);
    const header = `Permanent memories: ${approved.length} approved, ${pending} pending.`;
    return { text: (latest.length ? `${header}\n\nLatest approved:\n${latest.join("\n")}` : `${header}\nApprove pending items in the dashboard or use /remember.`).slice(0, 3900) };
  }
  if (input.kind === "persona") {
    const persona = await stateStub(env).fetch("https://state/persona").then((r) => r.json<PersonaSummary>());
    if (!persona.summary) {
      return { text: "Persona understanding is not synthesized yet. Keep chatting across Telegram/Dashboard or run /evolve after a few turns." };
    }
    return {
      text: [
        `Owner Persona Summary (v${persona.version}):`,
        persona.summary,
        persona.communicationStyle ? `\nCommunication style: ${persona.communicationStyle}` : "",
        persona.strengthsAndTraits.length ? `\nTraits & strengths: ${persona.strengthsAndTraits.join("; ")}` : "",
        persona.prioritiesAndBoundaries.length ? `\nPriorities & boundaries: ${persona.prioritiesAndBoundaries.join("; ")}` : ""
      ].filter(Boolean).join("\n").slice(0, 3900)
    };
  }
  if (input.kind === "evolve") {
    const result = await consolidatePersona(env);
    if (!result.updated) {
      return { text: "Need at least some conversation turns or approved memories (and an available AI provider) to update the persona summary." };
    }
    return { text: `Persona updated to v${result.persona.version} (using ${result.provider}):\n\n${result.persona.summary}`.slice(0, 3900) };
  }
  if (input.kind === "drafts") {
    const drafts = (await listCommunications(env)).filter((item) => item.status === "draft" || item.status === "approved");
    if (!drafts.length) return { text: "No pending outbound drafts queued right now." };
    const latest = drafts[drafts.length - 1];
    const lines = drafts.slice(-6).reverse().map((item, idx) => `${idx + 1}. [${item.id.slice(0, 8)}] ${item.channel} -> ${item.recipient}\n   ${item.subject || item.body.slice(0, 90)}`);
    return {
      text: `Pending drafts (${drafts.length}):\n\n${lines.join("\n\n")}\n\nLatest draft buttons below (or use /approve <id> / /reject <id>).`.slice(0, 3900),
      inlineKeyboard: buildTelegramDecisionKeyboard({ commId: latest.id })
    };
  }
  if (input.kind === "approve") {
    if (!input.prefix) return { text: "Usage: /approve <draft-id-prefix>" };
    const drafts = (await listCommunications(env)).filter((item) => (item.status === "draft" || item.status === "approved") && item.id.startsWith(input.prefix));
    if (!drafts.length) return { text: `No pending draft matched ID prefix "${input.prefix}".` };
    if (drafts.length > 1) return { text: `Multiple drafts matched "${input.prefix}". Provide a longer prefix.` };
    const res = await handleCallbackAction(env, `comm:send:${drafts[0].id}`);
    return { text: res.message, inlineKeyboard: res.inlineKeyboard };
  }
  if (input.kind === "reject") {
    if (!input.prefix) return { text: "Usage: /reject <draft-id-prefix>" };
    const drafts = (await listCommunications(env)).filter((item) => (item.status === "draft" || item.status === "approved") && item.id.startsWith(input.prefix));
    if (!drafts.length) return { text: `No pending draft matched ID prefix "${input.prefix}".` };
    if (drafts.length > 1) return { text: `Multiple drafts matched "${input.prefix}". Provide a longer prefix.` };
    const res = await handleCallbackAction(env, `comm:rej:${drafts[0].id}`);
    return { text: res.message };
  }
  if (input.kind === "drive") {
    if (input.action === "organize") {
      const summary = await organizeDocumentsInDrive(env);
      return { text: `Google Drive organized (${summary.total} file(s)): ${summary.moved} moved into category folders, ${summary.alreadyOrganized} already organized.` };
    }
    const docs = await listDocuments(env);
    if (!docs.length) return { text: "No documents uploaded yet. Upload PDF, DOCX, or TXT files from the dashboard Documents tab." };
    const lines = docs.slice(0, 20).map((doc, idx) => `${idx + 1}. ${doc.name}\n   Folder: Personal Agent/${folderNameForCategory(doc.category)} (${formatBytes(doc.size)})`);
    return { text: `Google Drive documents (${docs.length}):\n${lines.join("\n")}\n\nTip: run /drive organize to sort any older files into category subfolders.`.slice(0, 3900) };
  }
  if (input.kind === "inbox") {
    if (!isGmailConfigured(env)) {
      return { text: "Gmail inbox is not enabled yet.\nTo turn it on:\n1. Add gmail.readonly + gmail.send (or gmail.modify) scope to your Google OAuth refresh token.\n2. Set GMAIL_REFRESH_TOKEN secret (or reuse GOOGLE_REFRESH_TOKEN).\n3. Set GMAIL_ENABLED=\"true\" in wrangler.jsonc and deploy." };
    }
    if (input.query.toLowerCase() === "sync") {
      const synced = await processGmailInboxWatch(env);
      return {
        text: `Gmail watcher synced: ${synced.trackedReplies} tracked reply(ies), ${synced.counterDrafts} counter-draft card(s), ${synced.alertsIngested} trusted alert(s) ingested.`
      };
    }
    const messages = await listRecentGmailMessages(env, { query: input.query || "newer_than:7d", maxResults: 8 });
    if (!messages.length) return { text: `No Gmail messages matched "${input.query || "newer_than:7d"}".` };
    const lines = messages.map((msg, idx) => `${idx + 1}. ${msg.subject}\nFrom: ${msg.from}\n${msg.snippet.slice(0, 140)}`);
    return { text: `Recent Gmail messages (${messages.length}):\n\n${lines.join("\n\n")}`.slice(0, 3900) };
  }

  const response = await runAgent(env, input.mode, input.instruction, {
    notifyOwner: false,
    markOpportunitiesReviewed: false,
    channel: "telegram",
    userTurn: input.userTurn
  });
  return { text: response.text.slice(0, 3900) };
}

export async function handleTelegramWebhook(request: Request, env: Env): Promise<Response> {
  const configuredSecret = env.TELEGRAM_WEBHOOK_SECRET;
  if (!configuredSecret || !/^[A-Za-z0-9_-]{1,256}$/.test(configuredSecret) || !env.TELEGRAM_CHAT_ID || env.TELEGRAM_CHAT_ID.length > 80 || !env.TELEGRAM_BOT_TOKEN) return Response.json({ error: "Telegram webhook is not configured" }, { status: 503 });
  const suppliedSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
  if (!constantTimeEqual(suppliedSecret, configuredSecret)) return Response.json({ error: "Unauthorized webhook" }, { status: 403 });
  let update: TelegramUpdate;
  try { update = await request.json() as TelegramUpdate; }
  catch { return Response.json({ error: "Invalid Telegram update" }, { status: 400 }); }
  if (!Number.isSafeInteger(update?.update_id)) return Response.json({ ok: true, ignored: true });

  const isCallback = Boolean(update.callback_query?.id && typeof update.callback_query.data === "string");
  const isTextMessage = Boolean(update.message && typeof update.message.text === "string" && update.message.text.length <= 3500 && (typeof update.message.chat?.id === "string" || typeof update.message.chat?.id === "number"));
  if (!isCallback && !isTextMessage) return Response.json({ ok: true, ignored: true });

  const chatId = isCallback
    ? (update.callback_query?.message?.chat?.id ?? update.callback_query?.from?.id)
    : update.message?.chat?.id;
  if (String(chatId) !== env.TELEGRAM_CHAT_ID) return Response.json({ ok: true, ignored: true });

  const claim = await stateStub(env).fetch("https://state/telegram/update/claim", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
  });
  if (!claim.ok && claim.status !== 409) return Response.json({ error: "Could not accept Telegram update" }, { status: 503 });
  if (!(await claim.json<{ claimed: boolean }>()).claimed) return Response.json({ ok: true, duplicate: true });

  try {
    if (isCallback && update.callback_query?.id && update.callback_query.data) {
      const outcome = await handleCallbackAction(env, update.callback_query.data);
      await answerTelegramCallback(env, update.callback_query.id, outcome.toast);
      await sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, outcome.message.slice(0, 3900), {
        inlineKeyboard: outcome.inlineKeyboard
      });
    } else if (update.message?.text) {
      const input = parseMessage(update.message.text);
      const reply = await handleCommand(env, input);
      await sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, reply.text.slice(0, 3900), {
        inlineKeyboard: reply.inlineKeyboard
      });
    }
    await stateStub(env).fetch("https://state/telegram/update/complete", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
    }).catch(() => undefined);
    return Response.json({ ok: true });
  } catch {
    if (isCallback && update.callback_query?.id) {
      await answerTelegramCallback(env, update.callback_query.id, "Action failed");
    }
    await stateStub(env).fetch("https://state/telegram/update/release", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
    }).catch(() => undefined);
    console.error(JSON.stringify({ event: "telegram_webhook_processing_failed", updateId: update.update_id }));
    return Response.json({ error: "Telegram message could not be processed; resend it or use the dashboard." }, { status: 503 });
  }
}
