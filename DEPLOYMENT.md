# Personal Agent - Complete Deployment Guide

**Standalone Cloudflare Worker for owner-only career, client, and outsourcing assistance**

Version 2.0 | 23 December 2026 | Audience: owner/operator

> **Read this first:** This is the complete deployment guide for `cloudflare-agent` (the standalone Sakib Personal Career and Outsourcing Agent). It covers prerequisites, local setup, every setting and secret, Cloudflare deployment, live smoke tests, optional channels and AI providers, backups, rollback, troubleshooting, and shutdown. It is a single-owner application, not a multi-tenant service. Live account bindings, OAuth tokens, providers, channels, cron delivery, and restore behavior must still be verified on your own Cloudflare account before you rely on them.

> **Local verification status:** The Google Drive v3 storage migration, Telegram multimedia uploads (photos, PDFs, DOCX, structured text, audio/voice notes, video up to 10 MB / 4 MB inline AI), Gemini native multimodal routing + Whisper fallback, Gmail two-way loop, Telegram 1-tap inline cockpit, Agent 2 companion heartbeat watchdog, Open Job APIs, inline persona editor, multi-page PDF 1.4 export, encrypted backup/restore UI, and full security/logic audit updates are included in this release. The generated PDF (`Personal-Agent-Deployment-Manual.pdf`) is a convenience copy of this Markdown guide; rebuild it after edits with `npm run manual:pdf`.

## 1. What you are deploying

The Personal Agent is a private Cloudflare Worker (`cloudflare-agent`) that stores your profile, 3-tier memory (approved permanent memory, 30-turn shared working memory, evolving persona), Google Drive document metadata, opportunities, applications, communications, service packages, negotiation policy, companion heartbeats, jobs, and run history. It reviews configured public RSS/Atom feeds and Open Job APIs, ingests listings from your laptop companion (`Agent 2`) or manual dashboard input, polls Gmail for tracked replies and job alerts, ranks opportunities with a hard `-15%` compensation floor pre-filter, drafts application materials, proposals, and case studies (exportable to DOCX and PDF), analyzes images via Vision OCR, and pushes 1-tap approval cards to your owner-only Telegram bot. It **never** automatically submits applications, emails clients/employers without explicit approval, accepts offers, or scrapes gated portals from Cloudflare.

<!-- pdf-diagram: architecture -->

```mermaid
flowchart TB
    Owner["Owner: phone or computer"] -->|"HTTPS dashboard or API"| Worker["Cloudflare Worker: cloudflare-agent<br/>auth, validation, rate limits"]
    Telegram["Owner Telegram cockpit"] -->|"Webhook + secret header"| Worker
    Cron["Cloudflare Cron<br/>0 2, 0 8, 0 14 UTC"] --> Worker
    Worker --> State[("SQLite Durable Object<br/>PersonalAgentState")]
    Worker --> Drive[("Google Drive API v3<br/>Personal Agent 01-05 folders")]
    Worker --> AI["Workers AI binding<br/>8B + 70B"]
    Worker --> Fallback["Optional OpenAI-compatible<br/>Gemini Fallback A / B / Vision / Paid"]
    Worker --> Gmail["Gmail two-way loop / Resend email"]
    Cron --> Feeds["RSS feeds + Open Job APIs + Agent 2"]
```

| Component | Binding or location | Purpose and boundary |
|---|---|---|
| Dashboard and API | Worker `src/index.ts` (`cloudflare-agent`) | Serves `/dashboard`, `/health`, authenticated APIs, and the Telegram webhook. Enforces fail-closed auth, same-origin checks, request-size caps, rate limits, and CSP. |
| Durable Object | Binding `AGENT_STATE`; class `PersonalAgentState`; SQLite migration `v1` | Holds structured state: profile, 3-tier memory, persona, Drive metadata + folder cache, opportunities, applications, communications, services, policy, companion heartbeats, health/usage, runs, jobs, retention, and dedup windows. |
| Private document storage | Google Drive API v3 (`drive.file` scope) | Stores uploaded PDF, DOCX, TXT/CSV/MD/JSON, images, audio, and video (max 10 MB) inside `Personal Agent/` (`01`–`05` subfolders). Metadata and Drive file IDs live in the Durable Object. Zero R2 billing required. |
| Workers AI | Binding `AI` | Primary model path (`@cf/meta/llama-3.1-8b-instruct-fast`, `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, Vision `11B`, and Whisper audio up to 1.5 MB inline). No API key needed. Local dev config omits this binding by design. |
| Optional AI fallbacks & Multimodal | Worker variables and secrets | OpenAI-compatible HTTP endpoint slots `FREE_FALLBACK_A_*`, `FREE_FALLBACK_B_*`, `VISION_PROVIDER_*` (automatically reuses Gemini `generativelanguage.googleapis.com` native `inline_data` for images, audio, video, and scanned PDFs up to 4 MB), and optional `PAID_PROVIDER_*`. |
| Scheduled work | Wrangler cron triggers `0 2`, `0 8`, and `0 14` UTC | Runs only when `AGENT_ENABLED="true"`. Triggers at 08:00, 14:00, and 20:00 `Asia/Dhaka`. Evaluates follow-ups, companion 24h Dead-Man's Switch, RSS/Open Job APIs, Gmail watcher, and top-fit briefs. |
| Telegram | Webhook route `/api/telegram/webhook` | Owner-only two-way chat, **multimedia uploads** (photos, PDFs, DOCX, text, voice/audio notes, video), `/inbox sync`, `/remember`, `/drafts`, and 1-tap inline approval cards. Requires `X-Telegram-Bot-Api-Secret-Token` plus numeric `TELEGRAM_CHAT_ID`. |
| Gmail & Resend email | Gmail API v3 (`GMAIL_ENABLED`) or Resend (`EMAIL_ENABLED`) | Gmail supports MIME sends with Drive attachments, `In-Reply-To`/`References` thread tracking, and inbox polling (`POST /api/gmail/sync`). Resend provides optional outbound email fallback. |

**Deferred to next version (do NOT configure in v1):** Live WhatsApp client messaging (`Priority Bundle 5`) and Voice/Telephony integration are deferred to the next major version (`WORK_NEEDED.md` Next Version Backlog; design notes in `ARCHITECTURE.md`). Owner alerts in `notify()` go strictly to Telegram.

**Not included:** Worker-side scraping of gated portals (`LinkedIn`, `Bdjobs`, `Facebook`), multi-user access, automatic application submission, automatic employer/client outreach, and automatic offer acceptance or signatures.

## 2. Deployment roadmap

Follow the stages in order. Keep `AGENT_ENABLED`, `PAID_FAILOVER_ENABLED`, and optional flags `"false"` until the baseline and relevant live checks succeed.

<!-- pdf-diagram: roadmap -->

```mermaid
flowchart TD
    S0["Stage 0 - Prepare<br/>Node.js 22.19+, npm, project folder"] --> S1["Stage 1 - Install<br/>npm ci; copy .dev.vars.example to .dev.vars"]
    S1 --> S2["Stage 2 - Configure locally<br/>unique ADMIN_TOKEN; keep paid flags false"]
    S2 --> S3["Stage 3 - Verify and run locally<br/>npm test + typecheck + dry-run; npm run dev"]
    S3 --> G1{"Local checks pass?"}
    G1 -->|No| FIX["Fix locally; never paste secrets in chat"] --> S3
    G1 -->|Yes| P1["Stage 4 - Prepare Cloudflare<br/>npx wrangler login; npx wrangler whoami"]
    P1 --> P2["Stage 5 - Review production config<br/>wrangler.jsonc: cloudflare-agent, DO v1, crons, safe vars"]
    P2 --> P3["Stage 6 - Deploy safe baseline<br/>npm run deploy"]
    P3 --> P4["Stage 7 - Set required secret<br/>npx wrangler secret put ADMIN_TOKEN"]
    P4 --> P5["Stage 8 - Verify baseline live<br/>/health; /dashboard; sign-in; profile & backup drill"]
    P5 --> G2{"Baseline smoke tests pass?"}
    G2 -->|No| STOP["Stop; diagnose or roll back<br/>keep AGENT_ENABLED=false"] --> P5
    G2 -->|Yes| O1["Stage 9 - Optional paths one at a time<br/>Google Drive, Telegram, Gmail, Open Job APIs, Gemini"]
    O1 --> O2["Stage 10 - Smoke-test enabled paths<br/>use only your own Drive, chat, and inbox"]
    O2 --> O3["Stage 11 - Enable scheduled work<br/>AGENT_ENABLED=true in wrangler.jsonc; npm run deploy"]
    O3 --> O4["Stage 12 - Operate and maintain<br/>approve via Telegram/Dashboard, run Agent 2, monitor"]
```

## 3. Before you start

### 3.1 Accounts and credentials needed

Required for baseline deployment:

- A Cloudflare account (Workers Free tier supported; SQLite Durable Objects and Workers AI available).
- Node.js 22.19+ and npm.
- A password manager for `ADMIN_TOKEN`, backup passphrases, and OAuth/API secrets.

Optional / Recommended accounts for full features:

| Path | What you extract | Where to get it |
|---|---|---|
| Google Drive documents (recommended) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | Google Cloud Console (OAuth 2.0 Web Client) + Google OAuth 2.0 Playground (`https://www.googleapis.com/auth/drive.file` scope) |
| Gmail two-way loop (optional) | Same Client ID/Secret + `GMAIL_REFRESH_TOKEN` (or shared `GOOGLE_REFRESH_TOKEN`) | Same OAuth client + Playground with `gmail.readonly` and `gmail.send` scopes |
| Telegram 1-tap owner cockpit | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET` | Telegram `@BotFather` + `getUpdates` API + random secret string |
| Free Gemini AI & Vision OCR | `FREE_FALLBACK_A_API_KEY`, `VISION_PROVIDER_API_KEY` | Google AI Studio (`aistudio.google.com`) API Key |
| Resend email fallback | `RESEND_API_KEY` + `EMAIL_FROM` | Resend dashboard (only if not sending via Gmail) |

### 3.2 Cloudflare limits & privacy reminders

- **Workers Free tier:** 100,000 requests/day, 10 ms CPU/invocation, 10,000 Workers AI neurons/day. Switching to Gemini Free API (`FREE_FALLBACK_A_ENABLED="true"`) protects against Workers AI neuron exhaustion while staying free.
- **No R2 bucket required:** All CVs, certificates, and contracts live in your personal Google Drive under `Personal Agent/` (`01`–`05`).
- **Backup exclusions:** Encrypted backups (`POST /api/backup/export`) protect profile, memory, **personaSummary**, opportunities, applications, communications, services, negotiation policy, and retention policy. They exclude Google Drive document bytes/metadata, jobs, runs, audit events, usage, provider health, and secrets.

## 4. Local installation and preflight

```bash
npm ci
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` locally (ignored by Git) and set a strong `ADMIN_TOKEN`. Then run the local checks:

```bash
npm test
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
npx wrangler deploy --dry-run
npm audit --omit=dev
```

## 5. Complete configuration reference

<!-- pdf-diagram: config-map -->

```mermaid
flowchart TB
    WORKER["Personal Agent Worker: cloudflare-agent<br/>auth, routes, validation, rate limits"]
    DV[".dev.vars - local only, never commit<br/>ADMIN_TOKEN + optional local test credentials"]
    VARS["wrangler.jsonc vars - committed, non-secret<br/>REQUIRE_AUTH=true, AGENT_ENABLED=false<br/>GMAIL_ENABLED, OPEN_JOB_APIS_ENABLED, VISION_PROVIDER_ENABLED<br/>COMPANION_MAX_SILENCE_HOURS, salary floors, timezone"]
    SEC["Cloudflare Worker secrets - never commit<br/>npx wrangler secret put NAME<br/>ADMIN_TOKEN, Google OAuth, Telegram, Gemini/Resend keys"]
    DV -.->|"local npm run dev only"| WORKER
    VARS --> WORKER
    SEC --> WORKER
    WORKER --> STATE[("Durable Object<br/>state, backups, jobs")]
    WORKER --> DRIVE[("Google Drive v3<br/>Personal Agent folders")]
    WORKER --> AI["Workers AI + Gemini/Fallbacks"]
    WORKER --> CHANNELS["Telegram Cockpit + Gmail/Resend"]
```

### 5.1 Non-secret Worker variables (`wrangler.jsonc` -> `vars`)

| Variable | Checked-in default | Purpose and safe rule |
|---|---|---|
| `REQUIRE_AUTH` | `"true"` | Fail-closed dashboard and API auth. Always `"true"` in production. |
| `AGENT_ENABLED` | `"false"` | Master switch for scheduled cron runs. Set `"true"` only after live smoke tests pass. |
| `OPEN_JOB_APIS_ENABLED` | `"false"` | Enables free RemoteOK, Remotive, and Arbeitnow JSON feeds during discovery. |
| `PUBLIC_JOB_FEEDS` | `""` | Comma-separated approved HTTPS RSS/Atom feed URLs (max 5). |
| `GMAIL_ENABLED` | `"false"` | Enables two-way Gmail API read/sync/send. Requires Google OAuth credentials with Gmail scopes. |
| `GMAIL_ALERT_QUERY` | `""` | Optional custom Gmail search override for job alerts (otherwise uses curated job-portal domain allowlist). |
| `EMAIL_ENABLED` | `"false"` | Enables Resend outbound email fallback (`RESEND_API_KEY` + `EMAIL_FROM`). |
| `EMAIL_FROM` | `""` | Verified sender email address (Resend domain or optional Gmail From header). |
| `GOOGLE_DRIVE_FOLDER_ID` | `""` | Optional explicit Drive parent folder ID (leave blank to auto-create `Personal Agent/`). |
| `COMPANION_MAX_SILENCE_HOURS` | `"24"` | Dead-Man's Switch alert threshold if Agent 2 laptop companion stops reporting. |
| `REASONING_PREFER_EXTERNAL` | `"false"` | When `"true"`, prefers configured external AI slot A/B (e.g. Gemini) over Workers AI 70B for heavy reasoning. |
| `FREE_FALLBACK_A_ENABLED` | `"true"` | Enables OpenAI-compatible slot A (pre-set to `https://generativelanguage.googleapis.com/v1beta/openai` + `gemini-2.5-flash`; activates once `FREE_FALLBACK_A_API_KEY` secret is added). |
| `FREE_FALLBACK_B_ENABLED` | `"false"` | Enables secondary OpenAI-compatible fallback slot B. |
| `VISION_PROVIDER_ENABLED` | `"true"` | Pre-set to Gemini (`gemini-2.5-flash`); optional separate `VISION_PROVIDER_API_KEY` secret (otherwise `FREE_FALLBACK_A_API_KEY` handles all images, audio, video, and scanned PDFs automatically). |
| `PAID_FAILOVER_ENABLED` | `"false"` | Keep `"false"` unless intentionally budgeting paid API calls. |
| `DEFAULT_TIMEZONE` | `"Asia/Dhaka"` | Local date interpretation. |
| `MIN_MONTHLY_SALARY_BDT` / `MAX_MONTHLY_SALARY_BDT` / `MIN_PROJECT_VALUE_BDT` | `"50000"` / `"150000"` / `"50000"` | Reference BDT floor/target defaults (runtime values live in Profile & Policy state). |

### 5.2 Cloudflare Worker secrets (`npx wrangler secret put NAME`)

| Secret | Required? | Purpose |
|---|---|---|
| `ADMIN_TOKEN` | **Yes (Required)** | Long random secret (>=32 chars) protecting `/dashboard` login and API Bearer access (`/health` returns 503 without it). |
| `GOOGLE_CLIENT_ID` | Recommended | Google OAuth 2.0 Client ID for Google Drive (and Gmail). |
| `GOOGLE_CLIENT_SECRET` | Recommended | Google OAuth 2.0 Client Secret. |
| `GOOGLE_REFRESH_TOKEN` | Recommended | Long-lived Google OAuth Refresh Token (`drive.file`, optionally + `gmail.readonly`, `gmail.send`). |
| `GMAIL_REFRESH_TOKEN` | Optional | Separate Gmail refresh token if you didn't include Gmail scopes in `GOOGLE_REFRESH_TOKEN`. |
| `TELEGRAM_BOT_TOKEN` | Recommended | Token from `@BotFather`. |
| `TELEGRAM_CHAT_ID` | Recommended | Your private numeric Telegram user/chat ID (blocks all other chats). |
| `TELEGRAM_WEBHOOK_SECRET` | Recommended | Random 1–256 char string (`A-Za-z0-9_-`) verifying webhook authenticity. |
| `FREE_FALLBACK_A_API_KEY` | Optional | API key for free Fallback A (e.g. Google AI Studio Gemini key). |
| `VISION_PROVIDER_API_KEY` | Optional | API key for external Vision OCR (can match Gemini key). |
| `FREE_FALLBACK_B_API_KEY` | Optional | API key for Fallback B. |
| `RESEND_API_KEY` | Optional | Sending-only API key from Resend (only if using Resend instead of Gmail). |
| `PAID_PROVIDER_API_KEY` | Optional (Skip) | Only if `PAID_FAILOVER_ENABLED="true"`. |

## 6. Cloudflare deployment, step by step

1. Log in and verify account:
   ```bash
   npx wrangler login
   npx wrangler whoami
   ```
2. Review `wrangler.jsonc` (`name: "cloudflare-agent"`, `main: "src/index.ts"`, `durable_objects` `AGENT_STATE`, `migrations` `v1`, `ai` binding `AI`, `triggers.crons`).
3. Deploy baseline:
   ```bash
   npm run deploy
   ```
4. Set required secret:
   ```bash
   npx wrangler secret put ADMIN_TOKEN
   ```
5. Verify `https://cloudflare-agent.<your-subdomain>.workers.dev/health` returns HTTP `200` with `ok: true`, and sign in at `/dashboard`.
6. Set optional secrets via `npx wrangler secret put ...` (Google Drive/Gmail, Telegram, Gemini/Vision), update matching `*_ENABLED` flags in `wrangler.jsonc`, and redeploy (`npm run deploy`).
7. Register Telegram webhook once:
   ```bash
   curl -sS -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
     -d "url=https://cloudflare-agent.<your-subdomain>.workers.dev/api/telegram/webhook" \
     -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
   ```

## 7. Post-deployment smoke-test checklist

| ID | Test | Pass condition |
|---|---|---|
| S1 | `/health` & `/dashboard` auth | `/health` returns `200` + `ok: true`; `/dashboard` signs in, signs out, rejects bad tokens, returns `401` when logged out. |
| S2 | Profile & inline Persona | Save profile, edit & save inline Persona Summary (`PUT /api/persona`), add pending memory & approve it. |
| S3 | Google Drive document roundtrip | Upload a small test PDF/TXT -> verify folder `Personal Agent/01 - Resumes & CVs` created -> **Organize in Google Drive** -> download -> extract text -> delete test doc. |
| S4 | Opportunity & PDF/DOCX export | Add synthetic opportunity -> track application -> draft materials -> export **DOCX** and **PDF** (`POST /api/documents/export-pdf`). |
| S5 | Encrypted backup/restore rehearsal | In System tab, enter a 12+ char passphrase -> **Download Encrypted Backup** -> delete a synthetic memory -> **Restore Encrypted Backup** -> verify restoration. |
| S6 | Telegram 1-tap cockpit & media | Send `/help`, `/remember <test>`, `/drafts`, `/inbox sync`, and a job screenshot or PDF in private Telegram bot chat; verify Drive archive, AI extraction reply, and chat-ID isolation. |
| S7 | Gmail loop (if enabled) | Click **Check Gmail inbox** and **Sync replies & alerts** in Communications tab; confirm drafts never auto-send without approval. |
| S8 | Cron & Agent 2 | Set `OPEN_JOB_APIS_ENABLED="true"` & `AGENT_ENABLED="true"`, redeploy, test `node scripts/feed-opportunity.mjs --heartbeat-only` locally, and inspect `/api/runs` + `/api/diagnostics`. |

## 8. Backup, retention, restore, and rollback

<!-- pdf-diagram: backup-lifecycle -->

```mermaid
flowchart LR
    STATE[("Durable Object state<br/>profile, memory, persona,<br/>opportunities, apps, comms,<br/>services, policy, retention")]
    DRIVE[("Google Drive files<br/>stored separately in Drive")]
    STATE --> EXPORT["POST /api/backup/export<br/>passphrase 12-256 chars"]
    EXPORT --> ENC["AES-256-GCM envelope<br/>PBKDF2-SHA256, 100k iterations"]
    ENC --> STORE["Owner-controlled encrypted storage<br/>passphrase kept separate"]
    STORE --> REHEARSE["Restore rehearsal"]
    REHEARSE --> RESTORE["POST /api/backup/restore<br/>decrypt + validate + transaction"]
```

- Encrypted backup covers: `profile`, `memory`, `personaSummary`, `opportunities`, `applications`, `communications`, `services`, `policy`, and `retentionPolicy`.
- Retention pruning (`POST /api/maintenance/prune`) removes old runs/audit events/sent communications while preserving profile, memory, persona, drafts, opportunities, applications, services, and policy.
- Rollback Worker code via Cloudflare Dashboard -> Workers & Pages -> `cloudflare-agent` -> Deployments/Versions. Never delete `v1` Durable Object migration tags.

## Appendix A. Command quick reference

```bash
# Local validation
npm test
npx tsc --noEmit --noUnusedLocals --noUnusedParameters
npx wrangler deploy --dry-run

# Production deploy & secrets
npx wrangler login
npm run deploy
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put FREE_FALLBACK_A_API_KEY
npx wrangler secret put VISION_PROVIDER_API_KEY

# Rebuild this manual PDF after editing DEPLOYMENT.md
npm run manual:pdf
```

## Appendix B. Complete API map (`cloudflare-agent`)

| Area | Routes |
|---|---|
| Health & session | `GET /health`; `GET /dashboard`; `POST /api/session`; `DELETE /api/session` |
| Telegram | `POST /api/telegram/webhook` (secret-header verified) |
| Profile, Persona & Memory | `GET/PUT /api/profile`; `POST /api/profile/analyze`; `GET/POST/PATCH /api/memory`; `GET/DELETE /api/memory/short-term`; `GET/PUT /api/persona`; `POST /api/persona/consolidate` |
| Documents & Exports | `GET/POST /api/documents`; `POST /api/documents/organize`; `GET /api/documents/{id}/download`; `POST /api/documents/{id}/extract`; `DELETE /api/documents/{id}`; `POST /api/documents/export-docx`; `POST /api/documents/export-pdf`; `POST /api/vision/analyze` |
| Opportunities & Companion | `GET/POST/PATCH /api/opportunities`; `POST /api/opportunities/batch`; `GET/POST /api/companion/heartbeat` |
| Applications & Drafts | `GET/POST/PATCH /api/applications`; `POST /api/applications/draft`; `POST /api/proposals/draft`; `POST /api/portfolio/draft` |
| Comms, Gmail & Policy | `GET/POST /api/communications`; `POST /api/communications/{id}/send`; `GET /api/gmail/messages`; `POST /api/gmail/sync`; `POST /api/negotiation/evaluate`; `GET/POST /api/services`; `GET/PUT /api/policy` |
| Agent, Jobs & Maintenance | `POST /api/agent/run`; `GET/POST /api/jobs`; `POST /api/jobs/{id}/run`; `DELETE /api/jobs/{id}`; `GET/PUT /api/retention`; `POST /api/maintenance/prune` |
| Encrypted Backup & Diagnostics | `POST /api/backup/export`; `POST /api/backup/restore`; `GET /api/usage`; `GET /api/runs`; `GET /api/audit`; `GET /api/diagnostics`; `GET /api/data/export`; `DELETE /api/data` |
