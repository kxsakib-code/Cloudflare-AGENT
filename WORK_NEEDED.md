# Personal Agent — Work Needed (Prioritized Backlog)

> **Operating Rule:** Follow `CHEAT_SHEET_BY_AI_STUDIO.md` strictly. Before executing any bundle below, resolve open questions (`Step 1`), update `ARCHITECTURE.md` if designs shift (`Step 2`), execute **one priority bundle at a time**, verify cleanly (`Step 4`), and close the loop in `WORK_DONE.md` (`Step 5`).

---

## Owner Setup Gates (External Config & Deploy — No Code Changes Required)

- [ ] **Deploy Latest Code to Cloudflare:** Push latest verified commits to GitHub (`cloudflare-agent`) and confirm `/health` reports `storageConfigured: true` and `visionConfigured: true`.
- [ ] **Enable Live Gmail Credentials:** Re-authorize Google OAuth refresh token with Gmail scopes (`gmail.send` + `gmail.readonly` or `gmail.modify`), set `GMAIL_REFRESH_TOKEN` secret, set `GMAIL_ENABLED="true"` in `wrangler.jsonc`, and verify `/inbox` + Dashboard inbox read.
- [ ] **Enable Live Discovery & Cron Schedule:** Set `OPEN_JOB_APIS_ENABLED="true"` and `AGENT_ENABLED="true"` in `wrangler.jsonc` once Telegram alerts are verified.
- [ ] **Stack Free External Gemini Quota (AI Studio + Antigravity BYOK):** Add free Google AI Studio Gemini API key to Cloudflare Secrets (`FREE_FALLBACK_A_API_KEY` / `VISION_PROVIDER_API_KEY`), configure OpenAI-compatible URL/model, set `REASONING_PREFER_EXTERNAL="true"` if desired, and optionally enable BYOK inside local/remote Antigravity settings.

---

## Prioritized Engineering Bundles (Execute One Bundle at a Time)

### Priority Bundle 6 — Dashboard UX, Export & Security Polish `[Code Complete — Live Deploy Pending]`
- [x] **Dashboard Inline Persona Editor:** Added direct editing controls (`summary`, `communicationStyle`, `strengthsAndTraits`, `prioritiesAndBoundaries`, and `Save persona` -> `PUT /api/persona`) in the Dashboard Profile tab alongside JSON/auto-evolution.
- [x] **PDF Export Support:** Added Workers-compatible pure-TS PDF 1.4 generator (`src/pdf-export.ts`), `POST /api/documents/export-pdf`, and PDF download buttons alongside DOCX export for application materials, proposals/SOWs, and portfolio case studies.
- [x] **Dashboard Encrypted Backup/Restore, Readiness Check & Gmail Sync UI:** Added in-browser AES-256-GCM backup export/restore controls, `/health` readiness check button, and one-click Gmail tracked-thread sync (`POST /api/gmail/sync`) in `src/dashboard.ts`.
- [ ] **Live Security & Backup Restore Rehearsal:** Automated Worker HTTP export -> wipe -> restore rehearsal (including `personaSummary` preservation in `src/backup.ts`) verified in `tests/core.test.ts`; perform live click-through rehearsal on the deployed Cloudflare Worker once Owner Setup Gates above are deployed.

### Priority Bundle 7 — Telegram Multimedia & Multimodal AI Hardening `[Code Complete — Live Deploy Pending]`
- [x] **Expanded Upload Validation & Shared Text Extraction (`src/documents.ts`, `src/document-text.ts`):** Added magic-byte / UTF-8 validation for `PNG/JPEG/WebP`, `OGG/MP3/M4A/WAV`, `MP4/MOV/WebM`, `PDF`, `DOCX`, and `TXT/CSV/MD/JSON` (`10 MB` cap), shared `saveDocumentFromBytes()` / `extractDocumentTextFromBytes()`, and synced Dashboard file picker wording and `accept` attributes (`src/dashboard.ts`).
- [x] **Multimodal Vision, Audio, Video & Scanned-PDF Routing (`src/vision.ts`, `src/index.ts`):** Added `analyzeMultimodalMedia()` (Gemini native `inline_data` across enabled `VISION_PROVIDER_*` and `FREE_FALLBACK_A/B_*` slots, plus Workers AI `@cf/openai/whisper` fallback for `audio/* <= 1.5 MB`) and updated `/health` `visionConfigured` detection.
- [x] **Telegram Multimedia Webhook Hardening (`src/telegram-webhook.ts`, `src/agent.ts`):** Handled `photo`, `document`, `video`, `video_note`, `voice`, and `audio` messages with strict `file_id` / `file_path` checks, bounded streaming downloads (`10 MB`), non-fatal Drive archiving, accurate fallback wording when Drive is unconfigured or upload fails, and `TS2353` call-site fix.
- [ ] **Live Telegram Multimedia Smoke Test:** Send a real photo, voice note, PDF, and short video clip to the deployed bot once Owner Setup Gates (free Gemini key + redeploy) are live to confirm end-to-end replies and optional Drive archiving.

---

## Next Version Backlog (Deferred — Not In Current Release)

### Priority Bundle 5 — WhatsApp Client Channel Hardening `[Deferred to Next Version]`
*(Excluded from the current version by owner decision. Owner stays strictly on Telegram; WhatsApp is dedicated to clients. Full architecture blueprint preserved in `ARCHITECTURE.md` Section 8.)*
- [ ] **Two-Way Client WhatsApp Webhook (`src/index.ts`, `src/whatsapp-webhook.ts`, `src/state.ts`):** Add `GET`/`POST /api/whatsapp/webhook` with Meta `WHATSAPP_VERIFY_TOKEN` challenge + raw-body `X-Hub-Signature-256` (`WHATSAPP_APP_SECRET`) validation, `phone_number_id` filtering, DO `wamid` deduplication, E.164/`context.id` lead correlation, BDT floor evaluation, draft-only reply generation, and 1-tap Telegram approval cards (zero owner commands on WhatsApp).
- [ ] **24h Window & Meta Template Messaging (`src/notifications.ts`, `src/communications.ts`, `src/types.ts`):** Track per-phone `lastInboundAt` in DO state, support Meta-approved `type: "template"` payloads for client outreach/follow-ups outside Meta's 24-hour customer-service window, persist returned `externalMessageId`, and keep owner `notify()` strictly on Telegram.

### Voice / Call Provider Integration `[Deferred to Next Version]`
*(Evaluation recorded in `ARCHITECTURE.md`: paid telephony/AI-voice APIs like Twilio Voice and Vapi/Retell are deferred to preserve v1's zero-billing, free-quota-stacking baseline; call scheduling uses Gmail/Telegram drafts.)*
- [ ] **Approved Voice / Call Provider Integration:** Select and integrate a telephony or voice-AI provider when ready for paid minutes/phone registration.
