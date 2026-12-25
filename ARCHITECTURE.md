# Personal Agent — System Architecture & Maintainer Contract

This document is the canonical technical blueprint for the standalone **Personal Agent** platform (`cloudflare-agent`). FUGLU COLLECTION is an unrelated external portfolio project and must never share code, secrets, bindings, or state here.

---

## 0. Mandatory Development & Documentation Cycle

Every AI session and code change MUST read `CHEAT_SHEET_BY_AI_STUDIO.md` first and obey this continuous 5-step loop:

1. **Discuss & Align First:** Clarify requirements, boundaries, tradeoffs, assumptions, and where a task belongs (Agent 1 Cloud Orchestrator vs. Agent 2 Scheduled Tool Runner) before touching code. Never assume ambiguous details.
2. **Update `ARCHITECTURE.md`:** Record structural, module, API, storage, provider-routing, or **Locked Decisions** updates here first.
3. **Track in `WORK_NEEDED.md`:** Queue agreed work cleanly into prioritized bundles (grouping tightly coupled items together).
4. **Implement & Verify:** Execute **one priority bundle at a time** cleanly in code + unit tests, run `npm test && npx tsc --noEmit --noUnusedLocals --noUnusedParameters && npx wrangler deploy --dry-run`.
5. **Close the Loop (`WORK_DONE.md`, `ARCHITECTURE.md`, `FEATURES_AND_TECH_TEMPLATE.md`):** Check off completed items in `WORK_NEEDED.md`, append verified evidence in `WORK_DONE.md`, sync `ARCHITECTURE.md` + `FEATURES_AND_TECH_TEMPLATE.md`, and confirm the active baseline remains accurate.

---

## 1. Two-Agent Hybrid Architecture

Cloudflare Workers excel at low-latency 24/7 orchestration, state management, and API routing, while headless browsers and gated portal sessions belong on a scheduled tool-using companion runner.

```mermaid
flowchart TB
  subgraph Channels[Owner Channels]
    Browser[Web Dashboard<br/>/dashboard]
    Telegram[Private Telegram Chat<br/>/api/telegram/webhook]
    GmailIn[Gmail Inbox Alerts & Replies<br/>Gmail API v3]
  end

  subgraph Agent1[Agent 1: Cloudflare Worker Orchestrator - 24/7 Edge]
    API[Worker Router & Auth Gate<br/>src/index.ts]
    DO[(SQLite Durable Object<br/>PersonalAgentState)]
    Memory[3-Tier Memory<br/>Permanent Approved + 30-Turn Working + Evolving Persona]
    Router[Task-Based AI Router<br/>src/providers.ts & src/vision.ts]
    Cron[Scheduled Cron Triggers<br/>0 2,8,14 * * *]
    API --> DO
    DO --> Memory
    API --> Router
    Cron --> API
  end

  subgraph AI[Specialized AI Providers]
    CF8B[Workers AI 8B Fast<br/>Quick Chat & Triage]
    CF70B[Workers AI 70B<br/>Reasoning, Drafts & Persona Synthesis]
    CFVision[Workers AI Llama 3.2 Vision<br/>Screenshot & Image Extraction]
    ExtFree[Optional External Free / Vision / Paid Endpoints<br/>e.g. Gemini Flash OpenAI-Compatible]
    Router --> CF8B
    Router --> CF70B
    Router --> CFVision
    Router --> ExtFree
  end

  subgraph StorageAndSources[External Storage, Mail & Feeds]
    Drive[(Google Drive API v3<br/>Personal Agent Category Subfolders)]
    GmailOut[Gmail Send / Read<br/>& Resend Fallback]
    Feeds[Open Job APIs & RSS/Atom<br/>RemoteOK, Remotive, Arbeitnow]
    API --> Drive
    API --> GmailOut
    Cron --> Feeds
  end

  subgraph Agent2[Agent 2: Scheduled Remote / Laptop Tool Runner e.g. Antigravity]
    Runner[Browser / Gated Search / Deep Scraper]
    Feeder[CLI Batch Feeder<br/>scripts/feed-opportunity.mjs]
    Runner --> Feeder
    Feeder -->|HTTPS Bearer ADMIN_TOKEN<br/>POST /api/opportunities/batch| API
    Runner -->|Reads Profile & Persona<br/>GET /api/profile, /api/persona| API
    Runner -->|Queues Drafts for Approval<br/>POST /api/communications| API
  end

  Browser -->|HttpOnly Cookie Session| API
  Telegram -->|Secret Header Webhook| API
  GmailIn --> API
```

---

## 2. Three-Tier Memory System

1. **Permanent Approved Memory (`memory`):** Structured profile facts, skills, salary/project floors, work history, and domain rules (`src/memory.ts`, `src/state.ts`).
   - Dashboard `POST /api/memory` entries start unapproved (`approved: false`) until reviewed.
   - Owner `/remember <fact>` commands from authenticated Telegram immediately store approved facts.
2. **Unified Short-Term Working Memory (`shortTermMemory`):**
   - Stores up to **30 recent turns** (each tagged with `role`, `channel`: `telegram | dashboard | system`, `mode`, `content` up to 1,200 chars, and timestamp).
   - Shared across Dashboard and Telegram so context carries seamlessly between devices. Last 16 turns are injected into model context (`src/providers.ts`). Cleared via `/reset` or Dashboard button.
3. **Self-Updating Persona Summary (`personaSummary`):**
   - Evolving behavioral profile (`summary`, `communicationStyle`, `strengthsAndTraits`, `prioritiesAndBoundaries`, `version`, `turnCountAtLastUpdate`).
   - Automatically synthesizes recent cross-channel conversations and approved memories every **6 new turns** (`src/persona.ts`), or on-demand via `/evolve` (Telegram) and `POST /api/persona/consolidate` (Dashboard).
   - Injected as behavioral guidance—never overrides verified facts or negotiation floors.

---

## 3. Google Drive Organized Storage Taxonomy

Uploaded documents and Telegram attachments (`PDF`, `DOCX`, `TXT`, `CSV`, `MD`, `JSON`, `PNG`, `JPEG`, `WebP`, `MP4`, `MOV`, `WebM`, `OGG`, `MP3`, `M4A`, `WAV`, up to 10 MB) are validated via magic-byte / UTF-8 checks and stored privately via **Google Drive API v3** (`src/google-drive.ts`) using `drive.file` scope. Storage is automatically structured under `Personal Agent/` (or configured `GOOGLE_DRIVE_FOLDER_ID`):

- `01 - Resumes & CVs/` (`category: "resume"`)
- `02 - Certificates & Credentials/` (`category: "certificate"`)
- `03 - Portfolio & Case Studies/` (`category: "portfolio"`)
- `04 - Working & Misc/` (`category: "other"`)
- `05 - Active Contracts & Clients/` (`category: "contract"`)

Resolved root and category folder IDs are persisted in Durable Object state (`/drive-folders`) with automatic cache invalidation on Google Drive `404` responses, eliminating repeated folder-search API calls across Worker cold starts. Existing flat files can be sorted cleanly without changing file IDs via `POST /api/documents/organize`, Dashboard **Organize Drive folders**, or Telegram `/drive organize`.

---

## 4. Task-Based AI & Multimodal Routing

- **Fast Chat & Triage (`chat`, `analysis`):** Workers AI `@cf/meta/llama-3.1-8b-instruct-fast` -> enabled external free fallback A/B -> paid fallback (if enabled & budgeted).
- **Heavy Reasoning (`reasoning`, `drafting`, `persona`, `outsourcing` mode):**
  - Default: Workers AI `@cf/meta/llama-3.3-70b-instruct-fp8-fast` -> `8b-fast` -> fallback A/B -> paid.
  - When `REASONING_PREFER_EXTERNAL="true"`: configured external free models (`fallback-a`, `fallback-b`) first -> Workers AI `70b` -> `8b` -> paid.
- **Vision & Multimodal Media (`src/vision.ts`, `POST /api/vision/analyze`, Telegram uploads):**
  - Images (`PNG`, `JPEG`, `WebP`, max 4 MB): routes to enabled `VISION_PROVIDER_*` (OpenAI-compatible `image_url`), then automatically reuses enabled `FREE_FALLBACK_A_*` / `FREE_FALLBACK_B_*` (using Gemini native `inline_data` when targeting `generativelanguage.googleapis.com`), then falls back to Workers AI `@cf/meta/llama-3.2-11b-vision-instruct` (capped at `1.5 MB` inline memory guard).
  - Audio, voice notes, video, and scanned PDFs (max 4 MB inline analysis): routes to Gemini native `inline_data` across enabled `VISION_PROVIDER_*` / `FREE_FALLBACK_A_*` / `FREE_FALLBACK_B_*` slots, with Workers AI `@cf/openai/whisper` fallback for audio `<= 1.5 MB`. Files `> 4 MB` (up to `10 MB`) are still archived safely to Google Drive without crashing the webhook.

---

## 5. Module Inventory & Contracts

| Module | Responsibility | Security & Design Contract |
|---|---|---|
| `src/index.ts` | Auth gate, origin check, body bounds, route dispatch | Fail-closed `REQUIRE_AUTH`; server-side gating of `/dashboard` workspace; rate limiting on expensive AI/send routes |
| `src/state.ts` | Durable Object RPC (`PersonalAgentState`) | Atomic transactions for send-claims, login rate windows, job claims, and usage reservations |
| `src/types.ts` | Shared interfaces, `Env`, `ChatTurn`, `PersonaSummary` | Strict typing across boundaries; no secrets in `vars` |
| `src/agent.ts` | Run orchestration, cron, high-fit auto-briefing & Gmail watcher | Loads shared short-term memory + persona + scoped approved memory; polls tracked Gmail threads + trusted job alerts; auto-drafts up to 3 `score >= 65` non-scam leads with Telegram 1-tap cards; never auto-applies |
| `src/providers.ts` | Multi-provider task router, timeouts, circuit breakers | `AbortController` timeout enforcement; daily budget reservations; untrusted output framing |
| `src/persona.ts` | Evolving persona synthesis & periodic reflection | Strict JSON extraction; preserves factual constraints; non-blocking auto-consolidation |
| `src/vision.ts` | Image, audio, video & scanned-PDF multimodal inference | Magic-byte MIME verification; 4 MB inline external cap / 1.5 MB Workers AI cap; reuses `VISION_PROVIDER_*` & `FREE_FALLBACK_A/B_*` (Gemini native `inline_data`) -> Workers AI Vision / Whisper |
| `src/google-drive.ts` | Google Drive API v3 CRUD + category folder taxonomy | Auto-creates `Personal Agent` & `01`–`05` folders; DO-persisted folder ID cache with 404 self-healing; SHA-256 credential-fingerprinted token cache |
| `src/gmail.ts` | Gmail API v3 MIME send (with attachments & threading) & watcher read | Gated on `GMAIL_ENABLED="true"`; `In-Reply-To`/`References`/`threadId` correlation; curated `TRUSTED_JOB_ALERT_DOMAINS` filter; optional `GMAIL_REFRESH_TOKEN` override |
| `src/documents.ts` | File validation (`saveDocumentFromBytes`), version lineage, Drive organizer | Checks PDF/DOCX/UTF-8/image/video/audio magic bytes up to 10 MB; rolls back Drive file if DO metadata save fails |
| `src/document-text.ts` | Bounded PDF/DOCX/TXT/CSV/MD/JSON text extraction (`extractDocumentTextFromBytes`) | Shared by Drive extraction and Telegram uploads; no silent memory persistence |
| `src/sources.ts` | RSS/Atom feeds + Open Job APIs (`RemoteOK`, `Remotive`, `Arbeitnow`) | HTTPS & public-host validation; `OPEN_JOB_APIS_ENABLED="false"` safe default |
| `src/opportunities.ts` | URL normalization, deterministic `-15%` pre-filter, scoring & risk flags | Discards scam/unpaid/expired & `>15%` below-floor leads pre-LLM; flags `-15%`..`0%` tolerance zone |
| `src/applications.ts` | Application lifecycle stages & local-timezone follow-ups | Idempotent reminder marking per local date |
| `src/drafts.ts`, `src/proposals.ts`, `src/portfolio.ts` | Application email/CV, SOW/proposal, case-study drafting | Uses `taskType: "drafting"` + persona; draft-only outputs |
| `src/docx-export.ts` & `src/pdf-export.ts` | XML-escaped DOCX & Workers-safe PDF generators | Plain text paragraphs only; no macros, active links, or Node `fs` dependencies |
| `src/communications.ts` | Drafts, policy evaluation, send lock, revise/reject | Uses Gmail API when enabled, else Resend/Telegram/WhatsApp; channel-readiness guard + atomic send claim |
| `src/notifications.ts` | Telegram (text + inline keyboards), WhatsApp, Resend | Redacted errors; timeout protected; `answerCallbackQuery` support |
| `src/telegram-webhook.ts` | Owner-only Telegram bot, multimedia uploads & 1-tap inline cockpit | Secret header + `TELEGRAM_CHAT_ID` check; lease-based update dedup; bounded file downloads (`<=10 MB`) with Drive archiving + OCR/text/transcription (`<=4 MB`); `comm:*` & `app:*` callbacks; `/drafts`, `/approve`, `/reject`, `/remember`, `/memories`, `/persona`, `/evolve`, `/drive`, `/inbox [sync]`, `/reset` |
| `src/dashboard.ts` | Auth-gated 7-tab workspace UI | Login gate serves zero workspace HTML when logged out; inline `personaSummary` editor (`PUT /api/persona`); DOCX + PDF draft exports; Gmail sync & encrypted backup/restore UI; zero `innerHTML` sinks |
| `src/security.ts` | HMAC session cookies, constant-time equal, origin & body limits | 8-hour `HttpOnly; Secure; SameSite=Strict` cookie |
| `src/backup.ts` & `src/jobs.ts` | Encrypted AES-256-GCM state backups & resumable job queue | 100k PBKDF2 Workers cap; preserves `personaSummary`, profile, memory & pipeline; bounded retries & leases |
| `scripts/feed-opportunity.mjs` | Companion CLI & context/heartbeat runner for Agent 2 | Pulls `/api/profile` + `/api/persona` (`--sync-context`), pushes 1–20 leads (`POST /api/opportunities/batch`), and posts structured heartbeats (`POST /api/companion/heartbeat`) |

---

## 6. Security & Safety Invariants

1. Zero workspace HTML or private APIs exposed without a valid session cookie or `Authorization: Bearer` header (`REQUIRE_AUTH` fails closed).
2. No runtime secret values in `wrangler.jsonc` or git-tracked files; use Cloudflare Secrets and `.dev.vars` locally.
3. No automated scraping of gated portals (`LinkedIn`, `Facebook`, `Fiverr`) inside the Worker; gated research runs externally in Agent 2 and enters via validated REST APIs.
4. No autonomous outreach or offer acceptance—outbound client/employer messages stay drafts until owner approval.

---

## 7. Locked Decisions (Rejected Approaches — Do Not Re-Propose)

- **No Cloudflare R2 Storage:** R2 was removed to eliminate credit-card billing dependency; document storage uses **Google Drive API v3** (`drive.file` scope) exclusively.
- **No Gated Portal Scraping Inside the Worker:** LinkedIn, Facebook, Fiverr, Upwork, and Bdjobs must never be scraped inside `cloudflare-agent`. Gated discovery belongs in Agent 2 (remote/local scheduled runner) feeding `POST /api/opportunities/batch`.
- **No Autonomous Client Send / Offer Acceptance:** Every client email, WhatsApp reply, or binding price commitment must pause in `draft` until explicit owner approval.
- **No Unauthenticated Workspace Leakage:** `/dashboard` serves only a login card when unauthenticated; zero workspace HTML, API endpoints, or profile state load pre-auth.
- **No Secrets in `wrangler.jsonc` or Client JS:** Runtime tokens and OAuth credentials belong strictly in Cloudflare Secrets / `.dev.vars` (or user-local env vars for Agent 2).
- **No FUGLU Mixing:** FUGLU COLLECTION is an unrelated portfolio project and never shares code, state, bindings, or secrets with this repository.
- **Hard `-15%` Compensation Floor Filter:** Explicit salaries/projects more than `15%` below configured BDT minimums (`< floor * 0.85`), scam/spam, or expired listings are discarded immediately at intake (zero storage, zero AI tokens). Leads within `-15%` to `0%` of the floor are kept and flagged for counter-offer.
- **WhatsApp Is Client-Only (Deferred to Next Version):** Owner command & 1-tap approval stays exclusively on **Telegram**; WhatsApp is reserved strictly for client outreach/conversations (approval-gated) and is **deferred out of the current version** to the next version.
- **Voice / Call Provider Deferred to Next Version:** Evaluated Twilio Voice (requires paid carrier/minutes billing and phone KYC), Vapi/Retell AI (paid per-minute voice AI billing), and manual Telegram voice/Meet links. To keep v1 free-tier-first with zero telephony billing dependencies, live voice/call integration is **deferred to the next version**; interviews and calls continue to be coordinated via Gmail/Telegram drafts.

---

## 8. Target Hybrid Enhancements `[Prioritized in WORK_NEEDED.md]`

1. **Drive Caching, `05 - Active Contracts & Clients`, & Pre-LLM Filter (`Bundle 1` — Completed):** Persists resolved Drive root/category folder IDs inside Durable Object state (with 404 self-healing), adds `contract` category (`05 - Active Contracts & Clients/`), and enforces deterministic `-15%` / scam / expiry filtering before storage or LLM calls.
2. **1-Tap Telegram Decision Loop (`Bundle 2` — Completed):** Pre-drafts high-fit responses (`score >= 65`, non-scam, capped at 3 per cron run) and pushes "Why it fits / Rate & Risk / Draft preview" cards with 1-tap inline buttons (`comm:send|rev|rej`, `app:keep|rev|rej`, `/drafts`, `/approve`, `/reject`).
3. **Two-Way Gmail Loop & Threading (`Bundle 3` — Completed, Quota-Saving Scope):** Correlates outbound Gmail sends via `externalThreadId` + `In-Reply-To`/`References` headers; polls *only* replies on tracked agent threads plus unread emails from curated reputable job-alert domains (`remoteok.com`, `remotive.com`, `weworkremotely.com`, `wellfound.com`, `himalayas.app`, `workingnomads.com`, `toptal.com`, `upwork.com`, `fiverr.com`, `linkedin.com`, `indeed.com`, `glassdoor.com`, `bdjobs.com`, `chakri.com`) backed by a 500-ID Durable Object deduplication cursor; evaluates inbound offers against `NegotiationPolicy`, pushes Telegram Bundle 2 approval cards, and exposes `POST /api/gmail/sync` + `/inbox sync`.
4. **Companion Heartbeat & Dead-Man's Switch (`Bundle 4` — Completed):** `POST/GET /api/companion/heartbeat` tracks Agent 2 runner health, portal cookies, and run counts; triggers immediate Telegram alerts on `auth_expired`/`error` heartbeats and cron dead-man's switch alerts when a registered runner exceeds `COMPANION_MAX_SILENCE_HOURS` (default `24h`), paired with upgraded `scripts/feed-opportunity.mjs` (`--sync-context`, auto-heartbeat).
5. **WhatsApp Client Channel Hardening (`Bundle 5` — Deferred to Next Version):** Architectural blueprint forwarded for the next version:
   - **Signature-Verified Two-Way Client Webhook (`src/whatsapp-webhook.ts`, `src/index.ts`):** `GET /api/whatsapp/webhook` (Meta `hub.mode=subscribe` + constant-time `WHATSAPP_VERIFY_TOKEN` challenge) and `POST /api/whatsapp/webhook` (raw-body HMAC-SHA256 `X-Hub-Signature-256` verification via `WHATSAPP_APP_SECRET`, ignoring `statuses[]` and mismatched `phone_number_id`, 500-ID DO `wamid` deduplication, zero owner command parsing).
   - **Client Correlation & 1-Tap Telegram Approval (`src/whatsapp-webhook.ts`, `src/state.ts`):** Normalized E.164 phone & `context.id` (`wamid`) correlation against `CommunicationRecord`/`OpportunityRecord`/`ApplicationRecord`, BDT floor check (`extractInboundOfferBDT` + `evaluateNegotiationPolicy`), draft-only AI reply saved as `CommunicationRecord`, and 1-tap approval cards pushed to Telegram (`comm:send|rev|rej`).
   - **24-Hour Service Window & Meta Template Messaging (`src/notifications.ts`, `src/communications.ts`):** Track per-phone `lastInboundAt` in Durable Object state; support Meta-approved `type: "template"` payloads (`templateName`, `templateLanguage`, `templateParams`) for outreach/follow-ups outside Meta's 24h customer-service window; return/persist `externalMessageId` (`wamid`); restrict owner `notify()` strictly to Telegram.
6. **Multi-Pool Free Quota Stacking:** Combine Workers AI (10k Neurons/day), Google AI Studio Gemini API (via `FREE_FALLBACK_A_*` / `VISION_PROVIDER_*`), Antigravity weekly agent quota + BYOK key, and deterministic pre-filtering so zero free quotas get wasted on low-value work.

