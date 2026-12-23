import type { AgentMode, Env } from "./types";
import { runAgent } from "./agent";
import { sendMessage } from "./notifications";
import { stateStub } from "./state";
import { constantTimeEqual } from "./security";

interface TelegramUpdate {
  update_id?: number;
  message?: { text?: string; chat?: { id?: number | string } };
}

function parseMessage(text: string): { mode: AgentMode; instruction: string } | { help: true } {
  const trimmed = text.trim();
  const command = trimmed.match(/^\/(career|outsourcing|portfolio|help|start)(?:@[^\s]+)?(?:\s+([\s\S]*))?$/i);
  if (command) {
    const name = command[1].toLowerCase();
    if (name === "help" || name === "start") return { help: true };
    const instruction = (command[2] || "Review my current priorities and suggest my next safe actions.").trim();
    return { mode: name as AgentMode, instruction };
  }
  return { mode: "career", instruction: `Reply conversationally to my message. Answer questions and help with career, work, and planning using my approved profile context. Do not contact anyone or make commitments.\n\nMy message:\n${trimmed}` };
}

export async function handleTelegramWebhook(request: Request, env: Env): Promise<Response> {
  const configuredSecret = env.TELEGRAM_WEBHOOK_SECRET;
  if (!configuredSecret || !/^[A-Za-z0-9_-]{1,256}$/.test(configuredSecret) || !env.TELEGRAM_CHAT_ID || env.TELEGRAM_CHAT_ID.length > 80 || !env.TELEGRAM_BOT_TOKEN) return Response.json({ error: "Telegram webhook is not configured" }, { status: 503 });
  const suppliedSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
  if (!constantTimeEqual(suppliedSecret, configuredSecret)) return Response.json({ error: "Unauthorized webhook" }, { status: 403 });
  let update: TelegramUpdate;
  try { update = await request.json() as TelegramUpdate; }
  catch { return Response.json({ error: "Invalid Telegram update" }, { status: 400 }); }
  if (!Number.isSafeInteger(update?.update_id) || !update.message || typeof update.message.text !== "string" || update.message.text.length > 3500 || (typeof update.message.chat?.id !== "string" && typeof update.message.chat?.id !== "number")) return Response.json({ ok: true, ignored: true });
  if (String(update.message.chat.id) !== env.TELEGRAM_CHAT_ID) return Response.json({ ok: true, ignored: true });

  const claim = await stateStub(env).fetch("https://state/telegram/update/claim", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
  });
  if (!claim.ok && claim.status !== 409) return Response.json({ error: "Could not accept Telegram update" }, { status: 503 });
  if (!(await claim.json<{ claimed: boolean }>()).claimed) return Response.json({ ok: true, duplicate: true });

  try {
    const input = parseMessage(update.message.text);
    const reply = "help" in input
      ? "Personal Agent commands:\n/career your question or task\n/outsourcing your client/project task\n/portfolio your project question\nPlain messages use career/profile context. This chat is private to the configured owner. The agent cannot contact employers or accept terms from Telegram."
      : (await runAgent(env, input.mode, input.instruction, { notifyOwner: false, markOpportunitiesReviewed: false })).text;
    await sendMessage(env, "telegram", env.TELEGRAM_CHAT_ID, reply.slice(0, 3900));
    await stateStub(env).fetch("https://state/telegram/update/complete", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
    }).catch(() => undefined);
    return Response.json({ ok: true });
  } catch {
    await stateStub(env).fetch("https://state/telegram/update/release", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateId: update.update_id })
    }).catch(() => undefined);
    console.error(JSON.stringify({ event: "telegram_webhook_processing_failed", updateId: update.update_id }));
    return Response.json({ error: "Telegram message could not be processed; resend it or use the dashboard." }, { status: 503 });
  }
}
