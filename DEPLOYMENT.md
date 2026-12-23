# Personal Agent - Complete Deployment Guide

**Standalone Cloudflare Worker for owner-only career, client, and outsourcing assistance**

Version 1.1 | 23 December 2026 | Audience: owner/operator

> **Read this first:** This is the complete deployment guide for `sakib-personal-agent`. It covers prerequisites, local setup, every setting and secret, Cloudflare deployment, live smoke tests, optional channels and AI providers, backups, rollback, troubleshooting, and shutdown. It is a single-owner application, not a multi-tenant service. Live account bindings, providers, channels, cron delivery, and restore behavior must still be verified on your own Cloudflare account before you rely on them.

> **Local verification status:** The backup, retention, and bounded job-queue additions are included in this recheck. The final code and documentation were verified locally twice; this still does not test your account, bindings, provider credentials, live channels, or real backup restoration. The generated PDF is a convenience copy of this Markdown guide; if the two differ, follow this source file.

## 1. What you are deploying

The Personal Agent is a private Cloudflare Worker that stores your profile, approved memory, private documents, opportunities, applications, communications, service packages, negotiation policy, jobs, and run history. It can review configured public RSS/Atom feeds, accept listings you enter manually, rank opportunities, draft application materials, proposals, and case studies, and talk with you through an owner-only Telegram webhook. It does not automatically apply, submit forms, contact employers or clients, accept offers, sign, or make binding commitments.

<!-- pdf-diagram: architecture -->

```mermaid
flowchart TB
    Owner["Owner: phone or computer"] -->|"HTTPS dashboard or API"| Worker["Cloudflare Worker<br/>authentication, validation, rate limits"]
    Telegram["Owner Telegram chat"] -->|"Webhook + secret header"| Worker
    Cron["Cloudflare Cron<br/>0 2, 0 8, 0 14 UTC"] --> Worker
    Worker --> State[("SQLite Durable Object<br/>PersonalAgentState")]
    Worker --> R2[("Private R2 bucket<br/>PROFILE_ASSETS")]
    Worker --> AI["Workers AI binding<br/>primary model"]
    Worker --> Fallback["Optional OpenAI-compatible<br/>fallback A / B / paid"]
    Worker --> Notify["Optional Telegram / WhatsApp<br/>owner notifications"]
    Worker --> Email["Optional Resend<br/>reviewed email send"]
    Cron --> Feeds["Approved public RSS/Atom feeds"]
```

| Component | Binding or location | Purpose and boundary |
|---|---|---|
| Dashboard and API | Worker `src/index.ts` | Serves `/dashboard`, `/health`, authenticated APIs, and the Telegram webhook. Applies auth, same-origin checks, request-size caps, rate limits, and error boundaries. |
| Durable Object | Binding `AGENT_STATE`; class `PersonalAgentState`; SQLite migration `v1` | Holds structured state: profile, memory, metadata, opportunities, applications, communications, services, policy, health/usage, runs, jobs, retention, and dedup windows. Not an external database endpoint. |
| Private document storage | Binding `PROFILE_ASSETS`; bucket `sakib-personal-agent-assets` | Holds uploaded PDF, DOCX, and UTF-8 TXT bytes. Keep the bucket private. Metadata and object keys live in the Durable Object. |
| Workers AI | Binding `AI` | Primary model path, default `@cf/meta/llama-3.1-8b-instruct-fast`. No provider API key is needed for this binding. Local development config omits this binding by design. |
| Optional AI fallbacks | Worker variables and secrets | OpenAI-compatible HTTP endpoint slots A, B, and optional paid fallback. Each is gated by its own enable flag, configuration, request cap, health, and (for paid) estimated cost cap. |
| Scheduled work | Wrangler cron triggers `0 2`, `0 8`, and `0 14` UTC | Runs only when `AGENT_ENABLED=true`. Triggers at 08:00, 14:00, and 20:00 Bangladesh time (UTC+6). The 20:00 run is the outsourcing workflow; the other two are career workflows. |
| Telegram | Webhook route `/api/telegram/webhook` | Owner-only two-way chat and notification delivery. Requires webhook secret header plus allowlisted chat ID. |
| WhatsApp | Optional outbound Cloud API | Owner notification path only. No inbound WhatsApp handling. |
| Resend email | Optional outbound HTTPS API | Owner-approved, explicitly sent email drafts. Requires a verified sender domain and sending API key. |

**Implemented but disabled or optional:** Telegram chat/notifications, reviewed email sending, WhatsApp outbound notifications, configured public feeds, Workers AI fallbacks, retention pruning, encrypted backup/restore, and the bounded resumable job queue.

**Not included:** OCR for scanned images, automated Bdjobs/LinkedIn/Facebook connectors, scraping gated portals, inbound email reply ingestion, voice calls, multi-user access, automatic application submission, automatic employer/client outreach, and automatic offer acceptance or signatures. See `CONNECTOR_POLICY.md` and `ARCHITECTURE.md`.

**Third-party data processing:** Enabling Telegram, Resend, WhatsApp, or non-Cloudflare AI fallbacks sends relevant data to those providers. Review their current terms, data handling, retention, and pricing before enabling them. Keep profile data and CVs synthetic during initial tests.

## 2. Deployment roadmap

Follow the stages in order. Do not pass a gate until its check passes on your own machine or account. Keep `AGENT_ENABLED`, `PAID_FAILOVER_ENABLED`, and optional channel flags disabled until the baseline and the relevant live tests succeed.

<!-- pdf-diagram: roadmap -->

```mermaid
flowchart TD
    S0["Stage 0 - Prepare<br/>Node.js 22.19+, npm, Git, project folder"] --> S1["Stage 1 - Install<br/>npm ci; copy .dev.vars.example to .dev.vars"]
    S1 --> S2["Stage 2 - Configure locally<br/>unique ADMIN_TOKEN; keep provider/paid flags false"]
    S2 --> S3["Stage 3 - Verify and run locally<br/>npm run verify twice; npm run dev"]
    S3 --> G1{"Local checks and local<br/>smoke tests pass?"}
    G1 -->|No| FIX["Fix locally; do not deploy<br/>do not paste secrets into logs or chats"] --> S3
    G1 -->|Yes| P1["Stage 4 - Prepare Cloudflare<br/>wrangler login; whoami; create private R2 bucket"]
    P1 --> P2["Stage 5 - Review production config<br/>wrangler.jsonc vars, bindings, migrations, crons"]
    P2 --> P3["Stage 6 - Deploy safe baseline<br/>npm run deploy"]
    P3 --> P4["Stage 7 - Set required secret<br/>wrangler secret put ADMIN_TOKEN"]
    P4 --> P5["Stage 8 - Verify baseline live<br/>/health; /dashboard; sign-in; R2 and state smoke tests"]
    P5 --> G2{"Baseline smoke tests pass?"}
    G2 -->|No| STOP["Stop; diagnose or roll back<br/>keep AGENT_ENABLED=false"] --> P5
    G2 -->|Yes| O1["Stage 9 - Optional paths, one at a time<br/>Telegram, email, WhatsApp, feeds, AI fallbacks"]
    O1 --> O2["Stage 10 - Smoke-test only enabled paths<br/>on your own chat, address, and account"]
    O2 --> O3["Stage 11 - Enable scheduled work<br/>set AGENT_ENABLED=true; redeploy; inspect first runs"]
    O3 --> O4["Stage 12 - Operate and maintain<br/>review drafts, approve sends manually, back up, monitor"]
```

| Stage | Action | Evidence required before moving on |
|---|---|---|
| 0-3 | Local install, configuration, two clean preflight passes, local dashboard smoke checks | Two clean `npm run verify` results; local sign-in, document, state, and draft tests with synthetic data. |
| 4-5 | Cloudflare login, account confirmation, R2 bucket, production config review | Correct account in `wrangler whoami`; bucket exists and is private; `wrangler.jsonc` reviewed. |
| 6-8 | Deploy baseline, set secrets, verify `/health` and `/dashboard` | `/health` returns `ok: true`; sign-in and sign-out work; test document and state operations succeed. |
| 9-10 | Configure optional services one at a time | Each enabled path tested only against your own account, chat, address, or phone. |
| 11-12 | Enable cron, monitor, back up, rehearse recovery | First scheduled runs inspected; backup exported and restore rehearsed on synthetic or disposable state; billing and logs reviewed. |

## 3. Before you start

### 3.1 Accounts, tools, and access

Required for the baseline deployment:

- A Cloudflare account you own, with access to Workers, Workers AI, Durable Objects, and R2.
- Node.js 22.19 or newer and npm on the machine where you run Wrangler.
- A Git checkout or copy of this project, including `wrangler.jsonc`, `package-lock.json`, `src/`, and `tests/`.
- A password manager for `ADMIN_TOKEN`, backup passphrases, and provider credentials.
- A browser for the Cloudflare login flow and the deployed dashboard.

Optional accounts, only for the corresponding optional paths:

| Path | What you need | Notes |
|---|---|---|
| Telegram chat and owner notifications | Telegram bot from BotFather; a private chat with that bot; numeric chat ID | Create the bot yourself. Never share the bot token. |
| Reviewed email sending | Resend account; verified sending domain; sending-only API key; verified from-address | Outbound email remains disabled until explicitly enabled. |
| WhatsApp owner notifications | Meta WhatsApp Cloud API access token, phone-number ID, owner recipient phone | Outbound owner notifications only; no inbound WhatsApp support. |
| AI fallback A/B | OpenAI-compatible HTTPS base URL, model name, API key | Configure only providers whose terms and quotas you have checked. |
| Paid AI fallback | Separate HTTPS base URL, model name, API key, budget | Leave disabled unless you intentionally accept paid usage. |

### 3.2 Decisions to make before configuring

- **Worker hostname:** The default configuration exposes the Worker on `sakib-personal-agent.<your-subdomain>.workers.dev` using `workers_dev: true`. A custom domain is optional and is configured separately in Cloudflare; it is not required by this project.
- **Admin token:** Use a long random value, at least 32 characters as a practical minimum. Do not reuse the local development token. Store it in a password manager. Rotating it invalidates existing sessions.
- **Automation:** Leave `AGENT_ENABLED=false` until live baseline tests pass. Later enable only if you want scheduled feed review and owner notifications.
- **Paid fallback:** Leave `PAID_FAILOVER_ENABLED=false` unless you deliberately choose a budget. If enabled, use the lowest daily request and estimated cost caps that meet your needs.
- **Retention:** Default retention is 30 days for runs, 90 days for audit events, and 365 days for sent or failed communication records. Change it through the authenticated retention API and prune explicitly.
- **Backup passphrase:** Use a 12-256 character passphrase for encrypted state backup. Store it separately from the backup file. A lost passphrase cannot be recovered.
- **Private documents:** Uploaded CVs and files are sensitive. Document bytes are not included in encrypted state backups. Download and store them separately in an owner-controlled encrypted location.
- **Third-party processing:** Decide whether you accept sending profile, CV, memory, or draft data to Telegram, Resend, WhatsApp, Workers AI, or fallback providers. Read their current terms first.

### 3.3 Cloudflare limits and cost review

Check current limits and prices in your Cloudflare account before deployment; published values can change. Cloudflare's official documentation, checked 2026-12-23, lists Workers Free at 100,000 requests/day and 10 ms CPU per HTTP/Cron invocation; only SQLite-backed Durable Objects are available on Workers Free; Workers AI has a 10,000-neuron/day free allocation, and Workers Paid starts at a $5/month account minimum. Paid Workers default to 30 seconds CPU and may be configured higher, while Free remains 10 ms. These limits make real-account testing especially important for PDF extraction and encrypted backups. R2 storage/operations, Workers AI above the free allocation on Paid, and external providers can have separate charges. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), and [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).

The application uses conservative app-side estimates (default Cloudflare threshold 8,000 estimated neurons, estimated 500 neurons per request), but these are not exact billing data. Enable spending alerts or account limits in Cloudflare appropriate for your budget. Do not treat this guide as a zero-cost guarantee.

### 3.4 Recovery readiness

Before relying on the deployment, prepare:

1. A safe place outside the Worker to store encrypted exports and backups.
2. A separate copy of your original documents (PDF/DOCX/TXT) and their metadata context.
3. A synthetic test record for deletion, prune, and restore drills. Never rehearse destructive operations on real records first.
4. A written list of which optional channels/providers are enabled and how to disable them.

## 4. Local installation and preflight

Run these commands from the project root. `.dev.vars` is already ignored by Git.

```bash
npm ci
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` locally before continuing. At minimum, set a unique local `ADMIN_TOKEN` and keep production-like protections on:

```bash
ADMIN_TOKEN="replace-with-a-long-random-local-token"
PAID_FAILOVER_ENABLED="false"
FREE_FALLBACK_A_ENABLED="false"
FREE_FALLBACK_B_ENABLED="false"
TELEGRAM_BOT_TOKEN=""
TELEGRAM_CHAT_ID=""
TELEGRAM_WEBHOOK_SECRET=""
RESEND_API_KEY=""
EMAIL_FROM=""
WHATSAPP_ACCESS_TOKEN=""
WHATSAPP_PHONE_NUMBER_ID=""
WHATSAPP_RECIPIENT_PHONE=""
```

Additional `.dev.vars` fields for optional provider testing are present in the template:

```bash
PAID_PROVIDER_API_KEY=""
PAID_PROVIDER_BASE_URL="https://provider.example/v1"
PAID_PROVIDER_MODEL="your-paid-model"
FREE_FALLBACK_A_API_KEY=""
FREE_FALLBACK_A_BASE_URL="https://provider.example/v1"
FREE_FALLBACK_A_MODEL="your-free-compatible-model"
FREE_FALLBACK_A_DAILY_REQUEST_LIMIT="10"
FREE_FALLBACK_B_API_KEY=""
FREE_FALLBACK_B_BASE_URL="https://provider.example/v1"
FREE_FALLBACK_B_MODEL="your-free-compatible-model"
FREE_FALLBACK_B_DAILY_REQUEST_LIMIT="10"
PAID_PROVIDER_DAILY_REQUEST_LIMIT="20"
```

Rules for local setup:

- Never commit `.dev.vars`, `.env`, tokens, keys, real CVs, or real exports.
- Use synthetic profile and CV data for initial provider tests.
- `npm run dev` selects `wrangler.local.jsonc`, which omits the production Workers AI binding so local development can run without Cloudflare authentication or AI charges. Local AI calls use a configured trusted fallback, or the deterministic unavailable response when no provider is configured.
- Local Durable Object and R2 simulation behavior can differ from production. Local success does not certify production bindings, providers, cron delivery, or restore.

Run the complete preflight twice, then start the local Worker:

```bash
npm run verify
npm run verify
npm run dev
```

What `npm run verify` checks:

- Vitest test suite
- TypeScript typecheck
- Wrangler production bundle dry-run
- Production dependency audit (`npm audit --omit=dev`)
- `git diff --check`

Both runs must finish cleanly. The repository CI workflow (`.github/workflows/ci.yml`) runs `npm ci`, tests, typecheck, production dependency audit, and `npx wrangler deploy --dry-run` for pushes and pull requests to `main`; it does not deploy and needs no Cloudflare credentials.

Open `http://localhost:8787/dashboard` and use your local `ADMIN_TOKEN` to sign in. Perform these local smoke checks with synthetic data:

1. Load the profile; confirm it is valid JSON and save an edit.
2. Add a pending memory; confirm it is excluded from AI context until approved; approve it after review.
3. Upload a small test PDF, DOCX, or TXT file under Private documents; list it, download it, extract text if applicable, then delete it.
4. Add a manual opportunity and inspect its score and quality flags.
5. Create an application, draft materials, and confirm nothing is sent automatically.
6. Inspect provider and budget diagnostics.
7. Sign out and verify protected API access is no longer available.

The local API is at `http://localhost:8787`. If port 8787 is occupied, stop the conflicting process or use Wrangler's port option; do not run two local Workers against the same data assuming isolation.

## 5. Complete configuration reference

All production configuration falls into three channels. Use them consistently.

<!-- pdf-diagram: config-map -->

```mermaid
flowchart TB
    WORKER["Personal Agent Worker<br/>auth, routes, validation, rate limits"]
    DV[".dev.vars - local only, never commit<br/>ADMIN_TOKEN for local sign-in<br/>optional provider and channel test values"]
    VARS["wrangler.jsonc vars - committed, non-secret<br/>REQUIRE_AUTH=true<br/>AGENT_ENABLED=false until live tests<br/>PUBLIC_JOB_FEEDS; provider flags and caps<br/>salary/project reference defaults; timezone"]
    SEC["Cloudflare Worker secrets - never commit<br/>npx wrangler secret put NAME<br/>ADMIN_TOKEN required<br/>Telegram secrets; Resend key; WhatsApp tokens<br/>optional provider API keys"]
    DV -.->|"local npm run dev only"| WORKER
    VARS --> WORKER
    SEC --> WORKER
    WORKER --> STATE[("Durable Object<br/>state, backups, jobs")]
    WORKER --> FILES[("Private R2<br/>document bytes")]
    WORKER --> AI["Workers AI + optional fallbacks"]
    WORKER --> CHANNELS["Optional Telegram / WhatsApp / email"]
```

- `.dev.vars` is only for local development. Never commit it and never reuse local values in production.
- `wrangler.jsonc` holds non-secret settings and safe defaults. Edit, commit only non-secrets, and redeploy for changes to take effect in production.
- Cloudflare Worker secrets hold credentials and tokens. Set them with Wrangler or the Cloudflare dashboard. Never place credentials in `wrangler.jsonc`, Git, dashboard JavaScript, logs, or chat messages.

### 5.1 Non-secret Worker variables

Set values under `vars` in `wrangler.jsonc` unless noted otherwise. The checked-in defaults are safe for a first deployment except where marked "configure later".

| Variable | Checked-in default | Purpose and safe deployment rule |
|---|---|---|
| `REQUIRE_AUTH` | `true` | Protects dashboard and API routes. Keep `true` in production. The Telegram webhook has its own secret-header check. |
| `AGENT_ENABLED` | `false` | Enables the scheduled handler. Set `true` only after baseline and optional-path tests pass, then redeploy. |
| `PUBLIC_JOB_FEEDS` | empty | Comma-separated approved HTTPS RSS/Atom URLs. Up to 5 feeds are read; start with 1-2 permitted public feeds. Empty means no feed discovery. |
| `DEFAULT_TIMEZONE` | `Asia/Dhaka` | Used for local date logic, such as follow-up reminders. Keep valid IANA timezone. |
| `EMAIL_ENABLED` | `false` | Enables the Resend sending path. Requires `EMAIL_FROM` and `RESEND_API_KEY`; enable only after sender-domain verification. |
| `EMAIL_FROM` | empty | Verified sender address on the Resend domain. Set before enabling `EMAIL_ENABLED`. |
| `WHATSAPP_GRAPH_API_VERSION` | `v27.0` | Graph API version used by the outbound WhatsApp notification adapter. Recheck the current Meta version schedule before upgrades. |
| `AI_MAX_OUTPUT_TOKENS` | `800` | Maximum output tokens requested from model providers. Keep bounded. |
| `AI_REQUEST_TIMEOUT_MS` | `12000` | Provider request timeout in milliseconds; runtime enforces a minimum of 3,000 ms. |
| `CLOUDFLARE_DAILY_NEURON_LIMIT` | `10000` | App-side daily estimated-neuron budget reference. Check current account quota before relying on it. |
| `CLOUDFLARE_SWITCH_THRESHOLD` | `8000` | App-side estimated-neuron threshold at which Workers AI is skipped for fallback. Lower it for a bigger safety margin. |
| `CLOUDFLARE_ESTIMATED_NEURONS_PER_REQUEST` | `500` | Conservative per-request estimate reserved before Workers AI call. Not exact metering. |
| `FREE_FALLBACK_A_ENABLED` | `false` | Enables fallback slot A only if key, base URL, and model are configured. |
| `FREE_FALLBACK_A_BASE_URL` | not present in default file | Add under `vars` if using slot A. Clean HTTPS base URL only; no credentials, query, or hash. The adapter appends `/chat/completions`. |
| `FREE_FALLBACK_A_MODEL` | not present in default file | Add under `vars` if using slot A. Provider-specific OpenAI-compatible model identifier. |
| `FREE_FALLBACK_A_DAILY_REQUEST_LIMIT` | `10` | App-side request reservation cap for slot A per UTC day; defaults to 10 if omitted. |
| `FREE_FALLBACK_B_ENABLED` | `false` | Enables fallback slot B only if key, base URL, and model are configured. |
| `FREE_FALLBACK_B_BASE_URL` | not present in default file | Add under `vars` if using slot B. Clean HTTPS base URL only. |
| `FREE_FALLBACK_B_MODEL` | not present in default file | Add under `vars` if using slot B. |
| `FREE_FALLBACK_B_DAILY_REQUEST_LIMIT` | `10` | App-side request reservation cap for slot B per UTC day; defaults to 10 if omitted. |
| `PAID_FAILOVER_ENABLED` | `false` | Enables the optional paid provider. Keep `false` unless you deliberately accept costs. |
| `PAID_PROVIDER_BASE_URL` | not present in default file | Add under `vars` if using paid fallback. Clean HTTPS base URL only. |
| `PAID_PROVIDER_MODEL` | not present in default file | Add under `vars` if using paid fallback. |
| `PAID_PROVIDER_DAILY_REQUEST_LIMIT` | `20` | App-side daily request cap for the paid provider; defaults to 20. |
| `PAID_DAILY_COST_LIMIT_USD` | `2` | App-side estimated daily cost ceiling for paid fallback. |
| `PAID_ESTIMATED_COST_PER_REQUEST_USD` | `0.02` | Conservative per-request cost estimate reserved before a paid call; not provider billing data. |
| `MIN_PROJECT_VALUE_BDT` | `50000` | Reference guardrail in the checked-in variable template; the live negotiation floor and profile values are stored in state. Confirm them through profile and `/api/policy`, not by assuming these vars rewrite existing state. |
| `MIN_MONTHLY_SALARY_BDT` | `50000` | Same note as above. Review profile salary values and negotiation policy after deployment. |
| `MAX_MONTHLY_SALARY_BDT` | `150000` | Same note as above. Review profile salary values and negotiation policy after deployment. |

Runtime policy values:

- Profile fields (including `minimumMonthlySalaryBDT`, `maximumMonthlySalaryBDT`, and `minimumProjectValueBDT`) are edited through `GET/PUT /api/profile` and validated before saving.
- Negotiation policy (`minimumMonthlySalaryBDT`, `minimumProjectValueBDT`, `minimumProjectDurationDays`, `allowedTopics`, `requireApprovalFor`) is stored in the Durable Object and accessed through `GET/PUT /api/policy`. Defaults are 50,000 BDT, 50,000 BDT, 14 days, and the built-in topic/approval lists.
- Retention policy is stored in the Durable Object and managed through `GET/PUT /api/retention`.

### 5.2 Cloudflare Worker secrets

Set each secret with `npx wrangler secret put NAME` and paste the value at the prompt, or set it in Cloudflare dashboard Settings > Variables and Secrets. Secrets are not stored in Git. Names are case-sensitive.

| Secret | Required for | Notes |
|---|---|---|
| `ADMIN_TOKEN` | **Required baseline** | Long random owner sign-in token. Use at least 32 random characters as a practical minimum. Rotating it invalidates existing sessions. `/health` is not ready without it. |
| `TELEGRAM_BOT_TOKEN` | Telegram | Bot token from BotFather. |
| `TELEGRAM_CHAT_ID` | Telegram | Numeric owner chat ID allowlist. All three Telegram values must be present together. |
| `TELEGRAM_WEBHOOK_SECRET` | Telegram | Separate random 1-256 character value using only letters, digits, `_`, or `-`. Telegram sends it in the `X-Telegram-Bot-Api-Secret-Token` header. |
| `RESEND_API_KEY` | Reviewed email | Sending-only key from Resend. Also set `EMAIL_FROM` and `EMAIL_ENABLED=true` in `vars`. |
| `WHATSAPP_ACCESS_TOKEN` | WhatsApp notifications | Meta Cloud API access token. |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp notifications | Sending phone-number ID from Meta. |
| `WHATSAPP_RECIPIENT_PHONE` | WhatsApp notifications | Owner recipient phone number. Test only to your own account. |
| `FREE_FALLBACK_A_API_KEY` | Fallback A | Provider API key for slot A. |
| `FREE_FALLBACK_B_API_KEY` | Fallback B | Provider API key for slot B. |
| `PAID_PROVIDER_API_KEY` | Paid fallback | Only when `PAID_FAILOVER_ENABLED=true` and budget is approved. |

Secrets that are exposed in a screenshot, chat, log, or commit should be rotated immediately in the provider and in Cloudflare. Never include secret values in exported state or support messages.

### 5.3 Setting or changing secrets

From the project root after Cloudflare login:

```bash
npx wrangler secret put ADMIN_TOKEN
# Optional: Telegram two-way chat and owner notifications
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
# Optional: reviewed email send
npx wrangler secret put RESEND_API_KEY
# Optional: WhatsApp outbound owner notifications
npx wrangler secret put WHATSAPP_ACCESS_TOKEN
npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
npx wrangler secret put WHATSAPP_RECIPIENT_PHONE
# Optional: AI fallback providers
npx wrangler secret put FREE_FALLBACK_A_API_KEY
npx wrangler secret put FREE_FALLBACK_B_API_KEY
npx wrangler secret put PAID_PROVIDER_API_KEY
```

Make changes to non-secret `wrangler.jsonc` variables (for example `AGENT_ENABLED`, `PUBLIC_JOB_FEEDS`, `EMAIL_ENABLED`, `EMAIL_FROM`, provider endpoints/models) with your editor, then redeploy with `npm run deploy`. Use `npm run verify` twice after meaningful code or configuration changes.

### 5.4 Complete production variable checklist

Before deploying, confirm:

- `REQUIRE_AUTH=true`.
- `AGENT_ENABLED=false` for baseline deploy.
- `PAID_FAILOVER_ENABLED=false` unless budgeted.
- `FREE_FALLBACK_A_ENABLED=false` and `FREE_FALLBACK_B_ENABLED=false` unless deliberately configured and tested.
- `EMAIL_ENABLED=false` until Resend is verified.
- `PUBLIC_JOB_FEEDS` empty until sources are reviewed, or contain only approved HTTPS feeds.
- `ADMIN_TOKEN` set as a Worker secret.
- `DEFAULT_TIMEZONE` and profile/negotiation guardrails reviewed.
- Optional channel/provider secrets set only for paths you are ready to test.

## 6. Cloudflare deployment, step by step

This guide uses the Wrangler CLI path. A Cloudflare Git build path is described at the end of this section.

### 6.1 Sign in and confirm the account

```bash
npx wrangler login
npx wrangler whoami
```

Complete the browser authorization yourself. Confirm `whoami` shows the account you intend to own the service. Stop if it shows a different account or organization.

### 6.2 Review the production Wrangler configuration

Open `wrangler.jsonc` and confirm these critical values:

| Setting | Expected value | Why it matters |
|---|---|---|
| `name` | `sakib-personal-agent` | Determines the Worker name and default hostname. |
| `main` | `src/index.ts` | Worker entry point. |
| `compatibility_date` | `2026-12-23` | Runtime compatibility baseline. |
| `compatibility_flags` | `["nodejs_compat"]` | Required for the Worker dependencies. |
| `workers_dev` | `true` | Provides the default `workers.dev` route. |
| `ai.binding` | `AI` | Workers AI primary provider binding. |
| `r2_buckets` | binding `PROFILE_ASSETS`; bucket `sakib-personal-agent-assets` | Private document storage. The bucket must exist before deploy. |
| `durable_objects.bindings` | name `AGENT_STATE`; class `PersonalAgentState` | Durable state binding. |
| `migrations` | tag `v1`; `new_sqlite_classes: ["PersonalAgentState"]` | Creates the SQLite-backed Durable Object. Do not edit deployed migration history. |
| `triggers.crons` | `0 2 * * *`, `0 8 * * *`, `0 14 * * *` | UTC schedules for career, career, and outsourcing workflows. |
| `vars` | Safe defaults from section 5.1 | Non-secret production configuration. |

If you rename the Worker or bucket, update every reference consistently, including commands and documentation. Do not change migration tags that have already been deployed. If a future change needs a storage migration, append a new tag and test compatibility first.

### 6.3 Create the private R2 bucket

Create the bucket with the exact name used by `wrangler.jsonc`:

```bash
npx wrangler r2 bucket create sakib-personal-agent-assets
```

Verify in Cloudflare that the bucket is private. Do not enable public bucket access, public `r2.dev` access, or an anonymous custom domain for this bucket. The Worker serves document downloads only through authenticated routes.

### 6.4 Deploy the safe baseline

Run the local preflight twice, then deploy:

```bash
npm run verify
npm run verify
npm run deploy
```

`npm run deploy` runs `wrangler deploy` using the production `wrangler.jsonc`. The first deploy creates the Worker and applies the `v1` SQLite Durable Object migration. Before `ADMIN_TOKEN` is configured, `/health` is expected to return HTTP 503 with `authenticationConfigured: false` or `ok: false`; that is not a reason to enable optional features.

Do not paste deployment logs containing secrets into public places. Generic Worker logs should not contain request bodies, tokens, raw CVs, or raw provider errors.

### 6.5 Set the required secret

Set `ADMIN_TOKEN` using Wrangler or the Cloudflare dashboard. Generate a random value, store it in your password manager, and paste it only at the secure prompt:

```bash
npx wrangler secret put ADMIN_TOKEN
```

If you plan to use optional paths, set their secrets now or when you reach section 8. Setting secrets does not make optional paths active by itself; the corresponding enable flags remain false.

### 6.6 Verify the deployed baseline

Open these URLs with your actual Worker hostname:

- `https://sakib-personal-agent.<your-subdomain>.workers.dev/health`
- `https://sakib-personal-agent.<your-subdomain>.workers.dev/dashboard`

Expected `/health` response after `ADMIN_TOKEN` is set:

```json
{
  "ok": true,
  "components": {
    "worker": true,
    "durableState": true,
    "authenticationConfigured": true
  }
}
```

Then sign in at `/dashboard` with the production admin token. The dashboard exchanges the token for an eight-hour signed `HttpOnly; Secure; SameSite=Strict` cookie and clears the token field. Do not store the admin token in browser local storage or localStorage. Confirm that sign-out removes access and that protected API calls without a cookie or bearer token return 401.

### 6.7 Alternative: Cloudflare Git builds

If you connect the repository to Cloudflare Workers Builds:

1. Connect the repository and use the repository root containing `wrangler.jsonc`.
2. Treat `wrangler.jsonc` as the source of truth for build/deploy configuration.
3. In Settings > Builds, use your intended production branch (normally `main`), set **Build command** to `npm run ci:check`, and **Deploy command** to `npm run deploy`. These scripts use the checked-in lockfile/Wrangler config; do not add a production secret to build-time variables. Keep previews disabled initially unless you have designed isolated preview bindings/data.
4. Set Worker **runtime** secret `ADMIN_TOKEN` in Settings > Variables and Secrets (not the Builds secrets panel). Optional runtime secrets are only for the channels/providers you decide to enable. Build-time and runtime secrets are separate.
5. Confirm the Cloudflare Worker name matches `name` in `wrangler.jsonc` (`sakib-personal-agent`). Ensure the private R2 bucket exists before deployment. Keep `AGENT_ENABLED`, `EMAIL_ENABLED`, and `PAID_FAILOVER_ENABLED` false until the relevant live checks pass.
6. Push to the configured production branch. Workers Builds runs the build command and then deploy command; a green check means only that the configured commands succeeded. Confirm the actual deployed version, `/health`, dashboard sign-in, R2 upload/download/delete, and provider/channel behavior from the deployed URL.

Cloudflare's current Git integration flow and separation between build-time variables and Worker runtime bindings are described in the official [Workers Builds guide](https://developers.cloudflare.com/workers/ci-cd/builds/) and [Build configuration guide](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/). If the Git integration UI differs, follow current Cloudflare documentation and retain the commands and secret separation above.

### 6.8 Record deployment metadata

Keep a private deployment record (not in Git) containing:

- Deployment date and operator
- Cloudflare account ID and Worker URL
- R2 bucket name and confirmation that it is private
- Which secrets are configured (names only, never values)
- Current Worker version or rollback target
- Whether `AGENT_ENABLED` is false or true
- Which optional channels/providers are enabled

## 7. Post-deployment verification and smoke tests

Use synthetic data first. Do not upload your real CV or send to a real third-party recipient until the baseline passes. Record pass/fail and date for each test.

| ID | Test | How to check | Pass condition |
|---|---|---|---|
| S1 | Health and auth readiness | Open `/health` in a browser or `curl`. | HTTP 200; `ok: true`; worker, durable state, and authentication configured all true. |
| S2 | Sign-in, sign-out, auth boundary | Sign in at `/dashboard`; call a protected route without credentials; sign out; retry. | Correct token sets session; wrong/missing credentials rejected; sign-out removes access; repeated failures throttle safely. |
| S3 | Private document roundtrip | Upload a harmless PDF/DOCX/TXT under 10 MB; list; download; extract if supported; delete. | Metadata and bytes match; download is authenticated; extraction returns bounded text or a clear unsupported result; deletion removes metadata and object. |
| S4 | Profile and memory approval | Load/save valid profile; add pending memory; run agent context check; approve; repeat. | Unapproved memory is excluded; approved memory is used within scope; invalid profile returns 400. |
| S5 | Opportunity and draft flow | Add a synthetic opportunity; repeat URL to test dedupe; inspect score/flags; create application; draft email/cover/proposal/case study; export DOCX after review. | Dedupe/scoring behave sanely; drafts are labeled as drafts; no send or submission occurs automatically. |
| S6 | Provider diagnostics | Call `/api/diagnostics`; inspect provider/usage/run summary. For optional fallbacks, test one at a time with a safe invalid test endpoint if desired. | Diagnostics respond; provider failures are generic; fallback order and caps are understood; no real paid key or recipient is risked in failure drills. |
| S7 | Optional channels | Follow section 8 and test only your own Telegram chat, email address, or phone. | Test message arrives; wrong secret/recipient is rejected or ignored; no third-party contact is made. |
| S8 | Cron behavior | After enabling scheduled work, wait for or invoke a scheduled run through Cloudflare tooling/dashboard; inspect `/api/runs`, `/api/diagnostics`, `/api/audit`. | Scheduled run is safe; empty feed/pending state skips model call; no employer/client contact occurs; failure leaves pending opportunities available for retry. |
| S9 | Backup, restore, retention, jobs | Export encrypted backup; test on synthetic/disposable state; set retention and prune; create/run a synthetic job. | Backup decrypts only with correct passphrase; tamper/wrong passphrase fails; restore reports categories; prune removes only eligible records; job stops at attempt cap. |
| S10 | Deletion only with synthetic data | Use test records only; export first; invoke destructive deletion flow from dashboard or API. | Test data and uploaded test object are removed; state reset behavior is observed; no real data is involved. |

Useful smoke-test commands (replace placeholders locally and do not save the token in shell history on shared machines):

```bash
export WORKER_URL="https://sakib-personal-agent.<your-subdomain>.workers.dev"
curl -sS "$WORKER_URL/health"
export ADMIN_TOKEN="<ADMIN_TOKEN>"
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/diagnostics"
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/runs"
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/audit"
```

For a browser-like sign-in check, avoid storing real tokens in files. If you use a cookie jar during testing, delete it afterward:

```bash
curl -sS -i -c /tmp/personal-agent-cookie.txt \
  -X POST "$WORKER_URL/api/session" \
  -H 'Content-Type: application/json' \
  -d '{"token":"<ADMIN_TOKEN>"}'
curl -sS -b /tmp/personal-agent-cookie.txt "$WORKER_URL/api/profile"
```

Default protection limits to verify with moderation:

- Expensive actions: 10 per 15 minutes per owner, including agent runs, profile analysis, drafts, backup export/restore, document extraction, job runs, and sends. Other mutations: 120 per minute. A 429 response includes a retry hint; do not try to bypass it by rotating clients.
- Sign-in attempts are throttled after repeated failures in a 15-minute window.
- Uploaded documents are limited to 10 MB with PDF, DOCX, and UTF-8 TXT validation; other API bodies are smaller and backup restore has its own larger bound.
- Agent instruction is at most 4,000 characters; communication body at most 4,000 characters; email attachments at most 3 files, each at most 5 MB, total at most 8 MB.
- Document extraction is user-triggered and bounded: PDF up to 60 pages and 30,000 output characters; DOCX main XML capped at 2 MiB; scanned-image PDFs have no OCR and must be reported as unsupported rather than silently accepted.

## 8. Optional channels, feeds, and AI providers

Configure and test one optional path at a time. Each path stays disabled until its own smoke test passes on your own account, address, chat, or phone.

<!-- pdf-diagram: optional-paths -->

```mermaid
flowchart TD
    BASE["Working baseline<br/>ADMIN_TOKEN, /health, dashboard, R2"] --> PICK{"Which optional path?"}
    PICK -->|"Telegram chat"| TG["Create bot with BotFather<br/>send /start privately; get numeric chat ID<br/>set 3 secrets and register webhook"]
    PICK -->|"Reviewed email"| EM["Verify Resend sender domain<br/>set RESEND_API_KEY + EMAIL_FROM<br/>set EMAIL_ENABLED=true and redeploy"]
    PICK -->|"WhatsApp notifications"| WA["Configure Meta Cloud API token<br/>phone-number ID and owner recipient<br/>test only your own number"]
    PICK -->|"Public feeds"| FEED["Review source permission, terms, robots<br/>add 1-2 HTTPS URLs to PUBLIC_JOB_FEEDS"]
    PICK -->|"AI fallbacks"| AI["Verify endpoint, model, quota, data terms<br/>set key + URL + model + enabled flag<br/>set low request and cost caps"]
    TG --> TEST["Smoke-test only your own account<br/>inspect diagnostics and logs safely"]
    EM --> TEST
    WA --> TEST
    FEED --> TEST
    AI --> TEST
    TEST --> GATE{"Passed on your account?"}
    GATE -->|No| OFF["Leave path disabled<br/>fix or keep off; do not paste secrets"] --> PICK
    GATE -->|Yes| NEXT["Keep only this path enabled<br/>re-run npm run verify twice if changed<br/>deploy and repeat the live test"]
```

### 8.1 Telegram owner chat and notifications

Telegram requires all three secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and `TELEGRAM_WEBHOOK_SECRET`.

1. In Telegram, create a bot with BotFather and keep the bot token private.
2. From your own private Telegram account, open the bot chat and send `/start`.
3. Obtain your numeric private chat ID using Telegram's Bot API `getUpdates` response before setting the webhook. Do not use a group or public channel.
4. Generate a separate webhook secret: 1-256 characters, letters, digits, `_`, or `-` only.
5. Set the three Worker secrets:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

6. Register the webhook once. Replace placeholders locally; never commit the command with real values:

```bash
curl -sS -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -d "url=https://<worker-host>/api/telegram/webhook" \
  -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
```

7. Check webhook status using Telegram's `getWebhookInfo` for your bot, then send `/help` and confirm the command list reply. Test `/career ...`, `/outsourcing ...`, and `/portfolio ...` with synthetic or harmless content.

Telegram behavior and limits:

- `/api/telegram/webhook` validates the `X-Telegram-Bot-Api-Secret-Token` header with constant-time comparison. Missing secret, bad header, or missing configuration results in a rejection/503.
- Only the configured `TELEGRAM_CHAT_ID` is accepted; other chats are ignored.
- Incoming text is capped at 3,500 characters; replies are truncated to 3,900 characters before sending.
- Duplicate update IDs are ignored for 7 days in a bounded window of 1,000 updates. A processing claim uses a 120-second lease; failures release the claim so Telegram retries can be processed.
- Plain messages use career/profile context; commands select career, outsourcing, or portfolio mode.
- Raw Telegram conversation text is not retained as chat history. Add durable facts through dashboard memory and approve them.
- Telegram chat is for talking with your agent. It does not send employer/client messages or accept terms, and Telegram-originated agent runs do not mark opportunities reviewed.
- Owner notifications from scheduled/agent runs are separate from conversational replies.

### 8.2 Reviewed email with Resend

Use this only for drafts you explicitly approve and send yourself. The system never sends employer or client email automatically.

1. Create a Resend account, verify a sending domain, and create a sending-only API key.
2. Set `RESEND_API_KEY` as a Worker secret.
3. Set `EMAIL_FROM` to a verified address on that domain and `EMAIL_ENABLED=true` in `wrangler.jsonc` `vars`.
4. Run local checks if you changed files/config, deploy, and then test from the dashboard using an email draft to an address you control.

```bash
npx wrangler secret put RESEND_API_KEY
# Edit wrangler.jsonc: EMAIL_FROM to verified sender, EMAIL_ENABLED to "true"
npm run deploy
```

Email draft rules:

- Recipient and sender must be valid email addresses; subject is required and limited to 250 characters; body is required and limited to 4,000 characters.
- Attachments are optional and limited to 3 uploaded document IDs, each at most 5 MB, total at most 8 MB. Only PDF, DOCX, and TXT documents can be uploaded as source attachments.
- The communication record must be saved as a draft and explicitly approved/sent. Sending is irreversible and uses a stable idempotency key.
- Resend receives the recipient, subject, body, and attachment bytes. Confirm data terms and sender-domain requirements.

### 8.3 WhatsApp owner notifications

WhatsApp is currently outbound owner notification only. Do not use it for automated employer/client contact.

1. Create or use a Meta WhatsApp Cloud API app you control.
2. Obtain `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and your own `WHATSAPP_RECIPIENT_PHONE`.
3. Set all three as Worker secrets. Keep `WHATSAPP_GRAPH_API_VERSION` at the reviewed value (`v27.0` by default) and recheck Meta's current version schedule before upgrades.
4. Test only to your own phone number and confirm provider consent, template, and messaging-window rules are satisfied.

```bash
npx wrangler secret put WHATSAPP_ACCESS_TOKEN
npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
npx wrangler secret put WHATSAPP_RECIPIENT_PHONE
```

### 8.4 AI providers and fallback order

Provider order is:

1. Workers AI via the `AI` binding, default model `@cf/meta/llama-3.1-8b-instruct-fast`.
2. Fallback A, only when enabled and fully configured.
3. Fallback B, only when enabled and fully configured.
4. Paid fallback, only when explicitly enabled and within both estimated cost and request caps.
5. Deterministic safe response if all providers are unavailable; it never invents an opportunity, employer, salary, or commitment.

Workers AI is the primary path. It needs no API key but uses your Cloudflare account's Workers AI quota and is unavailable in local `npm run dev` because `wrangler.local.jsonc` intentionally omits the binding. Recheck Cloudflare's current model catalog before upgrades; model availability can change.

Fallback slots are generic OpenAI-compatible HTTP adapters:

| Slot | Non-secret vars in `wrangler.jsonc` | Secret | Notes |
|---|---|---|---|
| Fallback A | `FREE_FALLBACK_A_ENABLED=true`; `FREE_FALLBACK_A_BASE_URL=https://provider.example/v1`; `FREE_FALLBACK_A_MODEL=provider-model`; `FREE_FALLBACK_A_DAILY_REQUEST_LIMIT=10` | `FREE_FALLBACK_A_API_KEY` | Base URL must be clean HTTPS with no username/password, query, or hash. Adapter calls `<base>/chat/completions`. |
| Fallback B | `FREE_FALLBACK_B_ENABLED=true`; `FREE_FALLBACK_B_BASE_URL=https://provider.example/v1`; `FREE_FALLBACK_B_MODEL=provider-model`; `FREE_FALLBACK_B_DAILY_REQUEST_LIMIT=10` | `FREE_FALLBACK_B_API_KEY` | Same compatibility rules as slot A. |
| Paid fallback | `PAID_FAILOVER_ENABLED=true`; `PAID_PROVIDER_BASE_URL`; `PAID_PROVIDER_MODEL`; `PAID_PROVIDER_DAILY_REQUEST_LIMIT=20`; `PAID_DAILY_COST_LIMIT_USD=2`; `PAID_ESTIMATED_COST_PER_REQUEST_USD=0.02` | `PAID_PROVIDER_API_KEY` | Leave disabled unless budgeted and terms reviewed. These caps are app-side estimates, not provider billing truth. |

Provider behavior to monitor:

- Before a call, budgets and app-side daily caps are reserved in state. Failed attempts can count against caps.
- Daily counters reset on the UTC date change.
- After three consecutive failures, a provider circuit opens for five minutes; a success resets its health.
- Provider responses are treated as untrusted text. The worker does not execute generated code or actions directly.
- Test success, malformed response, HTTP failure, timeout, disabled/missing key, and budget-stop cases one provider at a time. Do not use real paid credentials or real recipients in failure drills.
- Use the dashboard diagnostics or `GET /api/diagnostics` for `usageToday`, `providerHealth`, `recentRunSummary`, and `paidFailoverEnabled`. There is no separate public `/api/provider-health` route; it is included in diagnostics.

### 8.5 Approved public RSS/Atom feeds

Configure `PUBLIC_JOB_FEEDS` as comma-separated HTTPS URLs in `wrangler.jsonc` `vars`, then redeploy. Start with one or two feeds whose owners permit this access and use.

```bash
# Edit wrangler.jsonc: PUBLIC_JOB_FEEDS "https://example.com/jobs.rss,https://example.org/feed.xml"
npm run deploy
```

Feed controls:

- HTTPS only; credentials, private/loopback/link-local/internal host literals, and non-public hostnames are rejected.
- Maximum 5 feeds are processed; each has an 8-second timeout, 256 KiB response cap, and at most 50 entries per fetch.
- No page expansion, portal login, CAPTCHA/MFA bypass, or authenticated scraping is implemented.
- Feeds are untrusted prompt material. Source attribution is kept and embedded instructions are not executed.
- Empty `PUBLIC_JOB_FEEDS` intentionally makes feed discovery a no-op. Check `CONNECTOR_POLICY.md` before adding sources.

### 8.6 Scheduled work

Cron triggers in `wrangler.jsonc` are three UTC expressions:

- `0 2 * * *` = 08:00 Bangladesh time (UTC+6), career workflow
- `0 8 * * *` = 14:00 Bangladesh time, career workflow
- `0 14 * * *` = 20:00 Bangladesh time, outsourcing workflow

`scheduledRun` exits immediately unless `AGENT_ENABLED` is exactly `true` (case-insensitive). When enabled, it sends due follow-up reminders to the owner through configured notification channels, fetches configured feeds, and checks for pending unreviewed opportunities. If there are no pending opportunities, it logs a safe no-op and skips the model call. If reviewed successfully by a non-deterministic provider, the selected opportunities are marked reviewed for that mode; provider failure leaves them pending for retry. It never adds employer/client outreach to the scheduled path.

Enable scheduled work only after baseline and optional path tests pass:

```bash
# Edit wrangler.jsonc: set AGENT_ENABLED from "false" to "true"
npm run verify
npm run verify
npm run deploy
```

Then inspect the first run through Cloudflare scheduled logs/dashboard and `GET /api/runs`, `GET /api/diagnostics`, and `GET /api/audit`. If you need to pause immediately, set `AGENT_ENABLED=false` and redeploy; also disable paid fallback and any channels you do not want active.

## 9. Security, privacy, and operating limits

### 9.1 Authentication and access control

- `REQUIRE_AUTH=true` is the production default. `/health`, `/api/session`, and the separately secret-verified Telegram webhook are the only special routes; all other API routes require a valid session cookie or bearer token when auth is enabled.
- The dashboard signs in through `POST /api/session` and receives an eight-hour HMAC-signed `agent_session` cookie with `HttpOnly; Secure; SameSite=Strict; Path=/`. The token is cleared from the field after sign-in and is not persisted in browser storage.
- Browser mutations and sign-in/sign-out enforce same-origin checks when an `Origin` header is present. Cross-origin mutations are rejected with 403. Use the Worker dashboard or an authorized API client; do not embed the dashboard in a third-party page.
- API bearer auth accepts `Authorization: Bearer <ADMIN_TOKEN>`. Bearer tokens and cookies are secrets; use HTTPS only and avoid shared terminals or logs.
- There is no multi-user account system. Protect the admin token accordingly. Rotate secrets if exposure is suspected.

### 9.2 Rate limits and request bounds

- Expensive operations are limited to 10 per 15 minutes per owner: agent runs, profile analysis, application/proposal/portfolio drafts, backup export/restore, document extraction, job runs, and sends. Other API mutations are limited to 120 per minute. A 429 response includes `Retry-After`; wait and do not rotate clients to bypass limits.
- Repeated sign-in failures are throttled within a 15-minute window. Back off when challenged.
- General JSON bodies are capped at 64 KiB plus endpoint allowance; document uploads are allowed up to 10 MB plus multipart overhead; backup restore bodies are allowed up to 20 MB plus overhead.
- Source code bounds additional fields, arrays, text lengths, and provider responses. Treat validation errors as actionable; do not bypass them by sending oversized data.

### 9.3 Data handling and audit trail

- Stored personal data includes profile, memory (approved and pending), documents, opportunities, applications, communications, services, policy, usage, provider health, runs, jobs, and bounded audit events.
- R2 documents are private. Do not make the bucket or objects public. Download only through authenticated endpoints.
- The internal audit trail records only method, internal action path, status, and time. It is capped at 500 events and 90 days, and is not a compliance-grade or tamper-proof audit system.
- Error responses are generic. Logs are designed not to include raw request bodies, CV/profile text, secrets, full recipients/messages, or raw provider errors. Still avoid pasting real logs or data into public issues/chats; redact names, contacts, tokens, and URLs.
- Retention pruning is owner-triggered. It never removes drafts, approved/sending communications, profile, memory, documents, opportunities, applications, services, or policy. Verify what will be removed before running it on real data.
- Encryption backup passphrases are supplied only for the request and are not persisted by the application. Store passphrases separately from backup files and never log them.

### 9.4 Content and connector safety

- AI output is untrusted draft material. Verify every claim, salary, currency, date, deliverable, recipient, and attachment before sending or applying.
- No application submission, employer/client outreach, offer acceptance, signature, gated-portal scraping, CAPTCHA/MFA bypass, or automatic binding action is implemented.
- See `CONNECTOR_POLICY.md` for source governance and connector stop conditions: no logged-in/paywalled scraping, no bypassing robots/terms/rate limits, and stop at CAPTCHA/MFA/anti-bot challenges.
- Bdjobs, LinkedIn, and Facebook connectors remain unimplemented pending account/policy/API review and owner approval. Voice and inbound email reply processing are also unimplemented.

## 10. Backup, retention, restore, and rollback

<!-- pdf-diagram: backup-lifecycle -->

```mermaid
flowchart LR
    STATE[("Durable Object state<br/>profile, memory, opportunities,<br/>applications, communications,<br/>services, policy, retention")]
    R2[("Private R2 documents<br/>bytes are separate")]
    STATE --> EXPORT["POST /api/backup/export<br/>passphrase 12-256 chars"]
    EXPORT --> ENC["AES-256-GCM envelope<br/>PBKDF2-SHA256, 100k iterations<br/>random salt + IV"]
    ENC --> STORE["Owner-controlled encrypted storage<br/>passphrase kept separate"]
    STORE --> REHEARSE["Restore rehearsal on synthetic<br/>or disposable state"]
    REHEARSE --> RESTORE["POST /api/backup/restore<br/>decrypt + validate + transaction"]
    R2 -.-> DOCBACKUP["Separate owner-controlled<br/>document backup and download"]
    DOCBACKUP -.-> R2
```

### 10.1 What is stored where

| Data | Location | Included in encrypted state backup? |
|---|---|---|
| Profile, memory, opportunities, applications, communications, services, negotiation policy, retention policy | Durable Object | Yes |
| Uploaded document bytes and document metadata | R2 plus Durable Object metadata | No |
| Agent jobs, agent runs, audit events, usage, provider health, rate-limit windows, login attempts, Telegram update IDs | Durable Object | No |
| Provider/channel credentials | Cloudflare Worker secrets | No, and never include them in backups |

### 10.2 Retention policy and pruning

Retention is owner-managed through the authenticated API. Defaults are `runRetentionDays: 30`, `auditRetentionDays: 90`, and `communicationRetentionDays: 365`; each value must be an integer from 1 to 3650.

```bash
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/retention"
curl -sS -X PUT "$WORKER_URL/api/retention" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"runRetentionDays":30,"auditRetentionDays":90,"communicationRetentionDays":365}'
curl -sS -X POST "$WORKER_URL/api/maintenance/prune" \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

`POST /api/maintenance/prune` removes runs older than `runRetentionDays`, audit events older than `auditRetentionDays`, and sent/failed communication records older than `communicationRetentionDays`. It preserves drafts, approved/sending communications, profile, memory, documents, opportunities, applications, services, and policy. Pruning is explicit and irreversible; export first if you need history.

### 10.3 Export an encrypted state backup

Send a JSON body containing a passphrase of 12 to 256 characters. The response is a download named `personal-agent-encrypted-backup.json` containing an AES-256-GCM envelope. PBKDF2-SHA256 uses 100,000 iterations (the Cloudflare Workers Web Crypto maximum), with random salt and IV.

```bash
curl -sS -X POST "$WORKER_URL/api/backup/export" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"passphrase":"<12-to-256-character-passphrase>"}' \
  -o personal-agent-encrypted-backup.json
```

Security notes:

- Substitute a real passphrase locally, but avoid leaving it in shell history or process listings on shared systems. Use an owner-controlled secure prompt or request file protected by restrictive permissions, and do not commit or save it alongside the backup.
- The envelope fields are format, version, KDF, iterations, salt, IV, and ciphertext. Ciphertext is capped at 12 MB. Do not edit the envelope.
- Store the backup file encrypted or in a secure location. Store the passphrase separately. A lost passphrase cannot be recovered. The application does not persist the passphrase.
- Backup includes only the categories listed in section 10.1. To recover R2 files, rely on your separate document backup.

### 10.4 Restore an encrypted state backup

Restore is destructive for the included categories: it replaces stored values for categories present in the backup. Test with synthetic or disposable state before restoring real data. Prepare a JSON request containing the saved envelope object and passphrase, then send it:

```text
POST /api/backup/restore
Authorization: Bearer <ADMIN_TOKEN>
Content-Type: application/json

{
  "passphrase": "<backup-passphrase>",
  "envelope": { "...the saved encrypted envelope..." }
}
```

```bash
curl -sS -X POST "$WORKER_URL/api/backup/restore" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @restore-request.json
```

Validation and behavior:

- Wrong passphrase, tampered ciphertext, unsupported format, too-large fields/arrays, invalid profile/policy shapes, or empty restorable categories are rejected.
- The encrypted payload must validate as the expected backup payload format. The public route handles decryption and then calls the Durable Object with its internal `RESTORE` confirmation; do not call the Durable Object directly or attempt to bypass validation.
- Only included categories are written, transactionally. Job queue, runs, audit, usage, provider health, rate-limit windows, login attempts, Telegram dedup state, and R2 document bytes are not restored.
- After restore, sign in and check profile, memory, opportunities, applications, communications, policy, and retention policy. Recheck any external providers or channels separately.
- Save a fresh export before real restores. Keep the request file containing the passphrase out of long-term storage and remove it securely afterward.

### 10.5 Bounded resumable job queue

The queue is owner-triggered and API-managed. It stores at most 100 jobs in state. Create a job with:

```bash
curl -sS -X POST "$WORKER_URL/api/jobs" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"mode":"career","instruction":"Review pending synthetic opportunities.","maxAttempts":3}'
```

- `mode` must be `career`, `outsourcing`, or `portfolio`; `instruction` is required and at most 4,000 characters; `maxAttempts` is optional, integer 1-5, default 3.
- `GET /api/jobs` lists jobs. `POST /api/jobs/{id}/run` claims and runs one job. Claims use an atomic transaction with a 5-minute lease; a queued job or a running job with an expired lease can be claimed.
- `DELETE /api/jobs/{id}` removes a queued, completed, or failed job so the 100-item capacity can be reused. A currently leased running job cannot be removed; wait for its lease to expire before retrying.
- A failure is requeued until the attempt cap, then marked failed with a generic error. A completed job is not rerun.
- Jobs do not auto-submit, auto-contact, or bypass approval gates. Do not queue real actions expecting external side effects.

### 10.6 Rollback and recovery boundaries

- **Worker code rollback:** Use Cloudflare Workers Versions and Deployments to roll back to the last known-good version, then verify `/health`, sign-in, storage, and enabled paths. Worker rollback does not roll back Durable Object writes or schema migrations.
- **Storage migrations:** Existing migration tags are append-only history. Never edit or delete a deployed migration to make a local check pass. Add a new migration tag, test compatibility with synthetic data, and export an encrypted backup before schema-risk changes.
- **State restore:** Use the encrypted restore flow above. It does not restore R2 document bytes. If recovery is incomplete, inspect R2 separately before deleting or resetting state.
- **Documents:** There is no automated R2 restore endpoint in this application. Keep your own encrypted copy of uploaded documents and original files; metadata/source context can be included in exports, but bytes must be restored separately through a reviewed process.
- **Failed destructive operation:** If state reset fails after R2 objects were removed, stop and investigate before retrying. Do not casually retry deletion or restore operations against production data.

## 11. Monitoring and troubleshooting

### 11.1 Routine checks

After the first day and periodically:

- Check `GET /health` and `/dashboard` sign-in.
- Check `GET /api/diagnostics` for usage, provider health, recent run summary, and paid-fallback status.
- Check `GET /api/runs`, `GET /api/audit`, and Cloudflare Worker logs for unexpected failures or runaway schedules.
- Check Cloudflare Workers, Workers AI, Durable Objects, R2, and billing/limits; check third-party provider dashboards and spending.
- Keep an updated encrypted state backup and a separate document backup before risky changes.
- Review pending memory and profile facts; only approved, relevant, bounded memory should be used in prompts.

Useful diagnostic commands:

```bash
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/usage"
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/runs"
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/diagnostics"
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/audit"
```

### 11.2 Troubleshooting table

| Symptom | Likely cause | Safe next action |
|---|---|---|
| `/health` returns 503 with authentication not configured | `ADMIN_TOKEN` secret is missing or not applied | Set `ADMIN_TOKEN` with `npx wrangler secret put ADMIN_TOKEN`; wait for deployment/secret update; retry `/health`. |
| `/health` returns 503 with durable state false | Durable Object binding/migration missing or deployment used wrong config | Review `wrangler.jsonc` bindings, migration `v1`, and deployed version; redeploy; do not edit migration history. |
| 401 on dashboard/API | Missing/expired session cookie; wrong bearer token; `REQUIRE_AUTH=true` | Sign in again; verify the token; check expiry (8 hours); avoid pasting tokens into logs. |
| 403 cross-origin rejection | Browser request came from another origin or embedded page | Open the Worker dashboard directly; use HTTPS same-origin API calls or an authorized bearer client. |
| 413 request body too large | Exceeds endpoint limit | Reduce file/body size; uploads are limited to 10 MB and backup restore has a 20 MB body allowance plus overhead. |
| 429 rate limited or sign-in throttled | Too many expensive actions, mutations, or failed sign-in attempts | Wait for `Retry-After`; do not rotate clients or retry aggressively. |
| 404 document object missing | Wrong document ID, deleted R2 object, or bucket/binding mismatch | Check document list and R2 bucket name; restore from your own document backup if data was deleted. |
| Resume extraction empty or unsupported | Scanned/image-only PDF or unsupported format; no OCR is included | Use a text-selectable PDF, DOCX, or TXT; verify extracted text manually; extraction does not auto-persist. |
| No opportunities from feeds | Empty `PUBLIC_JOB_FEEDS`, rejected URL, invalid feed, or no new entries | Check format, HTTPS, public hostname, and permissions; inspect run logs; manually enter permitted listings. |
| AI unavailable or provider diagnostics show failure | Missing/disabled provider, key/base/model mismatch, timeout, quota, budget, or circuit open | Inspect diagnostics; test one provider at a time; keep paid fallback off until intentionally configured. |
| Email send fails | `EMAIL_ENABLED` false, missing key/from, unverified sender, invalid recipient, or attachment limit | Verify Resend domain/key, `EMAIL_FROM`, `EMAIL_ENABLED=true`, recipient, and attachment sizes; redeploy after variable change. |
| Telegram webhook 403/503 or no reply | Missing one of the three Telegram secrets; wrong webhook secret header; wrong chat ID; webhook not registered | Recheck secrets, use `getWebhookInfo`, re-register webhook with exact URL and secret; test `/help` from the owner chat. |
| WhatsApp not delivered | Token expired, wrong phone-number ID/recipient, or provider policy/consent issue | Check Meta dashboard, rotate expired token, verify recipient is your own test number, review current policies. |
| Cron appears inactive | `AGENT_ENABLED=false`, triggers removed/paused, or wrong timezone assumption | Verify `AGENT_ENABLED` and cron config; remember Wrangler cron uses UTC; check scheduled logs after deploy. |
| Scheduled run failed | Provider quota/key/health failure or notification channel issue | Read `/api/runs` and `/api/diagnostics`; generic errors protect secrets; fix provider/channel config; keep automation off until stable. |
| Backup restore rejects | Wrong passphrase, tampered/unsupported envelope, oversized data, invalid category shape, or empty restorable data | Use the original passphrase/envelope; verify format and size; test with synthetic data; never edit ciphertext. |
| Unexpected Cloudflare/provider cost | Paid fallback enabled, cron workload, provider usage, or account limits changed | Set `PAID_FAILOVER_ENABLED=false`, lower caps, disable optional paths, inspect billing/provider dashboards, rotate exposed keys if needed. |
| Lost or corrupted records | Accidental deletion, bad deploy, migration issue, or R2 object loss | Stop writes, preserve current state/export, identify rollback/recovery path; use encrypted restore and separate document backup; do not reset casually. |

Never paste credentials, full CV content, private employer/client messages, or raw production logs into public issues or AI chats. Redact names, contacts, tokens, and signed URL parameters before seeking help.

## 12. Updating, pausing, and shutting down

### 12.1 Updating the deployment

1. Export an encrypted state backup and make sure you have a separate document backup.
2. Review the code/config diff, especially auth, storage migrations, provider routing, channel gates, and approval logic.
3. Run `npm run verify` twice on the updated project.
4. Deploy with `npm run deploy` or the Cloudflare Git build path.
5. Verify `/health`, sign-in, document upload/download, one draft flow, and any enabled channel/provider.
6. Inspect Cloudflare logs and billing after the update. Roll back Worker code via Cloudflare Versions/Deployments if needed, remembering migration/storage caveats in section 10.6.

### 12.2 Pausing

- Set `AGENT_ENABLED=false` in `wrangler.jsonc` and redeploy to stop scheduled work while keeping the dashboard/API available.
- Set `PAID_FAILOVER_ENABLED=false`, `FREE_FALLBACK_A_ENABLED=false`, and `FREE_FALLBACK_B_ENABLED=false` if you want no model fallback calls.
- Set `EMAIL_ENABLED=false` to disable email sends; remove or rotate channel/provider secrets if you want to revoke access.
- Do not assume a UI toggle alone pauses external provider billing; verify flags, secrets, and account-level budgets.

### 12.3 Shutdown and deletion

Shutting down is deliberate and irreversible. There is no one-click guarantee that removes every Cloudflare log, backup, or provider-side record.

1. Export and store any data you need; keep the passphrase separately.
2. Download original documents from R2/dashboard; remember encrypted state backups exclude document bytes.
3. Pause automation and delete test/production records only after confirming your backup plan. `DELETE /api/data` removes stored R2 document objects and resets Durable Object state; it does not revoke external provider records.
4. In Cloudflare, remove the Worker, R2 bucket and its objects, Durable Object namespace/state as applicable, and Worker secrets/secrets bindings. Verify billing stops.
5. Revoke bot tokens, Resend keys, WhatsApp/Meta tokens, and provider API keys in their respective accounts; do not merely delete them from Cloudflare.
6. Delete local `.dev.vars`, test cookie files, exports, and backup request files containing passphrases according to your secure deletion practice.

## 13. Deployment sign-off checklist

Record the date, operator, and evidence for each item. Do not enable optional automation until all applicable baseline items are checked.

- [ ] Local prerequisites installed: Node.js 22.19+, npm, Git, project folder.
- [ ] `.dev.vars` created locally with unique token; confirmed ignored and not committed.
- [ ] Owner ran `npm run verify` twice from the final checkout before pushing; local Codex checks do not substitute for checking the exact Git checkout.
- [ ] Local `npm run dev` smoke tests passed with synthetic data; local AI limitation understood.
- [ ] Cloudflare account confirmed with `npx wrangler whoami`.
- [ ] `wrangler.jsonc` reviewed: Worker name, bindings, R2 bucket, SQLite DO migration, cron triggers, safe vars.
- [ ] Private R2 bucket `sakib-personal-agent-assets` exists and public access is disabled.
- [ ] Baseline deployed with `npm run deploy`; `AGENT_ENABLED=false` and paid/optional flags false.
- [ ] `ADMIN_TOKEN` set as a Worker secret and stored in password manager; no secret committed or exposed.
- [ ] `/health` returns HTTP 200 with `ok: true` and all components true.
- [ ] `/dashboard` sign-in and sign-out work; eight-hour cookie behavior confirmed; unauthorized API calls return 401.
- [ ] Synthetic document upload/list/download/extract/delete passed; R2 object removal confirmed.
- [ ] Profile validation, pending/approved memory, manual opportunity, application, draft, and DOCX export checks passed; no auto-contact observed.
- [ ] Provider diagnostics and budget behavior reviewed; Workers AI primary tested on your account if relying on it.
- [ ] Optional paths enabled only after their own live tests passed on your own account/chat/address/phone.
- [ ] Encrypted state backup exported; restore rehearsal completed on synthetic/disposable state; passphrase stored separately.
- [ ] Separate document backup stored outside Cloudflare; retention defaults/limits reviewed.
- [ ] First scheduled runs inspected after enabling `AGENT_ENABLED=true`; no unintended employer/client contact or spend.
- [ ] Cloudflare and provider limits/billing reviewed; rollback version and shutdown plan recorded.
- [ ] Known limitations acknowledged in section 14; no claim of production certification from local tests alone.

Sign-off: ______________________________  Date: ______________  Worker version: ______________

## 14. Known limitations and non-goals

- This project is single-owner and assumes one operator. It is not a multi-tenant SaaS product.
- No OCR: scanned/image-only PDFs cannot be converted into text by the built-in extraction path.
- No automated portal connectors for Bdjobs, LinkedIn, Facebook, or other portals unless separately reviewed and implemented. Only owner-entered listings and approved public RSS/Atom feeds are supported.
- No inbound email reply ingestion, voice calls, contact-center integrations, or external alerting beyond configured owner notification channels.
- No automatic employer/client outreach, application submission, offer acceptance, contract signature, or binding commitment. All outbound messages require explicit owner action where implemented.
- AI providers, channel providers, and quota policies can change. The default Cloudflare model identifier and provider limits must be rechecked before upgrades. App-side caps and estimates are not provider billing statements.
- Local tests and local simulators do not prove Cloudflare bindings, migrations, provider response formats, quotas, channel delivery, cron behavior, or restore correctness. Verify encrypted backup and restore on the actual plan before relying on them; cryptographic work and large payloads may exceed the Workers Free 10 ms CPU limit.
- Encrypted state backups exclude R2 document bytes and metadata, jobs, runs, audit events, usage, provider health, rate limits, login attempts, and Telegram dedup state. Keep separate backups and plan restoration accordingly.
- The bounded audit trail is operational metadata, not a tamper-proof compliance log. The job queue and retention pruning are owner-triggered, not autonomous guarantees.
- Cloudflare and third-party costs are your responsibility. Verify current limits, prices, terms, consent requirements, and data-processing terms in your own accounts.

## Appendix A. Command quick reference

```bash
# Local setup and checks (from project root)
npm ci
cp .dev.vars.example .dev.vars
# Edit .dev.vars locally: unique ADMIN_TOKEN; keep paid/provider flags false
npm run verify                 # run twice; must pass twice before deployment
npm run dev                    # local Worker; open http://localhost:8787/dashboard

# Cloudflare baseline
npx wrangler login
npx wrangler whoami
npx wrangler r2 bucket create sakib-personal-agent-assets
npm run verify                 # run twice after final local review
npm run deploy                 # deploy wrangler.jsonc baseline

# Required secret
npx wrangler secret put ADMIN_TOKEN

# Optional secrets (set only for paths you intend to configure)
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put WHATSAPP_ACCESS_TOKEN
npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
npx wrangler secret put WHATSAPP_RECIPIENT_PHONE
npx wrangler secret put FREE_FALLBACK_A_API_KEY
npx wrangler secret put FREE_FALLBACK_B_API_KEY
npx wrangler secret put PAID_PROVIDER_API_KEY

# After editing wrangler.jsonc (for example PUBLIC_JOB_FEEDS or AGENT_ENABLED)
npm run verify                 # twice if code/config changed
npm run deploy

# Inspect deployment health with placeholders set locally
curl -sS "$WORKER_URL/health"
curl -sS -H "Authorization: Bearer $ADMIN_TOKEN" "$WORKER_URL/api/diagnostics"
```

## Appendix B. API map for deployment and operations

All routes except `/health`, `/api/session`, and the secret-protected Telegram webhook require authentication when `REQUIRE_AUTH=true`; browser mutations are same-origin checked. Use HTTPS in production.

| Area | Routes |
|---|---|
| Health and session | `GET /health`; `POST /api/session`; `DELETE /api/session` |
| Telegram | `POST /api/telegram/webhook` (requires secret header) |
| Profile and memory | `GET/PUT /api/profile`; `GET/POST/PATCH /api/memory`; `POST /api/profile/analyze` |
| Documents | `GET/POST /api/documents`; `GET /api/documents/{id}/download`; `POST /api/documents/{id}/extract`; `DELETE /api/documents/{id}`; `POST /api/documents/export-docx` |
| Opportunities and applications | `GET/POST/PATCH /api/opportunities`; `GET/POST/PATCH /api/applications`; `POST /api/applications/draft` |
| Proposals and portfolio | `POST /api/proposals/draft`; `POST /api/portfolio/draft` |
| Communications and policy | `GET/POST /api/communications`; `POST /api/communications/{id}/send`; `POST /api/negotiation/evaluate`; `GET/POST /api/services`; `GET/PUT /api/policy` |
| Agent and jobs | `POST /api/agent/run`; `GET/POST /api/jobs`; `POST /api/jobs/{id}/run`; `DELETE /api/jobs/{id}` |
| Retention and maintenance | `GET/PUT /api/retention`; `POST /api/maintenance/prune` |
| Encrypted backup | `POST /api/backup/export`; `POST /api/backup/restore` |
| Diagnostics and export | `GET /api/usage`; `GET /api/runs`; `GET /api/audit`; `GET /api/diagnostics`; `GET /api/data/export`; `DELETE /api/data` |

## Appendix C. Reference documents and external links

Project documents:

- `README.md` - project overview and quick commands
- `USER_MANUAL.md` - owner operating manual, including visual setup and optional-path diagrams
- `ARCHITECTURE.md` - module responsibilities, invariants, provider routing, and maintenance contracts
- `CONNECTOR_POLICY.md` - allowed intake paths, stop conditions, and connector governance
- `WORK_NEEDED.md` and `WORK_DONE.md` - project progress and verification records

Official references (verify current content; values and versions change):

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Workers AI models: https://developers.cloudflare.com/workers-ai/models/
- Cloudflare Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Cloudflare Durable Objects: https://developers.cloudflare.com/durable-objects/
- Telegram Bot API: https://core.telegram.org/bots/api
- Resend documentation: https://resend.com/docs
- WhatsApp Cloud API: https://developers.facebook.com/docs/whatsapp/cloud-api
- Meta Graph API version schedule: https://developers.facebook.com/docs/graph-api/changelog/versions/

**End of guide.** Keep this document, `USER_MANUAL.md`, and `Personal-Agent-Deployment-Manual.pdf` together with the deployment record and signed checklist.
