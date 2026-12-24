import type { Env } from "./types";

export interface TelegramInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export async function sendTelegramMessage(
  env: Env,
  recipient: string,
  message: string,
  options: { inlineKeyboard?: TelegramInlineButton[][] } = {}
): Promise<void> {
  if (!recipient.trim() || recipient.length > 254) throw new Error("invalid recipient");
  if (!message.trim() || message.length > 4000) throw new Error("message must be 1 to 4000 characters");
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  const payload: Record<string, unknown> = { chat_id: recipient, text: message };
  if (options.inlineKeyboard?.length) {
    payload.reply_markup = { inline_keyboard: options.inlineKeyboard };
  }
  const url = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`;
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`Telegram HTTP ${response.status}`);
}

export async function answerTelegramCallback(env: Env, callbackQueryId: string, text?: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !callbackQueryId.trim()) return;
  const url = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`;
  await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      text: text ? text.slice(0, 190) : undefined
    })
  }).catch(() => undefined);
}

export async function sendMessage(env: Env, channel: "telegram" | "whatsapp", recipient: string, message: string): Promise<void> {
  if (channel !== "telegram" && channel !== "whatsapp") throw new Error("unsupported outbound channel");
  if (!recipient.trim() || recipient.length > 254) throw new Error("invalid recipient");
  if (!message.trim() || message.length > 4000) throw new Error("message must be 1 to 4000 characters");
  const signal = AbortSignal.timeout(10000);
  if (channel === "telegram") {
    await sendTelegramMessage(env, recipient, message);
    return;
  }
  if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) throw new Error("WhatsApp credentials are not configured");
  const version = env.WHATSAPP_GRAPH_API_VERSION || "v27.0";
  if (!/^v\d+\.0$/.test(version)) throw new Error("Invalid WhatsApp Graph API version setting");
  const url = `https://graph.facebook.com/${version}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    signal, body: JSON.stringify({ messaging_product: "whatsapp", to: recipient, type: "text", text: { body: message } })
  });
  if (!response.ok) throw new Error(`WhatsApp HTTP ${response.status}`);
}

export async function notifyTelegramBrief(
  env: Env,
  message: string,
  inlineKeyboard?: TelegramInlineButton[][]
): Promise<boolean> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return false;
  try {
    await sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, message.slice(0, 4000), { inlineKeyboard });
    return true;
  } catch {
    console.error(JSON.stringify({ event: "notification_failed", channel: "telegram_brief", error: "delivery_failed" }));
    return false;
  }
}

export async function notify(env: Env, message: string): Promise<boolean> {
  let delivered = false;
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try { await sendMessage(env, "telegram", env.TELEGRAM_CHAT_ID, message); delivered = true; }
    catch { console.error(JSON.stringify({ event: "notification_failed", channel: "telegram", error: "delivery_failed" })); }
  }
  if (env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_RECIPIENT_PHONE) {
    try { await sendMessage(env, "whatsapp", env.WHATSAPP_RECIPIENT_PHONE, message); delivered = true; }
    catch { console.error(JSON.stringify({ event: "notification_failed", channel: "whatsapp", error: "delivery_failed" })); }
  }
  return delivered;
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  return btoa(binary);
}

export async function sendEmail(env: Env, recipient: string, subject: string, body: string, attachments: Array<{ name: string; contentType: string; bytes: Uint8Array }>, idempotencyKey: string): Promise<void> {
  if ((env.EMAIL_ENABLED || "").toLowerCase() !== "true") throw new Error("Email sending is disabled");
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new Error("Email provider configuration is incomplete");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.EMAIL_FROM) || !subject.trim() || subject.length > 250 || !body.trim() || body.length > 4000) throw new Error("Invalid email fields");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(10000),
    headers: { "Authorization": `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [recipient], subject, text: body, attachments: attachments.map((attachment) => ({ filename: attachment.name, content: base64(attachment.bytes), content_type: attachment.contentType })) })
  });
  if (!response.ok) throw new Error(`Email provider HTTP ${response.status}`);
}
