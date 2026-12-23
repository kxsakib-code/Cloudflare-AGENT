# Personal Agent - User Manual

This guide is for the owner of the standalone Personal Agent. It does not configure, deploy, or modify FUGLU COLLECTION. The dashboard is designed for a phone browser; initial setup and deployment are easiest from a computer.

For first deployment, follow the printable [Complete Deployment Guide PDF](Personal-Agent-Deployment-Manual.pdf), generated from [DEPLOYMENT.md](DEPLOYMENT.md). The Markdown guide is the source of truth and includes the longer configuration reference, backup/restore runbook, troubleshooting, and API details. Use this manual for normal use and system boundaries.

## 1. What the agent does (and does not do)

It stores your profile, approved memories, private documents, opportunities, applications, drafts, and run history. It can review configured public RSS/Atom feeds, accept listings you enter yourself, score opportunities, create application material drafts, and talk with you through an owner-only Telegram webhook; Telegram/WhatsApp can also send owner notifications. It does not automatically submit applications, contact employers from Telegram, accept offers, sign terms, scrape gated portals, bypass MFA/CAPTCHA, or guarantee employment. Treat all generated facts and drafts as suggestions to verify.

## 2. System at a glance

```mermaid
flowchart LR
  U[You: phone or computer] -->|HTTPS, sign-in| D[Private dashboard]
  D --> W[Cloudflare Worker API]
  W --> S[(Durable Object: profile, memory, pipeline)]
  W --> R[(Private R2: CVs and files)]
  W --> CF[Workers AI]
  CF -->|quota/error| A[Fallback A]
  A -->|quota/error| B[Fallback B]
  B -->|only if enabled and within budget| P[Paid provider]
  W --> N[Telegram / WhatsApp owner notifications]
  U -->|Private Telegram chat| T[Telegram bot webhook]
  T -->|Secret + chat allowlist| W
  C[Scheduled triggers] --> W
  F[Approved public feeds] --> C
```

Fallbacks are optional and must be separately configured. A free-tier provider is not guaranteed free forever or compatible with this adapter. The project does not automatically discover free endpoints. The primary model identifier should be checked against Cloudflare’s [current Workers AI model catalog](https://developers.cloudflare.com/workers-ai/models/) before upgrades. Before sending profile/CV information to any provider, check its data handling and configure only providers you trust.

### Complete setup roadmap (visual)

Read top to bottom. **Blue** = local/developer work, **amber** = decision gate, **green** = Cloudflare production, **purple** = optional configuration, **red** = stop/fix path. Do not pass a gate until its check succeeds on your own machine or account.

```mermaid
flowchart TD
    S0["Stage 0 - Prepare<br/>Node.js 22.19+ and npm installed<br/>open the project folder"] --> S1["Stage 1 - Install<br/>npm ci<br/>copy .dev.vars.example to .dev.vars"]
    S1 --> S2["Stage 2 - Configure locally<br/>set a unique ADMIN_TOKEN in .dev.vars<br/>keep provider and paid flags false"]
    S2 --> S3["Stage 3 - Verify locally<br/>npm run verify twice<br/>npm run dev"]
    S3 --> S4{"Local verification and first-run<br/>smoke tests pass?"}
    S4 -->|No| FIX["Fix locally; do not deploy<br/>read errors without pasting secrets"]
    FIX --> S3
    S4 -->|Yes| P1["Stage 4 - Prepare Cloudflare<br/>npx wrangler login, then whoami<br/>create R2 bucket sakib-personal-agent-assets"]
    P1 --> P2["Stage 5 - Deploy safe baseline<br/>review non-secret vars in wrangler.jsonc<br/>npm run deploy"]
    P2 --> P3["Stage 6 - Add required secret and verify<br/>npx wrangler secret put ADMIN_TOKEN<br/>open /health, then /dashboard and sign in"]
    P3 --> P4{"Health, sign-in, R2 and storage<br/>smoke tests pass?"}
    P4 -->|No| STOP["Stop and diagnose or roll back<br/>keep AGENT_ENABLED=false<br/>do not enable automation"]
    STOP --> P3
    P4 -->|Yes| O1["Stage 7 - Configure optional paths one at a time<br/>Telegram chat / email send / public feeds / AI fallbacks"]
    O1 --> O2["Stage 8 - Smoke-test only enabled paths<br/>use your own test chat, address and account"]
    O2 --> P5{"Every enabled path passed?"}
    P5 -->|No| O1
    P5 -->|Yes| P6["Stage 9 - Enable scheduled work<br/>set AGENT_ENABLED=true in wrangler.jsonc<br/>npm run deploy"]
    P6 --> P7["Stage 10 - Operate and maintain<br/>review -> draft -> verify -> send or apply manually<br/>backup before risky changes; monitor billing"]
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

**Blue** = local machine only, **green** = committed non-secret configuration, **purple** = Cloudflare Worker secrets, **amber** = the running Worker and the services it uses.

```mermaid
flowchart TB
    WORKER["Personal Agent Worker<br/>authentication, routes and rate limits"]
    subgraph CHANNELS[Configuration channels]
        DV[".dev.vars - local only, never commit<br/>ADMIN_TOKEN for local sign-in<br/>optional provider and channel test values"]
        RC["wrangler.jsonc vars - committed, non-secret<br/>REQUIRE_AUTH=true<br/>AGENT_ENABLED=false until live tests pass<br/>PUBLIC_JOB_FEEDS, provider flags, request and cost caps<br/>salary/project guardrails and timezone"]
        SEC["Cloudflare Worker secrets - never commit<br/>set with: npx wrangler secret put NAME<br/>ADMIN_TOKEN required<br/>TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_WEBHOOK_SECRET<br/>RESEND_API_KEY and optional WhatsApp tokens<br/>optional fallback provider API keys"]
    end
    DV -.->|"npm run dev only"| WORKER
    RC --> WORKER
    SEC --> WORKER
    WORKER --> STATE[("Durable Object<br/>profile, memory, pipeline, backups")]
    WORKER --> FILES[("Private R2<br/>CVs and uploaded documents")]
    WORKER --> AI["Workers AI first<br/>optional fallback providers"]
    WORKER --> OUT["Owner notifications<br/>Telegram / WhatsApp / email"]
    classDef local fill:#e3f2fd,stroke:#1565c0,color:#0d1b2a;
    classDef repo fill:#e8f5e9,stroke:#2e7d32,color:#1b3a1f;
    classDef secret fill:#f3e8ff,stroke:#6a1b9a,color:#2d1238;
    classDef core fill:#fff8e1,stroke:#ef6c00,color:#3e2723;
    class DV local;
    class RC repo;
    class SEC secret;
    class WORKER,STATE,FILES,AI,OUT core;
```

Rules for the three channels:

- `.dev.vars` is for local development only. Never commit it, and do not reuse its local admin token in production.
- `wrangler.jsonc` holds non-secret settings and safe defaults. Keep `AGENT_ENABLED` and `PAID_FAILOVER_ENABLED` false until the relevant live tests pass.
- Put every credential in a Cloudflare Worker secret with `npx wrangler secret put NAME`. Never paste secrets into chat, source files, issue reports, or browser storage.

### Optional paths: enable and test one at a time

Every optional path starts only after the baseline `/health`, sign-in, R2, and storage smoke tests pass. Keep the path disabled until its own test passes on your own account, chat, or address.

```mermaid
flowchart TD
    BASE["Working baseline<br/>ADMIN_TOKEN, /health, dashboard, R2"] --> PICK{"Which optional path?"}
    PICK -->|Telegram chat| TG["Create bot with BotFather<br/>send /start privately and get numeric chat ID<br/>set 3 secrets and register webhook"]
    PICK -->|Email sending| EM["Resend account and verified sender domain<br/>set RESEND_API_KEY and EMAIL_FROM<br/>set EMAIL_ENABLED=true"]
    PICK -->|Public job feeds| FEED["Check permission, terms and robots<br/>add 1-2 approved HTTPS feed URLs"]
    PICK -->|AI fallbacks| AI["Verify endpoint, model, quota and data terms<br/>set key, URL and enabled flag<br/>use low request and cost caps"]
    TG --> TEST["Smoke-test only on your own chat, address or account<br/>inspect diagnostics and logs without exposing secrets"]
    EM --> TEST
    FEED --> TEST
    AI --> TEST
    TEST --> GATE{"Passed on your account?"}
    GATE -->|No| OFF["Leave this path disabled<br/>fix it or keep it off; never paste secrets in chat"]
    OFF --> PICK
    GATE -->|Yes| NEXT["Keep only this path enabled<br/>re-run npm run verify twice if config or code changed<br/>deploy and repeat the live test"]
    NEXT --> MORE["Return to choose another optional path when ready"]
    MORE --> PICK
    classDef base fill:#e8f5e9,stroke:#2e7d32,color:#1b3a1f;
    classDef decision fill:#fff8e1,stroke:#f9a825,color:#3e2723;
    classDef option fill:#f3e8ff,stroke:#6a1b9a,color:#2d1238;
    classDef stop fill:#ffebee,stroke:#c62828,color:#4a1515;
    classDef done fill:#e3f2fd,stroke:#1565c0,color:#0d1b2a;
    class BASE base;
    class PICK,GATE decision;
    class TG,EM,FEED,AI,NEXT,MORE option;
    class OFF stop;
    class TEST done;
```

### Command order at a glance

```bash
# 1. Local setup and checks (run from the project root)
npm ci
cp .dev.vars.example .dev.vars      # edit: unique ADMIN_TOKEN; keep provider and paid flags false
npm run verify                      # run twice; fix any failure before deploying
npm run dev                         # open http://localhost:8787/dashboard

# 2. Production baseline (only after local checks and smoke tests pass)
npx wrangler login
npx wrangler whoami
npx wrangler r2 bucket create sakib-personal-agent-assets
npm run deploy                      # creates the Worker and Durable Object migration
npx wrangler secret put ADMIN_TOKEN # paste a long random secret at the prompt
# open https://<worker-host>/health, then https://<worker-host>/dashboard

# 3. Enable scheduled work only after live smoke tests pass
# edit wrangler.jsonc: change AGENT_ENABLED from "false" to "true"
npm run deploy
```

Full details for each stage are in sections 3–8; backup, rollback, and shutdown are in section 10 and `DEPLOYMENT.md`.

## 3. Local setup and safe first test

Prerequisites: Node.js 22.19 or newer and npm. From the project directory:

```bash
npm ci
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` locally. Set a long, unique `ADMIN_TOKEN` (at least 32 random characters is a practical target) and keep paid failover disabled. `npm run dev` uses `wrangler.local.jsonc`, which deliberately omits the Workers AI binding so the dashboard and local state can run without Cloudflare authentication or AI charges. AI draft calls use a configured trusted OpenAI-compatible fallback A/B, or the deterministic unavailable response when none is configured. To test actual Workers AI, deploy to your own Cloudflare account and follow the live checks; that uses your account quota. Use synthetic profile data for provider tests and do not send your CV to an endpoint until you trust its data handling. Do not paste secrets into chat, commit them, or reuse production values for local development. `.dev.vars` is git-ignored.

Run the complete local preflight twice, then start the local Worker:

```bash
npm run verify
npm run verify
npm run dev
```

`npm run verify` runs Vitest, TypeScript, a production Wrangler bundle dry-run, the production dependency audit, and `git diff --check`. Record both outcomes in `WORK_DONE.md`. Two clean local passes establish repeatability, not live Cloudflare/provider/notification or backup-restore correctness.

Open `http://localhost:8787/dashboard`, sign in, load the profile, and check that it is correct before uploading a CV. Upload a CV under Private documents, select its document ID, and use “Extract text for review”. Scanned/image-only PDFs do not currently receive OCR. Check the extracted text yourself before asking for profile suggestions. The suggestions are not saved into the profile automatically.

Then try, in this order: add a pending memory; manually add a public job listing; inspect its score/flags; create an application record; generate email/cover-letter drafts; inspect provider diagnostics; sign out and verify the session is gone. Use test/synthetic data first. Local Durable Object and R2 behavior may differ from production; complete live checks below before relying on it.

## 4. Cloudflare deployment, step by step

1. Create/sign in to the Cloudflare account you intend to own this service. Review current Workers, Workers AI, Durable Objects, and R2 plan limits and charges. This software cannot promise zero cost: quotas and prices can change, and external providers may charge.
2. From the project directory, run `npx wrangler login` and follow the browser authorization flow yourself. Check `npx wrangler whoami` and confirm the expected account.
3. Create the R2 bucket named exactly as `wrangler.jsonc` specifies:

   ```bash
   npx wrangler r2 bucket create sakib-personal-agent-assets
   ```

4. Deploy the safe baseline with `npm run deploy`. Keep `AGENT_ENABLED=false` and paid fallback disabled for now. Wrangler creates the declared SQLite Durable Object migration when deploying the first version. Do not edit migration history or rename the class casually; consult the architecture guide first.
5. Create a strong random admin secret and configure it without putting it in Git:

   ```bash
   npx wrangler secret put ADMIN_TOKEN
   ```

   Set the same value in your password manager. Cloudflare cannot show it back later. If lost, set a new one with the same command.
6. Open `https://sakib-personal-agent.<your-subdomain>.workers.dev/health`. Expect JSON with `ok: true`, a responding Durable Object, and authentication configured. Open `/dashboard`, sign in, and immediately complete the live smoke tests in section 8.
7. Configure permitted RSS/Atom feed URLs in `PUBLIC_JOB_FEEDS` (Worker variable; comma-separated HTTPS URLs). Add only feeds whose owners permit this access and use. Start with one or two feeds.
8. Configure provider endpoint/model variables and set the relevant `*_ENABLED` flag only after verifying provider compatibility, quota, and data terms. Set each corresponding API key using `npx wrangler secret put ...`. Leave paid failover off unless you intentionally accept the costs; set a low daily limit first.
9. Configure the primary owner communication path: create a Telegram bot with BotFather, send it `/start` from your private account, and obtain your numeric private chat ID using Telegram's Bot API `getUpdates` response before setting a webhook. Set three Worker secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and a separate random `TELEGRAM_WEBHOOK_SECRET` made from 1-256 letters, digits, `_`, or `-`. Then register the webhook once (replace placeholders locally; never commit this command or its values):

   ```bash
   curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
     -d "url=https://<worker-host>/api/telegram/webhook" \
     -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
   ```

   Send `/help` to test, then `/career your question`, `/outsourcing your task`, or `/portfolio your project`. Plain messages use career/profile context. Only the configured chat is accepted; webhook requests require Telegram's secret header and duplicate updates are ignored. Each turn uses your profile and approved memory, but raw Telegram conversation text is not retained as chat history; add durable facts through dashboard memory and approve them. Telegram chat is for talking with your agent, not for silently contacting employers: it does not send third-party messages or accept terms. The dashboard remains the fallback. WhatsApp is currently outbound notification-only.
10. Optional employer email: create a Resend account, verify a sender domain, and create a sending-only API key. Set `RESEND_API_KEY` with `npx wrangler secret put RESEND_API_KEY`; set `EMAIL_FROM` to an address on the verified domain and `EMAIL_ENABLED=true` in `wrangler.jsonc` vars, then redeploy. In the dashboard, save an email draft, add up to three uploaded document IDs if needed, verify the recipient/content/attachments, and explicitly press **Approve and send**. Sending is not tested until you send a controlled message to an address you own. The adapter uses Resend's HTTPS email API and a stable idempotency key; this still sends personal data and attachments to Resend.
11. Optional WhatsApp notifications: configure the Business access token, phone-number ID, and your recipient. Test only to your own account. Telegram token/webhook secret, Resend key, and WhatsApp access token are secrets; set them through Wrangler secret commands.
12. Check Cloudflare logs, Workers AI usage, R2, and account billing after the first day. Keep a protected data export outside Cloudflare before upgrades or risky changes.

### Secret checklist (production)

Required for sign-in: `ADMIN_TOKEN`.

For two-way Telegram: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and `TELEGRAM_WEBHOOK_SECRET`.

For reviewed outbound email: `RESEND_API_KEY`; also set the non-secret `EMAIL_FROM` and `EMAIL_ENABLED=true` only after Resend sender-domain verification.

Optional: `FREE_FALLBACK_A_API_KEY`, `FREE_FALLBACK_B_API_KEY`, `PAID_PROVIDER_API_KEY` (only if those providers are deliberately enabled), plus WhatsApp credentials if you choose its outbound notifications. Workers AI itself uses the Cloudflare binding and does not need an API key.

For Cloudflare Git builds, connect the repository to Workers Builds, use the repository root containing `wrangler.jsonc`, and leave Wrangler's configuration as the source of truth. Add the secrets above in the Worker's Settings > Variables and Secrets before the first production test. Keep `AGENT_ENABLED`, `EMAIL_ENABLED`, and `PAID_FAILOVER_ENABLED` false until each live path is tested. A Git build/deploy is not successful merely because the build command exits zero; verify `/health`, dashboard sign-in, the Telegram webhook, email to your own test address, R2 upload/download/delete, and provider failover from the deployed URL.

## 5. Configuration reference

Deployment and recovery features added since this manual was first written are documented in [DEPLOYMENT.md](DEPLOYMENT.md): retention/prune API, encrypted backup/restore API, and owner-triggered resumable jobs. Read the backup exclusions before relying on recovery: R2 document files, job queue, run history, audit history, and secrets are not in encrypted state backups. Confirm the actual Workers CPU tier supports a test backup/restore; Workers Free has a 10 ms CPU limit.

Cloudflare limits verified against the official documentation on 2026-12-23: Workers Free lists 100,000 requests/day and 10 ms CPU per HTTP/Cron invocation; new Durable Objects on Free must use SQLite; Workers AI lists 10,000 neurons/day free; Workers Paid starts at a $5/month account minimum. These figures are not a cost guarantee: account-specific limits, R2 usage, provider charges, and product terms must be checked in your account before deployment. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), and [Durable Objects pricing/availability](https://developers.cloudflare.com/durable-objects/platform/pricing/).

Non-secret settings live in `wrangler.jsonc` under `vars`; secret values belong in Cloudflare secrets. `.dev.vars.example` is the local template. Relevant settings:

| Setting | Purpose | Safe initial setting |
|---|---|---|
| `REQUIRE_AUTH` | Protects all API routes | `true` |
| `AGENT_ENABLED` | Enables scheduled work | `false` until live smoke tests pass, then `true` if desired |
| `PUBLIC_JOB_FEEDS` | Approved RSS/Atom feed URLs | Empty until reviewed |
| `FREE_FALLBACK_A/B_ENABLED` | Enables optional generic provider slots | `false` until tested |
| `PAID_FAILOVER_ENABLED` | Allows paid provider use | `false` unless explicitly budgeted |
| `PAID_DAILY_COST_LIMIT_USD` | Estimated daily paid spend ceiling | Keep low; estimate is not provider billing data |
| `FREE_FALLBACK_A_DAILY_REQUEST_LIMIT` / `FREE_FALLBACK_B_DAILY_REQUEST_LIMIT` | App-side request reservation ceiling for each generic fallback | Defaults to 10/day per slot; set below the verified provider account quota |
| `PAID_PROVIDER_DAILY_REQUEST_LIMIT` | App-side call ceiling for the optional paid endpoint | Defaults to 20/day and is also guarded by estimated daily cost |
| `CLOUDFLARE_DAILY_NEURON_LIMIT` | Local conservative daily estimate limit | Review against current account quota |
| `CLOUDFLARE_SWITCH_THRESHOLD` | Start fallback before estimated limit | Lower than daily limit |
| `DEFAULT_TIMEZONE` | Follow-up date and local scheduling interpretation | `Asia/Dhaka` |
| `MIN_MONTHLY_SALARY_BDT` / `MAX_MONTHLY_SALARY_BDT` | Negotiation/profile guardrails | `50000` / `150000` per owner’s stated preference |
| `MIN_PROJECT_VALUE_BDT` | Short-project minimum | `50000` |

The Worker applies a server-side shared owner rate limit: up to 10 expensive generation/send/extraction actions per 15 minutes and 120 other mutations per minute. A 429 response includes `Retry-After`; do not try to bypass it by rotating clients. Provider fallback request counters reserve a call before attempting it and reset at UTC midnight; failed attempts count conservatively. These app-side caps do not discover or guarantee a provider’s exact quota.

Wrangler cron expressions are UTC. The current `0 2`, `0 8`, `0 14` schedule corresponds to 08:00, 14:00, and 20:00 Bangladesh time (UTC+6); the 20:00 run reviews outsourcing leads, while the other two review career opportunities. Check timezone requirements if changing it. Schedules invoke the Worker without dashboard visits. Disable scheduled work with `AGENT_ENABLED=false` if you need to pause it. A successful model run marks its selected opportunities reviewed per workflow mode; failed/no-provider runs leave them pending for retry.

## 6. Regular workflow

```mermaid
flowchart TD
  A[Check profile and approved memory] --> B[Review feed results or manually enter listing]
  B --> C[Inspect quality flags and score]
  C --> D{Worth pursuing?}
  D -->|No| E[Archive or leave for later]
  D -->|Yes| F[Track application]
  F --> G[Generate draft materials]
  G --> H[Verify every claim, attachment, recipient, and terms]
  H --> I[Send or apply yourself; record result]
  I --> J[Update stage and next follow-up]
  J --> K[Review owner notification]
```

For an application, generate the email and cover-letter draft from a tracked opportunity, check the facts-used and CV recommendations, then export the reviewed material to DOCX. Upload/download your CV separately; the system does not automatically alter your original CV or attach files to email. Uploading a same-name document in the same category creates a new numbered version and preserves the previous object until you explicitly delete it. For a listing from LinkedIn, Bdjobs, Facebook, or another portal without an approved integration, open the portal yourself and add only the information you are permitted to store. The manual intake form does not fetch the page. Avoid copying private group/member data unnecessarily.

Update an opportunity’s status from the ID shown in the list: shortlist it, record an application/interview/outcome, or archive it. An archived/rejected/won item may be pruned automatically if the 500-record capacity is reached; export first if you need its history.

For an outsourcing lead, enter the opportunity, select its ID, and choose “Draft proposal / statement of work”. Review each field, all warnings, price/currency, dates, and assumptions. The DOCX button asks you to confirm review, but that confirmation is not legal approval and does not send the proposal. Share it yourself only after checking client requirements and contractual risk.

To make a case study, first ensure the project is listed in the profile portfolio (this is an approved fact set), enter the exact project name, and use “Draft case study”. Check all claims and the “unknowns to confirm” list; export to DOCX only after verification. The known FUGLU portfolio entry is external context only—this agent does not read or modify the FUGLU project.

Keep memories factual and narrowly scoped. New entries are pending until approved. Do not approve guesses or sensitive details you do not want included in future model prompts. Review profile and memory periodically; delete outdated items.

## 7. Communication and negotiation safety

AI outputs are drafts, not authority. Verify employer, role, facts, salary, currency, dates, deliverables, and attachments. A send action is explicit and irreversible. Before any job application or business message, inspect the recipient and full text. The application does not auto-submit applications or accept offers. Continue all negotiation yourself; use the policy check as a warning aid, and personally confirm any commitment, contract, or signature. Do not rely on generated legal, tax, or financial advice.

## 8. Live smoke-test checklist (use a test record first)

- `/health` returns `ok: true` only when the Durable Object responds and `ADMIN_TOKEN` exists; `/dashboard` opens over HTTPS.
- Correct `ADMIN_TOKEN` signs in; wrong token is rejected; repeated wrong attempts are throttled; sign-out removes access.
- Trigger expensive drafts repeatedly in local testing and verify API rate limits return 429 with a retry hint; do not use this test to deliberately consume real provider quota.
- Upload a harmless test file, list/download it, extract if supported, then delete it. Confirm the object disappears from R2 and metadata.
- Add a synthetic profile fact and pending memory; verify unapproved memory is excluded from agent context; approve only after review.
- Add one synthetic opportunity and confirm duplicate URL behavior and quality flags.
- Generate a draft, inspect it, and confirm no application or employer message is sent automatically.
- Run the agent against a trusted provider; then deliberately configure a safe invalid test endpoint to confirm fallback and diagnostics (never test with a real paid credential or real recipient in a failure exercise).
- Send a notification only to your own test chat/phone. Confirm provider consent/template rules and delivery.
- Wait for or manually invoke the scheduled handler through Cloudflare tooling; confirm it creates no outbound employer contact and an empty feed run skips the model call.
- Export test data. Test deletion only with synthetic data and verify R2 objects are removed.
- Inspect Cloudflare logs and billing after tests. Re-enable only the providers, feeds, cron, and channels you intend to use.

## 9. Troubleshooting

| Symptom | Check | Safe next action |
|---|---|---|
| 401 / sign-in fails | `ADMIN_TOKEN` is set in Worker secrets; correct Worker/account; browser HTTPS | Reset secret with Wrangler, sign out, retry; wait for throttle after repeated failures |
| 403 on browser mutation | Request came from same origin; use the dashboard URL, not a cross-origin embedded page | Open the Worker dashboard directly |
| 404 / missing binding at startup | R2 bucket name, Durable Object binding/class, migration in Wrangler config | Compare deployed config with `wrangler.jsonc`; do not rewrite migration history |
| Resume extraction empty | PDF may be scanned/image-only or unsupported/complex | Use a text-selectable PDF or DOCX/TXT; verify any converted text locally; OCR is not included |
| No opportunities | Feed variable empty, URL blocked, invalid RSS/Atom, feed has no new entries | Inspect run history and Worker logs; manually add a permitted listing |
| 429 rate limited | Recent sign-in failures or too many owner actions | Wait for `Retry-After`, then retry once; repeated attempts will extend provider workload, not clear the limit |
| AI unavailable | Provider key, base URL/model, enabled flag, quota, timeout, circuit breaker | Check diagnostics; test one provider at a time; avoid enabling paid fallback as a blind fix |
| Telegram/WhatsApp not delivered | Owner recipient, credentials, provider permissions, token expiry/version | Send a test to yourself; rotate secret if exposed; check provider dashboard |
| Cron appears inactive | Worker deployed; trigger UTC time; `AGENT_ENABLED`; Cloudflare account limits | Check scheduled-trigger logs and convert UTC to Dhaka time |
| Scheduled agent run failed | Run history and provider diagnostics; owner notification channel configuration | Check the generic failure record, provider quota/key, and channel credentials; do not paste raw logs or secrets |
| Unexpected cost/quota | Dashboard diagnostics are estimates, not billing truth | Disable paid fallback and cron, inspect provider/account usage, then reconfigure conservatively |
| Lost or corrupted records | Check export; inspect deployment/migration history | Stop writes, preserve current export, then follow a reviewed recovery plan; do not reset storage casually |

Never paste credentials, full CV content, private employer messages, or raw production logs into public issues or AI chats. Redact names, contacts, tokens, and URLs with signed query parameters before sharing diagnostics.

## 10. Backup, update, rollback, and shutdown

Use the authenticated data export before a migration or deletion test. It includes metadata and state (profile, memory, pipelines, drafts/records, usage, provider health, audit events, and run history) but **not the binary contents of uploaded R2 documents**; download and protect those separately if needed. Store exports encrypted in a location you control, restrict access, and set a deletion date. Encrypted state backup/restore is available through `POST /api/backup/export` and `POST /api/backup/restore` with an owner-supplied passphrase (AES-256-GCM + PBKDF2-SHA256); it covers profile, memory, opportunities, applications, communications, services, policy, and retention policy, but excludes R2 document bytes/metadata, jobs, runs, audit, usage, provider health, and rate-limit/dedup windows. See `DEPLOYMENT.md` for the full backup, restore, retention-prune, and rollback procedure. Do not claim recovery readiness until restore is rehearsed on your account. For updates, run all local CI checks, review migration changes, deploy, then smoke-test auth/storage/provider behavior. Roll back Worker code using Cloudflare Versions and Deployments, but never assume this reverses Durable Object data migrations.

To pause: set `AGENT_ENABLED=false` and/or remove cron triggers in configuration, deploy, and disable paid fallback. To stop: export if desired, disable triggers, delete R2 objects and agent records deliberately, and remove provider credentials from Cloudflare. Data deletion is irreversible.

## 11. Known limits

The project currently lacks OCR, portal-specific integrations, inbound email/reply processing, voice calls, and external alerts. Encrypted state backup/restore, owner-triggered retention pruning, and a bounded resumable agent-job queue exist locally but are unverified on your account and exclude R2 document bytes. The internal audit trail is bounded operational metadata, not a full compliance or tamper-proof audit. Exact external free quotas are not enforced as known numbers; fallback provider accounts vary. Cloudflare deployment, real provider behavior, account-specific quotas/costs, access policy, and security review must be verified on the target account. Passing local tests is not production certification.
