# Sakib Personal Career and Outsourcing Agent

Start with the [User Manual](USER_MANUAL.md) for operation. For deployment, follow the printable [Complete Deployment Guide](Personal-Agent-Deployment-Manual.pdf) or its Markdown source [DEPLOYMENT.md](DEPLOYMENT.md); rebuild the PDF after editing the source with `npm run manual:pdf`. See [Architecture](ARCHITECTURE.md) before changing modules, storage, security, or provider routing, and [Connector Policy](CONNECTOR_POLICY.md) for intake governance.

Standalone Cloudflare Worker application (`cloudflare-agent`) for personal job-search, client-acquisition, AI-solution, and outsourcing-business support.

This is a separate project from FUGLU COLLECTION. It has its own Worker, configuration, secrets, storage, deployment, and Git repository. FUGLU is referenced only as an external portfolio case study and is not imported or modified by this project.

## What is included

- Cloudflare Worker API (`cloudflare-agent`)
- SQLite-backed Durable Object store (`PersonalAgentState`) for profile, 3-tier memory, persona, pipeline, jobs, and diagnostics
- Google Drive API v3 document storage (`drive.file` scope) accepting PDF, DOCX, TXT/CSV/MD/JSON, images, audio, and video (up to 10 MB) with automatic `Personal Agent/` category folders (`01`–`05`) and Durable Object folder-ID caching (zero R2 / zero Cloudflare storage billing required)
- Cloudflare Workers AI primary provider (`8B` fast + `70B` reasoning) with `REASONING_PREFER_EXTERNAL` option
- Two configurable OpenAI-compatible free fallback slots (`FREE_FALLBACK_A_*`, `FREE_FALLBACK_B_*`, e.g., Google AI Studio Gemini) plus optional paid failover (`PAID_FAILOVER_ENABLED=false`)
- Multimodal Vision, Audio & Scanned-PDF analysis (`POST /api/vision/analyze` and Telegram uploads): automatically reuses enabled `VISION_PROVIDER_*` and `FREE_FALLBACK_A/B_*` (Gemini native `inline_data` up to 4 MB), with Workers AI Vision (`@cf/meta/llama-3.2-11b-vision-instruct`) and Whisper (`@cf/openai/whisper`) fallback up to 1.5 MB
- Configurable public RSS/Atom feeds (`PUBLIC_JOB_FEEDS`) plus free Open Job APIs (`OPEN_JOB_APIS_ENABLED`: RemoteOK, Remotive, Arbeitnow) and deterministic `-15%` floor pre-filtering
- Agent 2 laptop companion ingestion & 24-hour Dead-Man's Switch (`POST /api/opportunities/batch`, `GET/POST /api/companion/heartbeat`, `scripts/feed-opportunity.mjs`)
- Three scheduled runs per day (`0 2`, `0 8`, `0 14` UTC)
- Owner-only two-way Telegram bot (`/api/telegram/webhook`) supporting **multimedia uploads** (photos, PDFs, DOCX, TXT/CSV/MD/JSON, voice/audio notes, videos), 1-tap inline approval cards, `/drafts`, `/approve`, `/reject`, `/inbox sync`, `/remember`, and shared 30-turn working memory
- Two-way Gmail integration (`GMAIL_ENABLED`: MIME email send with Drive attachments, `In-Reply-To`/`References` thread correlation, unread job-alert/reply watcher, `GET /api/gmail/messages`, `POST /api/gmail/sync`) plus optional Resend outbound fallback (`EMAIL_ENABLED`)
- Structured proposal/SOW drafting, portfolio case-study drafting, and bounded DOCX + pure-TypeScript PDF 1.4 exports
- Phone-friendly authenticated 7-tab dashboard (`/dashboard`) with inline Persona editor, encrypted AES-256-GCM backup/restore UI, and `/health` readiness check
- *Deferred to next version:* WhatsApp client channel & Voice/Telephony integration (architectural specs preserved in `ARCHITECTURE.md`)

Scheduled automation is disabled by default (`AGENT_ENABLED="false"`). It does not scrape or automate gated portals without an approved API or explicitly permitted user companion workflow. Local checks do not constitute live production certification.

## Requirements

- Node.js 22.19+
- A Cloudflare account (free Workers tier supported)
- Google Cloud OAuth credentials for Drive (and optionally Gmail) + Telegram bot credentials
- Wrangler CLI

## Install and run locally

```bash
npm install
cp .dev.vars.example .dev.vars
npm test
npm run typecheck
npx wrangler deploy --dry-run
npm run dev
```

`npm run dev` uses `wrangler.local.jsonc` and does not bind remote Workers AI, so the dashboard and local Durable Object simulator can start without a Cloudflare login. AI drafts use a configured fallback provider or the deterministic unavailable response. `wrangler.jsonc` remains the production configuration and includes Workers AI; `npm run deploy` uses that production file.

Communication defaults: Telegram is strictly the owner-only two-way command and alert cockpit (secret-protected webhook + numeric `TELEGRAM_CHAT_ID` allowlist); the dashboard is the web control panel. Outbound client/employer emails use Gmail API (or Resend fallback) and are **never** sent until the owner explicitly approves the saved draft in Telegram or the dashboard.

The local preview/API starts on `http://localhost:8787` (or fallback preview on port `3000` if `workerd` cannot run in the local container).

The phone-friendly dashboard is available at `/dashboard` on the Worker URL. Sign in with `ADMIN_TOKEN`; the dashboard receives an eight-hour signed, `HttpOnly`, `Secure`, `SameSite=Strict` session cookie and never persists the admin token in browser storage. API bearer authentication remains available for scripts (`scripts/feed-opportunity.mjs`) over HTTPS.

## API examples

Health check:

```bash
curl https://cloudflare-agent.<your-subdomain>.workers.dev/health
```

Read profile:

```bash
curl https://cloudflare-agent.<your-subdomain>.workers.dev/api/profile \
  -H 'Authorization: Bearer <ADMIN_TOKEN>'
```

Add a memory:

```bash
curl -X POST https://cloudflare-agent.<your-subdomain>.workers.dev/api/memory \
  -H 'Authorization: Bearer <ADMIN_TOKEN>' \
  -H 'Content-Type: application/json' \
  -d '{"category":"career_preferences","content":"Prioritize Dhaka and remote international opportunities."}'
```

Upload a private resume or certificate to Google Drive:

```bash
curl -X POST https://cloudflare-agent.<your-subdomain>.workers.dev/api/documents \
  -H 'Authorization: Bearer <ADMIN_TOKEN>' \
  -F 'category=resume' \
  -F 'file=@Resume.pdf'
```

Sync Gmail replies and job alerts:

```bash
curl -X POST https://cloudflare-agent.<your-subdomain>.workers.dev/api/gmail/sync \
  -H 'Authorization: Bearer <ADMIN_TOKEN>'
```

Run the assistant:

```bash
curl -X POST https://cloudflare-agent.<your-subdomain>.workers.dev/api/agent/run \
  -H 'Authorization: Bearer <ADMIN_TOKEN>' \
  -H 'Content-Type: application/json' \
  -d '{"mode":"career","instruction":"Find and rank suitable opportunities."}'
```

## Deploy

Authenticate once:

```bash
npx wrangler login
```

Set secrets without committing them:

```bash
# Required baseline
npx wrangler secret put ADMIN_TOKEN

# Google Drive document storage (required for file uploads/attachments)
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
# Optional separate Gmail refresh token if Drive and Gmail tokens differ:
# npx wrangler secret put GMAIL_REFRESH_TOKEN

# Telegram owner cockpit (strongly recommended)
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET

# Optional Free External AI / Vision (e.g. Google AI Studio Gemini)
npx wrangler secret put FREE_FALLBACK_A_API_KEY
npx wrangler secret put VISION_PROVIDER_API_KEY

# Optional Resend email fallback (only if not using Gmail send)
# npx wrangler secret put RESEND_API_KEY
```

Deploy:

```bash
npm run ci:check
npm run deploy
```

GitHub Actions (`.github/workflows/ci.yml`) runs tests, typecheck, production dependency audit, and Wrangler dry-run for pushes and pull requests to `main`. It does not deploy or require Cloudflare credentials. For rollback, use the Cloudflare Workers dashboard's Versions and Deployments view to restore the last known-good version, then check `/health` and sign-in. Do not roll back across an incompatible Durable Object storage migration without reviewing the migration first.

## Provider configuration

Cloudflare Workers AI is the primary provider through the `AI` binding (`8B` fast for general drafting, `70B` for heavy reasoning). The router reserves a conservative estimated-neuron amount in the Durable Object before each call, switches away before `CLOUDFLARE_SWITCH_THRESHOLD`, and also switches on quota, capacity, timeout, or provider errors.

Fallback slots and Vision are configured with Worker variables in `wrangler.jsonc`:

```text
FREE_FALLBACK_A_ENABLED=true
FREE_FALLBACK_A_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
FREE_FALLBACK_A_MODEL=gemini-2.5-flash

VISION_PROVIDER_ENABLED=true
VISION_PROVIDER_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
VISION_PROVIDER_MODEL=gemini-2.5-flash

PAID_FAILOVER_ENABLED=false
```

The two fallback slots are generic OpenAI-compatible endpoints (Gemini, OpenRouter, etc.). Never commit API keys in `wrangler.jsonc`—set `FREE_FALLBACK_A_API_KEY`, `FREE_FALLBACK_B_API_KEY`, `VISION_PROVIDER_API_KEY`, and `PAID_PROVIDER_API_KEY` via `wrangler secret put`.

## Scheduled work

The Worker has three UTC cron triggers (`0 2`, `0 8`, `0 14` UTC -> 08:00, 14:00, 20:00 `Asia/Dhaka`), with `AGENT_ENABLED="false"` by default. After live smoke tests, set `AGENT_ENABLED="true"` in `wrangler.jsonc` and redeploy. When enabled, scheduled runs:

1. Check due application follow-ups and companion 24-hour Dead-Man's Switch health.
2. Fetch approved RSS feeds (`PUBLIC_JOB_FEEDS`) and Open Job APIs (`OPEN_JOB_APIS_ENABLED="true"`), pre-filtering out leads `>15%` below BDT minimums or scam/expired listings.
3. Poll Gmail unread job alerts and replies on tracked outbound threads (`GMAIL_ENABLED="true"`).
4. Rank pending high-fit opportunities, draft tailored application/proposal materials for top matches (`score >= 65`), and push 1-tap owner approval cards to Telegram.

## Current safety defaults

- `REQUIRE_AUTH="true"` fail-closed on dashboard and all `/api/*` routes.
- `AGENT_ENABLED="false"` and `PAID_FAILOVER_ENABLED="false"` by default.
- No autonomous client/employer message sending or offer acceptance; every outbound communication requires explicit owner approval.
- Provider API keys, OAuth client secrets, and tokens are server-side secrets only.
- Dashboard DOM rendering uses `.textContent` / `.value` strictly (zero `innerHTML`).
- Public feed and external provider URLs reject private/loopback/link-local hosts and non-HTTPS URLs.
- Encrypted state backups (AES-256-GCM + PBKDF2-SHA256 at 100,000 iterations) cover profile, memory, personaSummary, opportunities, applications, communications, services, negotiation policy, and retention policy; Google Drive document bytes remain separate in your Google Drive.

## Remaining owner setup steps

Before relying on the system in production, configure your runtime secrets (`ADMIN_TOKEN`, Google Drive/Gmail OAuth, Telegram bot, optional Gemini API key), register the Telegram webhook, verify `/health`, sign in to `/dashboard`, rehearse document upload/extract/delete and encrypted backup/restore on test data, and then enable `OPEN_JOB_APIS_ENABLED`, `GMAIL_ENABLED`, and `AGENT_ENABLED` one step at a time. See `DEPLOYMENT.md` and `USER_MANUAL.md` for complete step-by-step instructions.
