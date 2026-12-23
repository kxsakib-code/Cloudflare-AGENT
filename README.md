# Sakib Personal Career and Outsourcing Agent

Start with the [User Manual](USER_MANUAL.md) for operation. For deployment, follow the printable [Complete Deployment Guide](Personal-Agent-Deployment-Manual.pdf) or its Markdown source [DEPLOYMENT.md](DEPLOYMENT.md); rebuild the PDF after editing the source with `npm run manual:pdf`. See [Architecture](ARCHITECTURE.md) before changing modules, storage, security, or provider routing, and [Connector Policy](CONNECTOR_POLICY.md) for intake governance.

Standalone Cloudflare Worker application for personal job-search, client-acquisition, AI-solution, and outsourcing-business support.

This is a separate project from FUGLU COLLECTION. It has its own Worker, configuration, secrets, storage, deployment, and Git repository. FUGLU is referenced only as an external portfolio case study and is not imported or modified by this project.

## What is included

- Cloudflare Worker API
- Durable Object memory/profile store
- Private R2 document storage for CVs, certificates, and portfolio files
- Cloudflare Workers AI primary provider
- Two configurable OpenAI-compatible fallback provider slots
- Configurable public RSS/Atom job-feed ingestion
- Optional paid provider fallback with an explicit enable flag
- Three scheduled runs per day
- Owner-only two-way Telegram chat and Telegram notification adapter
- Owner-approved Resend email sending with optional uploaded CV/certificate attachments
- WhatsApp Cloud API notification adapter
- Structured proposal / statement-of-work drafting and bounded DOCX export
- Truth-limited portfolio case-study drafts and owner-reviewed DOCX export
- Authenticated memory approval, document inspection, and application stage management in the phone dashboard
- Bounded privacy-safe operational audit events and a readiness health check
- Customer/job/client opportunity data types
- Career and outsourcing profile defaults
- Safe deterministic fallback responses
- Git-friendly configuration with no secrets committed

Scheduled automation is disabled by default. It does not scrape or automate portals that have not been connected through an approved API or an explicitly permitted browser workflow. Local checks do not constitute live production certification.

## Requirements

- Node.js 22.19+
- A Cloudflare account
- Wrangler CLI

## Install and run locally

```bash
npm install
cp .dev.vars.example .dev.vars
npm run verify
npm run dev
```

`npm run verify` is the one-command local release preflight: tests, TypeScript, production Wrangler bundle dry-run, production dependency audit, and whitespace checks. Run it twice before pushing. A successful preflight is not a live Cloudflare deployment test.

`npm run dev` uses `wrangler.local.jsonc` and does not bind remote Workers AI, so the dashboard and local Durable Object/R2 simulators can start without a Cloudflare login. AI drafts use a configured fallback provider or the deterministic unavailable response. `wrangler.jsonc` remains the production configuration and includes Workers AI; the normal `npm run deploy` command uses that production file.

Communication defaults: Telegram is the agent-to-owner chat (secret-protected webhook, configured private chat allowlist); the dashboard is the fallback. Resend is the optional reviewed outbound email adapter. Employer/client emails are never sent until the owner explicitly approves the saved draft in the dashboard. WhatsApp is currently outbound owner notifications only.

For a real Cloudflare deployment, create the private R2 bucket once:

```bash
npx wrangler r2 bucket create sakib-personal-agent-assets
```

The local API is available at `http://localhost:8787`.

The phone-friendly dashboard is available at `http://localhost:8787/dashboard` and, after deployment, at `/dashboard` on the Worker URL. Sign in with `ADMIN_TOKEN`; the dashboard receives an eight-hour signed, `HttpOnly`, `Secure`, `SameSite=Strict` session cookie. The dashboard does not persist the admin token in browser storage. API bearer authentication remains available for scripts and must be sent over HTTPS in production.

## API examples

Health check:

```bash
curl http://localhost:8787/health
```

Read profile:

```bash
curl http://localhost:8787/api/profile \
  -H 'Authorization: Bearer change-this-for-local-development'
```

Add a memory:

```bash
curl -X POST http://localhost:8787/api/memory \
  -H 'Authorization: Bearer change-this-for-local-development' \
  -H 'Content-Type: application/json' \
  -d '{"category":"career_preferences","content":"Prioritize Dhaka and remote international opportunities."}'
```

Track an opportunity and create an application draft:

```bash
curl -X POST http://localhost:8787/api/applications \
  -H 'Authorization: Bearer change-this-for-local-development' \
  -H 'Content-Type: application/json' \
  -d '{"opportunityId":"OPPORTUNITY_ID"}'
```

Listings from portals without an approved integration can be entered in the dashboard under Opportunities. This user-assisted intake records a listing and link only; it does not scrape gated pages or send messages.

```bash
curl -X POST http://localhost:8787/api/applications/draft \
  -H 'Authorization: Bearer change-this-for-local-development' \
  -H 'Content-Type: application/json' \
  -d '{"opportunityId":"OPPORTUNITY_ID"}'
```

Upload a private resume or certificate:

```bash
curl -X POST http://localhost:8787/api/documents \
  -H 'Authorization: Bearer change-this-for-local-development' \
  -F 'category=resume' \
  -F 'file=@Resume.pdf'
```

Run the assistant:

```bash
curl -X POST http://localhost:8787/api/agent/run \
  -H 'Authorization: Bearer change-this-for-local-development' \
  -H 'Content-Type: application/json' \
  -d '{"mode":"career","instruction":"Find and rank suitable opportunities."}'
```

## Deploy

Authenticate once:

```bash
npx wrangler login
```

Add secrets without committing them:

```bash
npx wrangler secret put FREE_FALLBACK_A_API_KEY
npx wrangler secret put FREE_FALLBACK_B_API_KEY
npx wrangler secret put PAID_PROVIDER_API_KEY
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put WHATSAPP_ACCESS_TOKEN
npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
npx wrangler secret put ADMIN_TOKEN
```

Deploy:

```bash
npm run ci:check
npm run deploy
```

GitHub Actions runs tests, typecheck, production dependency audit, and Wrangler dry-run for pushes and pull requests to `main`. It does not deploy or require Cloudflare credentials. For rollback, use the Cloudflare Workers dashboard's Versions and Deployments view to restore the last known-good version, then check `/health` and sign-in. Do not roll back across an incompatible Durable Object storage migration without reviewing the migration first.

## Provider configuration

Cloudflare Workers AI is the primary provider through the `AI` binding. The router reserves a conservative estimated-neuron amount in the Durable Object before each call, switches away before the configured threshold, and also switches on quota, capacity, timeout, or provider errors. Actual neuron usage should be reconciled later when the provider exposes it.

Fallback slots are configured with Worker variables:

```text
FREE_FALLBACK_A_ENABLED=true
FREE_FALLBACK_A_BASE_URL=https://provider.example/v1
FREE_FALLBACK_A_MODEL=provider-free-model

FREE_FALLBACK_B_ENABLED=false
FREE_FALLBACK_B_BASE_URL=https://provider.example/v1
FREE_FALLBACK_B_MODEL=provider-free-model

PAID_FAILOVER_ENABLED=false
PAID_PROVIDER_BASE_URL=https://provider.example/v1
PAID_PROVIDER_MODEL=provider-paid-model
```

The two fallback slots are intentionally generic. They can be assigned to Gemini, FreeAI, OpenRouter, or another compatible provider without changing agent code.
For Gemini, use its OpenAI-compatible endpoint as the slot base URL and set the matching model/key in that slot. Do not set a separate `GEMINI_FREE_API_KEY`; the slot key is the one actually consumed by the router. Provider compatibility and free-tier quotas must be verified with the provider before production use.

WhatsApp's Graph API version is configurable with `WHATSAPP_GRAPH_API_VERSION`; the project default is `v27.0` based on Meta's published Graph API version list as checked 2026-12-23. Recheck the [Meta version schedule](https://developers.facebook.com/docs/graph-api/changelog/versions/) before upgrades.

## Scheduled work

The Worker has three UTC cron triggers, but `AGENT_ENABLED` defaults to `false`. After live smoke tests, deliberately set it to `true` if desired. The scheduled handler checks configured feeds first and skips the AI call when they return no new opportunities, reducing idle usage; when feeds return new items, it asks the model for a safe ranked plan. This is activity-sensitive feed processing, not full-market awareness. The schedule does not require dashboard visits.

The agent should later receive portal connectors one at a time. Each connector must have a clear permission model, rate limit, and test suite. CAPTCHA and MFA are stop conditions; the system must not bypass them.

To enable approved public feeds, set `PUBLIC_JOB_FEEDS` to a comma-separated list of RSS or Atom URLs in Wrangler variables. The connector only fetches HTTPS URLs, limits itself to five feeds, applies an eight-second timeout and 256 KiB body cap per feed, and parses at most 50 entries from each. Do not add a feed until its access rules permit your intended use.

## Current safety defaults

- Paid failover is disabled.
- Destructive business actions require a future approval workflow.
- Provider API keys are server-side secrets.
- No arbitrary browsing or mass outreach is implemented by default.
- The deterministic fallback never invents a job, client, salary, or employer response.
- Dashboard sessions expire after eight hours; cross-origin mutations are rejected.
- Authenticated data export and explicit full-data deletion are available from the dashboard.
- Uploaded documents can be downloaded through authenticated attachment-only URLs.
- Text extraction is user-triggered and capped (PDF up to 60 pages, 30,000 output characters; DOCX main XML capped at 2 MiB). Extracted content is returned for review and is not automatically persisted as memory. Scanned-image OCR is not included; a PDF with no selectable text is reported clearly instead of appearing to extract successfully.
- Outbound Telegram/WhatsApp sends transition through a durable `sending` claim to reduce duplicate sends.
- Short contract/client leads with an explicitly entered BDT value and duration are compared to the 50,000 BDT/14-day floor; unknown currency conversion is flagged for manual review, never guessed.

## Production deployment checklist

1. Create a dedicated Cloudflare account/project and R2 bucket; review the account's current Workers, Workers AI, Durable Objects, and R2 quotas/prices before enabling scheduled work or paid fallback.
2. Set strong random `ADMIN_TOKEN` and provider/messaging secrets with Wrangler secrets; never use `.dev.vars.example` values in production.
3. Set permitted feed URLs; empty feeds intentionally make scheduled runs no-op. Do not enable scraping or portal connectors without checking their current terms and APIs.
4. Run `npm test`, `npm run typecheck`, and `npx wrangler deploy --dry-run`, then deploy from a protected Git branch.
5. Complete live smoke tests in `USER_MANUAL.md`: session sign-in/out, upload/list/delete, export, deletion on test data, provider failure/fallback, cron invocation, and Telegram/WhatsApp delivery to a test recipient.
6. Configure Cloudflare Workers spending limits/alerts and check logs/usage after the first day. Paid AI fallback remains disabled unless explicitly enabled and capped.
7. Keep a tested backup/export outside the Worker before migrations or deletion tests. Store exports encrypted and delete them when no longer needed.

The repository currently passes local tests/typecheck/dry-run only. Production is not certified until the account-specific checklist above is completed. This project declares a SQLite-backed Durable Object, which Cloudflare currently makes available on Workers Free; the legacy key-value-backed Durable Object is not available for new free-plan namespaces. Cloudflare currently publishes Workers Free at 100,000 requests/day and 10 ms CPU per HTTP and Cron invocation; Workers Paid starts at a $5/month account minimum. Workers AI currently includes 10,000 neurons/day at no charge, with overage unavailable on Workers Free and charged on Workers Paid. The application switches at a conservative estimated 8,000 neurons, but its request estimate is not exact provider metering. PDF extraction can exceed the Free CPU allowance for complex files; validate with real resumes and budget for Workers Paid if this occurs. R2 storage/operations, any external API, and account-specific limits still need review. Verify current values for the target account before relying on a zero-cost deployment. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), and [Durable Object migration guidance](https://developers.cloudflare.com/changelog/post/2026-07-09-restrict-new-kv-backed-namespaces/).

## Remaining deployment work

Before relying on the system, complete the account-dependent checklist in `USER_MANUAL.md` and the runbook in `DEPLOYMENT.md`: configure credentials, register/test the Telegram webhook, review the current terms for each feed/provider, test model failover and owner notifications with your own accounts, confirm account limits/cost controls, and rehearse export/recovery. Reviewed outbound email is implemented but remains disabled until configured and tested; inbound WhatsApp/email and voice are not implemented. Encrypted state backup/restore and a bounded resumable agent-job queue are implemented locally; R2 document bytes are excluded from encrypted state backups and must be backed up separately. FUGLU remains only an external portfolio item.
