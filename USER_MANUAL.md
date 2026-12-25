# Personal Agent - User Manual

This guide is for the owner of the standalone Personal Agent (`cloudflare-agent`). It does not configure, deploy, or modify FUGLU COLLECTION. The dashboard is designed for a phone browser; initial setup and deployment are easiest from a computer.

For first deployment, follow the printable [Complete Deployment Guide PDF](Personal-Agent-Deployment-Manual.pdf), generated from [DEPLOYMENT.md](DEPLOYMENT.md). The Markdown guide is the source of truth and includes the longer configuration reference, backup/restore runbook, troubleshooting, and API details. Use this manual for normal operation and system boundaries.

## 1. What the agent does (and does not do)

It stores your profile, 3-tier memory (permanent approved memory, 30-turn shared working memory, evolving persona), Google Drive documents (PDF, DOCX, TXT/CSV/MD/JSON, images, audio, video up to 10 MB), opportunities, applications, drafts, companion heartbeats, and run history. It can accept **direct file, photo, PDF, voice/audio note, and video uploads in Telegram**, review configured public RSS/Atom feeds and Open Job APIs (`RemoteOK`, `Remotive`, `Arbeitnow`), ingest listings from your local laptop companion script (`Agent 2`), watch Gmail for tracked replies and job alerts, score opportunities (discarding leads `>15%` below your BDT minimums), generate application/proposal/case-study drafts (exportable to DOCX and PDF), analyze images/audio/video/scanned PDFs (`<= 4 MB` via Gemini or `<= 1.5 MB` via Workers AI Vision/Whisper), and deliver 1-tap owner approval cards on Telegram. It does not automatically submit applications, email employers/clients without explicit approval, accept offers, sign terms, scrape gated portals inside Cloudflare Workers, or bypass MFA/CAPTCHA. Treat all generated facts and drafts as suggestions to verify.

## 2. System at a glance

```mermaid
flowchart LR
  U[You: phone or computer] -->|HTTPS, sign-in| D[Private dashboard]
  D --> W[Cloudflare Worker API: cloudflare-agent]
  W --> S[(Durable Object: profile, 3-tier memory, pipeline)]
  W --> GD[(Google Drive API v3: CVs, certs, contracts)]
  W --> CF[Workers AI: 8B + 70B]
  CF -->|quota/error| A[Fallback A / Vision: e.g. Gemini]
  A -->|quota/error| B[Fallback B]
  B -->|only if enabled and within budget| P[Paid provider]
  W --> GM[Gmail two-way loop / Resend email]
  W --> T[Telegram bot 1-tap cockpit]
  T -->|Secret + chat allowlist| W
  C[Scheduled triggers] --> W
  F[RSS Feeds + Open Job APIs + Agent 2] --> C
```

Fallbacks are optional and must be separately configured. Before sending profile/CV information to any provider, verify its data handling and terms.

### Complete setup roadmap (visual)

Read top to bottom. **Blue** = local/developer work, **amber** = decision gate, **green** = Cloudflare production, **purple** = optional configuration, **red** = stop/fix path.

```mermaid
flowchart TD
    S0["Stage 0 - Prepare<br/>Node.js 22.19+ and npm installed"] --> S1["Stage 1 - Install<br/>npm ci<br/>copy .dev.vars.example to .dev.vars"]
    S1 --> S2["Stage 2 - Configure locally<br/>set unique ADMIN_TOKEN in .dev.vars<br/>keep provider and paid flags false"]
    S2 --> S3["Stage 3 - Verify locally<br/>npm test + npm run typecheck + dry-run<br/>npm run dev"]
    S3 --> S4{"Local verification and first-run<br/>smoke tests pass?"}
    S4 -->|No| FIX["Fix locally; do not deploy<br/>never paste secrets in chat"]
    FIX --> S3
    S4 -->|Yes| P1["Stage 4 - Prepare Cloudflare<br/>npx wrangler login, then whoami"]
    P1 --> P2["Stage 5 - Deploy safe baseline<br/>review wrangler.jsonc vars<br/>npm run deploy"]
    P2 --> P3["Stage 6 - Add required secret and verify<br/>npx wrangler secret put ADMIN_TOKEN<br/>open /health, then /dashboard and sign in"]
    P3 --> P4{"Health, sign-in, and storage<br/>smoke tests pass?"}
    P4 -->|No| STOP["Stop and diagnose or roll back<br/>keep AGENT_ENABLED=false"]
    STOP --> P3
    P4 -->|Yes| O1["Stage 7 - Configure integrations one at a time<br/>Google Drive / Telegram / Gmail / Open Job APIs / Gemini"]
    O1 --> O2["Stage 8 - Smoke-test only enabled paths<br/>use your own test chat, Drive, and email"]
    O2 --> P5{"Every enabled path passed?"}
    P5 -->|No| O1
    P5 -->|Yes| P6["Stage 9 - Enable scheduled work<br/>set AGENT_ENABLED=true in wrangler.jsonc<br/>npm run deploy"]
    P6 --> P7["Stage 10 - Operate and maintain<br/>review -> approve in Telegram/Dashboard<br/>backup before risky changes"]
    classDef local fill:#e3f2fd,stroke:#1565c0,color:#0d1b2a;
    classDef gate fill:#fff8e1,stroke:#f9a825,color:#3e2723;
    classDef prod fill:#e8f5e9,stroke:#2e7d32,color:#1b3a1f;
    classDef optional fill:#f3e8ff,stroke:#6a1b9a,color:#2d1238;
    classDef stop fill:#ffebee,stroke:#c62828,color:#4a1515;
    class S0,S1,S2,S3,FIX local;
    class S4,P4,P5 gate;
    class P1,P2,P3,P6,P7 prod;
    class O1,O2 optional;
    class STOP stop;
```

### Where each configuration setting goes

```mermaid
flowchart TB
    WORKER["Personal Agent Worker: cloudflare-agent<br/>authentication, routes and rate limits"]
    subgraph CHANNELS[Configuration channels]
        DV[".dev.vars - local only, never commit<br/>ADMIN_TOKEN for local sign-in<br/>optional local test credentials"]
        RC["wrangler.jsonc vars - committed, non-secret<br/>REQUIRE_AUTH=true, AGENT_ENABLED=false<br/>GMAIL_ENABLED, OPEN_JOB_APIS_ENABLED, VISION_PROVIDER_ENABLED<br/>COMPANION_MAX_SILENCE_HOURS, AI caps, salary floors, timezone"]
        SEC["Cloudflare Worker secrets - never commit<br/>set with: npx wrangler secret put NAME<br/>ADMIN_TOKEN required<br/>GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN<br/>TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_WEBHOOK_SECRET<br/>optional FREE_FALLBACK_A_API_KEY, VISION_PROVIDER_API_KEY, RESEND_API_KEY"]
    end
    DV -.->|"npm run dev only"| WORKER
    RC --> WORKER
    SEC --> WORKER
    WORKER --> STATE[("Durable Object<br/>profile, 3-tier memory, pipeline, backups")]
    WORKER --> GD[("Google Drive API v3<br/>Personal Agent 01-05 folders")]
    WORKER --> AI["Workers AI + Gemini/Fallbacks"]
    WORKER --> OUT["Owner Telegram cockpit + Approved Gmail"]
    classDef local fill:#e3f2fd,stroke:#1565c0,color:#0d1b2a;
    classDef repo fill:#e8f5e9,stroke:#2e7d32,color:#1b3a1f;
    classDef secret fill:#f3e8ff,stroke:#6a1b9a,color:#2d1238;
    classDef core fill:#fff8e1,stroke:#ef6c00,color:#3e2723;
    class DV local;
    class RC repo;
    class SEC secret;
    class WORKER,STATE,GD,AI,OUT core;
```

### Secret checklist (production)

- **Required baseline:** `ADMIN_TOKEN` (used to sign in to `/dashboard` and authorize `Agent 2`).
- **Google Drive documents (recommended):** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`.
- **Two-way Telegram cockpit (recommended):** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`.
- **Two-way Gmail loop (optional, uses Google OAuth):** shares `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and either `GMAIL_REFRESH_TOKEN` or `GOOGLE_REFRESH_TOKEN` (generated with `drive.file`, `gmail.readonly`, `gmail.send` scopes), plus `GMAIL_ENABLED="true"` in `wrangler.jsonc`.
- **Free Gemini AI / Vision fallback (optional):** `FREE_FALLBACK_A_API_KEY`, `VISION_PROVIDER_API_KEY` (plus non-secret `wrangler.jsonc` URL/model vars).
- **Resend email fallback (optional):** `RESEND_API_KEY` (plus `EMAIL_FROM` and `EMAIL_ENABLED="true"` in `wrangler.jsonc`).
- **Do NOT configure in v1 (deferred to next version):** `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_RECIPIENT_PHONE`, `PAID_PROVIDER_API_KEY` (keep `PAID_FAILOVER_ENABLED="false"`).

## 3. Local setup and first test

```bash
npm ci
cp .dev.vars.example .dev.vars
npm test
npm run typecheck
npx wrangler deploy --dry-run
npm run dev
```

Edit `.dev.vars` locally with a unique `ADMIN_TOKEN` before starting `npm run dev`. `wrangler.local.jsonc` intentionally omits remote Workers AI so local startup is free and offline-safe.

## 4. Production deployment & live smoke tests

1. Authenticate with Cloudflare: `npx wrangler login` and verify `npx wrangler whoami`.
2. Deploy baseline: `npm run deploy` (uses `wrangler.jsonc` named `cloudflare-agent`; creates SQLite Durable Object `PersonalAgentState`).
3. Set `ADMIN_TOKEN` via `npx wrangler secret put ADMIN_TOKEN`.
4. Open `https://cloudflare-agent.<your-subdomain>.workers.dev/health` -> verify `ok: true`.
5. Open `/dashboard`, sign in with `ADMIN_TOKEN`, click **Check system health**, and test saving your profile + inline Persona Summary.
6. Add Google Drive OAuth secrets (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`), upload a small PDF/TXT resume in the Documents tab, click **Organize in Google Drive**, extract text for review, download, and delete the test copy.
7. Set Telegram secrets (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`), register the webhook with `setWebhook`, and send `/help`, `/remember`, `/drafts` in your bot chat.
8. Enable optional `GMAIL_ENABLED="true"`, `OPEN_JOB_APIS_ENABLED="true"`, `FREE_FALLBACK_A_ENABLED="true"`, `VISION_PROVIDER_ENABLED="true"`, and finally `AGENT_ENABLED="true"` in `wrangler.jsonc`, then redeploy (`npm run deploy`).

## 5. Regular workflow

- **Profile, Persona & 3-tier Memory:** Maintain core skills/rates in **Profile**, edit tone/boundaries inline in **Persona Summary** (or synthesize via `Consolidate Persona`), and approve factual **Memories** before prompts use them.
- **Opportunities & `-15%` Floor Guardrail:** RSS feeds, Open Job APIs (`OPEN_JOB_APIS_ENABLED`), Gmail job alerts, and `Agent 2` (`scripts/feed-opportunity.mjs`) automatically discard items `>15%` below your BDT salary/project minimum or flagged as scam/unpaid/expired; items within `-15%..0%` stay flagged for counter-offer.
- **Drafts, Exports & 1-Tap Approvals:** Generate tailored cover letters, proposals/SOWs, and portfolio case studies. Export to **DOCX** or **PDF**. Email drafts wait in `"draft"` status until you tap **Approve & Send** in Telegram or click **Approve and send** in the dashboard.
- **Telegram Multimedia Uploads:** Send photos, PDFs (including scanned PDFs), DOCX, TXT/CSV/MD/JSON, voice/audio notes, or videos directly to your Telegram bot (with an optional caption like `/outsourcing Evaluate this brief` or `/remember ...`). Files up to **10 MB** archive automatically to Google Drive (`Personal Agent/01–05`); files **<= 4 MB** are read/OCR'd/transcribed via Gemini native multimodal (`FREE_FALLBACK_A_*` or `VISION_PROVIDER_*`) or Workers AI Vision/Whisper (`<= 1.5 MB`) and passed into the agent response without crashing the webhook.
- **Vision OCR (Dashboard):** Upload job-post screenshots or scanned certificate images in the Documents tab (**Analyze image**) to extract structured job details or text.

## 6. Troubleshooting quick table

| Symptom | Check | Safe next action |
|---|---|---|
| `/health` returns 503 | `ADMIN_TOKEN` secret missing or Durable Object issue | Run `npx wrangler secret put ADMIN_TOKEN` and re-check `/health` |
| Google Drive upload/list fails | Missing/expired OAuth credentials or revoked refresh token | Re-generate `GOOGLE_REFRESH_TOKEN` with `https://www.googleapis.com/auth/drive.file` scope (plus Gmail scopes if sharing token) and update via `wrangler secret put` |
| Gmail sync returns 503 | `GMAIL_ENABLED` is `"false"` or refresh token lacks Gmail scope | Set `GMAIL_ENABLED="true"` in `wrangler.jsonc`, ensure `gmail.readonly` + `gmail.send` scopes on token, redeploy |
| Telegram bot silent | Webhook URL/secret mismatch or wrong `TELEGRAM_CHAT_ID` | Re-run Telegram `getWebhookInfo` and `setWebhook` using `https://cloudflare-agent.<subdomain>.workers.dev/api/telegram/webhook` |
| 401 on API or 403 cross-origin | Expired 8h cookie or embedded/wrong origin | Open `/dashboard` directly over HTTPS and sign in again |
| Telegram media upload says AI unavailable | File > 4 MB inline limit, or `FREE_FALLBACK_A_*` / `VISION_PROVIDER_*` not set to Gemini | Set `FREE_FALLBACK_A_ENABLED="true"` + Gemini URL/model/key (`generativelanguage.googleapis.com`) for audio, video, scanned PDF, and 1.5–4 MB images |
| 429 rate limited | >10 expensive actions/15m or repeated login failures | Wait for `Retry-After` seconds before retrying |

## 7. Backup, rollback, and known limits

- **Encrypted Backup/Restore UI:** Available inside the **System & Privacy** tab (`POST /api/backup/export` & `POST /api/backup/restore`). Encrypts profile, memory, **personaSummary**, opportunities, applications, communications, services, negotiation policy, and retention policy with AES-256-GCM + PBKDF2-SHA256 (100,000 iterations).
- **Backup exclusions:** Google Drive document files and metadata, jobs, runs, audit events, provider usage/health, rate-limit/dedup windows, and Cloudflare secrets are excluded—keep original files safely in Google Drive (`Personal Agent/`).
- **Known limits (v1):** Inline AI media/OCR/transcription is capped at 4 MB (Gemini) / 1.5 MB (Workers AI inline memory limit), while Google Drive archiving supports up to 10 MB; gated portals (`LinkedIn`, `Bdjobs`, `Facebook`) require the local `Agent 2` companion script (`scripts/feed-opportunity.mjs`) rather than Worker-side scraping; WhatsApp client messaging and Voice/Telephony are deferred to the next version.
