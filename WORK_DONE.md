# Personal Agent - Work Done

This log belongs only to the standalone personal-agent project. FUGLU COLLECTION remains separate.

## 2026-12-23 - Operator and AI-maintainer documentation

- Added `USER_MANUAL.md` with guided local setup, Cloudflare setup, configuration, normal workflow, owner-confirmation safety, live smoke tests, troubleshooting, data recovery caveats, and Mermaid workflow/system diagrams.
- Added `ARCHITECTURE.md` with trust boundaries, module responsibilities, provider and state contracts, security invariants, testing strategy, migration cautions, and an explicit workflow for future AI coding agents.
- Linked both guides from README and corrected the API example code-fence boundary.
- Changed the checked-in cron activation default to `AGENT_ENABLED=false`; the owner must enable scheduled runs deliberately after deployment smoke tests.
- Redacted raw provider exception strings from operational logs.
- Added actual streamed-body limits (including requests without `Content-Length`) and restricted generic model-provider endpoints to clean HTTPS URLs with a 1 MiB response cap.
- Added mode-specific career, outsourcing, and portfolio instructions with prompt-injection resistance language and non-action safeguards.
- Added a readiness health endpoint that checks the Durable Object and presence of the admin secret.
- Added a bounded 90-day/500-event operational audit trail with only method, internal path, status, and timestamp, plus an authenticated dashboard view and export inclusion.

## Verification after docs and safe-default change

- Verified in the production-readiness cycle below; the latest suite includes regressions for request caps and provider prompt/URL boundaries.

## 2026-12-23 - Foundation milestone

- Created an isolated Cloudflare Worker project under `personal-agent/`.
- Added `wrangler.jsonc` with Workers AI, Durable Object state, and three daily cron triggers.
- Added modular TypeScript source files for the Worker entry point, agent orchestration, providers, state, budget, notifications, and shared types.
- Added Cloudflare Workers AI as the primary provider.
- Added two configurable OpenAI-compatible fallback-provider slots.
- Added optional paid-provider failover behind `PAID_FAILOVER_ENABLED`.
- Added a Durable Object profile and memory store.
- Added conservative Cloudflare neuron-budget reservation before primary calls.
- Added Telegram and WhatsApp notification adapters.
- Added health, profile, memory, usage, and agent-run API routes.
- Added `.dev.vars.example`, `.gitignore`, README deployment instructions, and package scripts.
- Updated the default profile with the confirmed Bangladesh, international, career, consulting, and outsourcing scope.

## Verification

- `npm run typecheck` passed.
- `npx wrangler deploy --dry-run` passed.

## 2026-12-23 - Private document onboarding milestone

- Added a separate R2 bucket binding for private CV, certificate, portfolio, and other documents.
- Added authenticated document listing, upload, and deletion routes.
- Added file type and 10 MB size validation.
- Added document metadata in the Durable Object.
- Added a production default requiring the Worker admin token for non-health routes.
- Kept documents and profile state entirely inside the personal-agent project.

## Verification after document milestone

- `npm run typecheck` passed.
- `npx wrangler deploy --dry-run` passed with the Durable Object, R2, and Workers AI bindings.

## 2026-12-23 - Approved-memory milestone

- New memories now default to unapproved.
- Added memory editing and approval through the Durable Object.
- Agent context now includes approved memory only.
- Preserved source/category/timestamp metadata for future dashboard review.

## 2026-12-23 - Opportunity pipeline milestone

- Added opportunity and source types for jobs, contracts, clients, and outsourcing leads.
- Added normalized-URL duplicate detection in Durable Object storage.
- Added profile-based opportunity scoring.
- Added authenticated opportunity list and create routes.
- Kept portal-specific connectors outside the core so each can be reviewed and enabled independently.

## 2026-12-23 - Phone dashboard milestone

- Added a responsive `/dashboard` page that works from a phone browser.
- Added dashboard controls for agent runs, private document upload, pending memory creation, memory viewing, and opportunity viewing.
- Kept API authentication server-side with a bearer token.
- Did not add a second mobile application or mix the dashboard with FUGLU.

## 2026-12-23 - Regression test milestone

- Added an automated Vitest check for profile-based opportunity scoring.
- Typecheck and Cloudflare dry-run remain passing after the dashboard addition.

## 2026-12-23 - Profile intelligence milestone

- Added a resume-text analysis endpoint that returns a proposed profile without automatically changing approved profile data.
- Added JSON-shape validation for model profile proposals.
- Seeded the profile with resume-derived career tracks and technical skills.
- Kept contact, salary, identity, and negotiation values protected from automatic overwrite.

## 2026-12-23 - Public-feed discovery milestone

- Added an isolated RSS/Atom parser and configurable public-feed connector.
- Added URL protocol validation and source error isolation.
- Connected scheduled runs to discover and persist feed opportunities.
- Reused the existing scoring and duplicate-detection pipeline.

## Verification after public-feed milestone

- `npm test` passed with 2 tests.
- `npm run typecheck` passed.
- `npx wrangler deploy --dry-run` passed with all current bindings.
- `wrangler whoami` confirmed that this environment is not authenticated to a Cloudflare account; no live deployment was attempted.

## 2026-12-23 - Application pipeline milestone

- Added application records and lifecycle stages from review through offer and outcome.
- Added authenticated application create, list, and update APIs.
- Added AI-generated application email, cover-letter, verified-facts, and CV-tailoring draft generation.
- Kept all generated communication as drafts; no employer or client message is sent automatically by this increment.

## 2026-12-23 - Application dashboard milestone

- Added application tracking and draft-generation controls to the phone dashboard.
- Added README API examples for tracking an opportunity and generating application materials.

## 2026-12-23 - Negotiation and communication policy milestone

- Added configurable service-package records for AI, technical, and outsourcing offers.
- Added negotiation policy storage with salary and project minimums.
- Added negotiation evaluation that flags binding, below-minimum, and out-of-policy topics.
- Added communication draft records with Telegram and WhatsApp approval-gated sending.
- Added communication status tracking for draft, sent, and failed states.
- Email remains an explicit unconfigured adapter and cannot send accidentally.

## 2026-12-23 - Communication dashboard milestone

- Added dashboard controls for saving communication drafts.
- Added explicit approve-and-send control for Telegram and WhatsApp.
- Added dashboard negotiation-policy evaluation.
- Kept email blocked until its provider adapter is deliberately configured.

## 2026-12-23 - Provider hardening milestone

- Added provider failure counters and five-minute circuit-breaker cooldowns.
- Added paid-provider estimated daily spending reservation.
- Added provider health state in the Durable Object.
- Added initial service-package defaults for security consulting, AI automation, and remote technical operations.

## Verification after provider hardening milestone

- `npm test` passed with 2 tests.
- `npm run typecheck` passed.
- `npx wrangler deploy --dry-run` passed with Durable Object, R2, and Workers AI bindings.

## 2026-12-23 - Failover and negotiation correctness milestone

- Cloudflare Workers AI output now extracts the returned response/text value instead of serializing the entire result object.
- Salary and fixed-project negotiation amounts now use their separate configured minimums; ambiguous value types conservatively require approval.
- Added monthly salary/project value selection to the phone dashboard negotiation checker.
- Scheduled work now avoids model calls when configured public feeds return no items.
- Documented that activity adaptation is feed-based and does not represent full-market awareness.

## Verification after this milestone

- `npm test` passed with 5 tests, including negotiation floor and approval checks.
- `npm run typecheck` passed.
- `npx wrangler deploy --dry-run` passed with Durable Object, R2, and Workers AI bindings.

## 2026-12-23 - Production security and privacy hardening

- Replaced dashboard localStorage bearer-token persistence with an eight-hour signed HttpOnly/Secure/SameSite session cookie.
- Added logout, same-origin checks on session and state-changing requests, and security headers/content security policy.
- Retained bearer authentication for HTTPS automation clients.
- Added file content signature/UTF-8 checks, filename bounds, and rollback if document metadata persistence fails.
- Added atomic Durable Object claim-before-send so repeated send requests cannot both claim the same draft.
- Added authenticated JSON data export and explicit full-data deletion including R2 objects.
- Added authenticated attachment-only download for private uploaded documents.
- Added Durable Object-backed sign-in throttling after repeated failures.
- Corrected fallback API setup so the generic fallback secret slots are the documented and consumed credentials; removed the unused Gemini-specific key.
- Made WhatsApp Graph API version configurable and updated its default to the current Meta version; notification transport failures are now logged without failing the underlying agent run.
- Added a production deployment checklist and current Cloudflare cost/limit caveat to the README.
- Added GitHub Actions CI for tests, typecheck, production dependency audit, and Wrangler dry-run.
- Added deployment rollback guidance with a Durable Object migration warning.
- Changed the undeployed Durable Object migration to SQLite, matching Cloudflare's supported free-plan backend for new namespaces.
- Bounded public feed ingestion to five HTTPS sources, eight-second fetches, 256 KiB per response, and 50 parsed entries per feed.
- Added a bounded 100-entry run history containing status and provider metadata but no prompts, CV text, or generated communication content.
- Added authenticated dashboard diagnostics for daily usage reservations, provider circuit-breaker state, and paid-failover enablement.
- Added runtime validation for outbound channel, recipient, message length, subject length, and negotiation value inputs.
- Added opportunity/application input bounds and API request-size, profile-analysis, and agent-instruction limits.
- Added private, on-demand PDF/DOCX/text extraction; extraction is capped and does not persist the extracted content automatically.
- Documented Cloudflare-managed at-rest encryption for private R2/DO storage and the absence of scanned-image OCR/customer-managed field encryption.
- Added scoped approved-memory retrieval by agent mode and query, capped at 20 records/12,000 characters.
- Added phone-dashboard profile load/edit/save with validation and salary-bound checks.
- Added BDT contract-value/duration scoring and manual-review flags for under-minimum, unpaid, suspicious-payment, or unverified-value opportunities.
- Added due application follow-up reminders in the configured local timezone; reminders are owner notifications only and are marked only after delivery succeeds.

## Verification after security and privacy hardening

- `npm test` passed with 9 tests, including signed session tamper/expiry, origin checks, bounded feed parsing, and communication validation.
- `npm run typecheck` passed.
- `npx wrangler deploy --dry-run` passed with the SQLite-backed Durable Object migration and current bindings.
- `npm audit --omit=dev` reported 0 production dependency vulnerabilities.
- `git diff --check` passed.
- Live Cloudflare deployment and account-specific smoke tests remain outstanding; this project must not yet be labelled production-certified.

## 2026-12-23 - Safer manual intake and URL deduplication

- Added dashboard entry for opportunities collected manually from portals without approved automated integrations; it stores submitted details and does not scrape or contact parties.
- Preserved meaningful listing query parameters in duplicate detection while removing common advertising/tracking parameters.
- Replaced raw request, provider-run, and notification exception strings in logs/run history with fixed safe error labels to reduce accidental secret or personal-data exposure.
- Added regression coverage for distinct query-string listing IDs and tracking-parameter removal.

## Verification after manual-intake change

- `npm test` passed with 17 tests.
- `npm run typecheck` passed.
- `npx wrangler deploy --dry-run` passed.
- `npm audit --omit=dev` reported 0 production dependency vulnerabilities.
- `git diff --check` passed.

## 2026-12-23 - Production-readiness and guide cycle

- Added operator and AI-maintainer guides with Mermaid architecture and workflow diagrams, step-by-step setup, testing, runbook, troubleshooting, trust boundaries, module contracts, and safe future-agent instructions.
- Defaulted scheduled automation to disabled pending owner smoke tests and made `/health` report Worker/DO/auth readiness without revealing secrets.
- Added actual streamed request byte bounds, including requests with no declared content length; bounded generic provider response size and required clean HTTPS provider URLs.
- Added mode-specific career, outsourcing, and portfolio assistant instructions with explicit no-invention/no-third-party-action constraints.
- Added privacy-safe bounded mutation audit records and authenticated dashboard inspection; added audit data to exports.
- Added structured owner-review-only proposal/SOW drafts and safe DOCX export; added dashboard controls for document list/extract/delete, memory approval/revocation, and application-stage updates.
- Added regression tests for prompt-mode boundaries, provider URL policy, streamed request caps, and DOCX archive/XML escaping.
- Added atomic per-owner rate limits (10 expensive AI/draft/send/extract requests per 15 minutes and 120 general mutations per minute) plus retry hints; limits are server-side Durable Object transactions.
- Corrected scheduled orchestration so model context includes the top 15 relevant active opportunity records and related application stages; it tracks reviewed modes per opportunity, processes only pending items, and does not repeatedly wake on unchanged feed duplicates.
- Rotated schedule mode so the 20:00 Dhaka trigger reviews outsourcing leads while the morning/afternoon runs cover career opportunities; successful provider runs mark only that workflow mode reviewed, while provider outages leave items pending.
- Added collection bounds and input validation for memory, documents, opportunities, applications, communications, and services; full opportunities prune an old closed entry or return a clear capacity response, and per-item descriptions are capped.
- Expanded data export to include safe usage/provider diagnostics and bounded run/audit history; documented that R2 file bytes require a separate protected download.
- Sanitized outbound communication failure records so transport errors cannot expose token-bearing request details.
- Verified the Workers AI model against Cloudflare's current catalog and moved the primary binding call to the currently listed `@cf/meta/llama-3.1-8b-instruct-fast` identifier.
- Added safe owner-channel notifications when scheduled agent review fails; failure records remain generic and include no upstream error text.
- Added truth-limited portfolio case-study drafts from profile-listed projects/approved memory, with explicit unknowns and DOCX export. FUGLU remains only a profile portfolio reference and is not accessed or mixed into this repository.
- Added configurable per-provider daily call reservations for both generic fallback slots and paid fallback with UTC date reset; reserved failures count against caps, and diagnostics now summarize recent runs by status/provider/mode/fallback level.
- Added owner-confirmed DOCX export for reviewed application email/cover-letter drafts, including facts-used and CV-change recommendations; original CV files are never silently rewritten or attached.
- Live local smoke test: Wrangler local Worker started; dashboard returned 200, Durable Object readiness was detected, `/health` correctly returned 503 without an admin secret, and protected API returned 401.

## Verification after production-readiness cycle

- `npm test` passed with 25 tests.
- `npm run typecheck` passed.
- `npx wrangler deploy --dry-run` passed.
- `npm audit --omit=dev` reported 0 vulnerabilities.
- `git diff --check` passed.
- Live Cloudflare/provider/notification account tests, backup/restore, external alerts, and security review remain outstanding; therefore production certification remains open.
- Corrected README cURL examples to include authentication for protected API routes.

## 2026-12-23 - Final local readiness pass

- Re-ran the complete local checks after the latest API validation changes. TypeScript found a required `score` field omitted from the intermediate clean opportunity record; initialized it before recomputing the actual profile score and added no behavior change to the scoring result.
- Confirmed the local test suite, typecheck, Wrangler deployment bundle dry-run, production dependency audit, and whitespace check are green.
- Confirmed the deploy bundle includes the SQLite Durable Object, R2, and Workers AI bindings and keeps scheduled automation and paid/provider fallbacks disabled by default.
- Local results do not close the live production gates listed in `WORK_NEEDED.md`; Cloudflare credentials and real account/provider/channel testing are unavailable in this workspace.

### Final local verification commands

- `npm test` - 27 tests passed.
- `npm run typecheck` - passed.
- `npx wrangler deploy --dry-run` - passed; 2227.83 KiB upload, 536.38 KiB gzip.
- `npm audit --omit=dev` - 0 production dependency vulnerabilities.
- `git diff --check` - passed.

## 2026-12-23 - AI-maintainer coverage and offline local development

- Added a Durable Object state harness covering unapproved-by-default memory and approval/export, single-claim communication sending, provider usage reservation validation, health, and destructive reset behavior.
- Added provider-failover coverage that forces the Cloudflare call to fail, fallback A to return an HTTP error, and fallback B to succeed; it asserts paid fallback is not called.
- Added `wrangler.local.jsonc` and changed `npm run dev` to use it. Local startup no longer tries to establish a remote Workers AI proxy or incur inference usage; local AI requests safely use configured generic fallbacks or deterministic unavailable output. The production Wrangler config and `npm run deploy` remain unchanged.
- Updated the operator manual, architecture guide, README, and checklist with the local-vs-live test boundary and exact two-pass release verification expectation.
- Local smoke check after this change: `/dashboard` returned 200, `/health` returned expected 503 because `ADMIN_TOKEN` is intentionally absent, and protected profile API returned 401. The local server started without Cloudflare credentials.

### Two-pass local verification

- Pass 1: `npm test` - 32 tests passed; typecheck passed; Wrangler production dry-run passed; production dependency audit found 0 vulnerabilities; `git diff --check` passed.
- Pass 2: same five checks all passed with the same results.
- These checks validate the local build and selected core workflows only. They do not validate remote SQLite semantics, account bindings, real providers/notifications, or backup restoration; those stay release gates in `WORK_NEEDED.md`.

## 2026-12-23 - Document lineage and final repeatability pass

- Added numbered version lineage for repeated same-name/category document uploads. New bytes are stored under a new opaque R2 object key; the previous version remains available until explicitly deleted. Added regression cases for first version, next version, case-insensitive names, and category separation.
- Fixed legacy metadata behavior so pre-versioned documents count as version 1 when the next upload is versioned.
- Updated manual and architecture documentation for version behavior and local-vs-live AI operation.
- Final pass 1 and pass 2, after these code changes: each had 33/33 tests pass, TypeScript pass, production Wrangler dry-run pass (2,228.58 KiB, 536.63 KiB gzip), 0 production dependency vulnerabilities, and clean diff-check command.

## 2026-12-23 - Owner-only Telegram conversation channel

- Added an inbound Telegram webhook at `/api/telegram/webhook`, authenticated with Telegram's `X-Telegram-Bot-Api-Secret-Token` and restricted to the configured private `TELEGRAM_CHAT_ID`.
- Added `/help`, `/career`, `/outsourcing`, and `/portfolio` commands; plain messages use career/profile context. Telegram turns do not send employer/client messages or mark feed opportunities reviewed.
- Added a seven-day/1,000-update Durable Object deduplication window that stores Telegram update IDs only, not message bodies. The phone dashboard remains the alternate conversation/control surface.
- Added `TELEGRAM_WEBHOOK_SECRET` to the local secret template and documented webhook registration, secret setup, and safe usage; updated architecture and deployment notes.
- Added tests for invalid webhook secret, non-owner chat, authenticated help reply, and duplicate update suppression.

## 2026-12-23 - Owner-approved email sending and setup simplification

- Added an optional Resend HTTPS outbound adapter with `EMAIL_ENABLED=false` default, verified sender address configuration, a sending-only API-key secret, request timeout, and stable email idempotency key.
- Saved email drafts require a valid recipient/subject; owner-approved sends may attach up to three existing private documents, capped at 5 MiB each and 8 MiB total. The dashboard requires a confirmation step; there is no auto-application or inbound mailbox processing.
- Added adapter tests for payload, authorization/idempotency headers, base64 attachment encoding, and invalid email drafts. Updated README, architecture, and owner setup steps.
- The account-free local server and production dry-run both remain valid. Real Resend delivery and verified-domain setup require owner credentials; do not enable until tested to an address you own.
- Final complete verification was run twice after all code additions: 36/36 tests passed on both passes, typecheck passed, production Wrangler dry-run passed (2,236.77 KiB, 538.90 KiB gzip), production dependency audit reported 0 vulnerabilities, and whitespace checks passed.

## 2026-12-23 - Final local handoff pass

- Added `npm run verify` as a single repeatable local preflight: Vitest, TypeScript, Wrangler production dry-run, production dependency audit, and whitespace check.
- Updated README, user manual, architecture guide, and work-needed checklist to use this command and to correct the stale description of Resend outbound email. Documented that email exists but requires credentials/live testing; inbound channels, voice, backups, resumable queue, and portal connectors remain absent or gated.
- Current checklist count: 74 complete, 10 open. Open items are listed in `WORK_NEEDED.md`; several require external approvals, owner credentials, or a deliberate product/provider decision and cannot be truthfully closed by local mock tests.
- Final verification pass 1 and pass 2: each `npm run verify` passed with 36/36 tests, typecheck, production Wrangler dry-run (2,236.77 KiB, 538.90 KiB gzip), 0 production dependency vulnerabilities, and clean diff check.
- No live deployment or secret/account test was possible. Project is locally validated and Git-ready, but not certified production-ready; follow `USER_MANUAL.md` live checklist before enabling scheduled work, email, or paid failover.

## 2026-12-23 - Architecture review findings recorded (docs only)

- Reviewed the implementation against `ARCHITECTURE.md` without changing code (per owner instruction: read-only review, no commands required). `npm run verify` had been observed green in the immediately preceding turn (36/36 tests, typecheck, dry-run, audit, diff-check).
- Documented five open findings with reasons in `ARCHITECTURE.md` section 13: (F1) scheduled/pending opportunity selection starves lower-ranked unreviewed items because reviewed items are filtered after the top-15 slice and `runAgent` context uses the unfiltered selection; (F2) provider timeout does not abort the underlying fetch/AI request; (F3) feed fetch blocks `localhost`/`.internal` but not private/loopback/link-local IP literals; (F4) proxied private GET routes omit `no-store`/`nosniff` hardening headers and Bearer auth uses `===`; (F5) Telegram update ID is claimed before processing success, so failed processing drops Telegram retries.
- Filled a documentation gap by adding `src/profile-analysis.ts` to the module responsibility table in `ARCHITECTURE.md` (it existed in `src/` but was missing from the table). No product behavior changed.
- Added F1-F6 as unchecked follow-up items under "Post-review follow-up" in `WORK_NEEDED.md`; code fixes remain open and require regression tests plus two full `npm run verify` passes before the boxes can be checked.
- No live Cloudflare deployment, secret binding, real provider/channel test, or restore rehearsal was performed. Production certification boundary from the previous entry is unchanged.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: record that the docs/checklist were updated from a review only, so the next agent does not mistake documented findings for implemented fixes.

## 2026-12-23 - F1 fix: pending opportunity selection before cap (cycle item)

- `src/agent.ts`: extracted `eligibleAgentOpportunities` (mode/status/kind filtering, score sort, description cap, notes stripped) from the 15-item slice. `selectAgentOpportunities` caps that list to 15; `selectPendingAgentOpportunities` now filters out opportunities already reviewed for the mode *before* slicing to 15. `profileContext` now selects pending opportunities, so both model context and review-marking use the unreviewed set.
- Reason: previously the top 15 were sliced first and reviewed items were filtered afterward, so once the top 15 were reviewed, lower-ranked unreviewed leads were never selected or marked.
- Tests: added two regression cases to `tests/opportunities.test.ts` (top 15 reviewed with 5 lower pending still yields the 5; pending cap of 15 applied after excluding reviewed items).
- Verification: `npm run verify` passed - 38/38 tests, typecheck, production Wrangler dry-run, 0 production dependency vulnerabilities, clean whitespace check.
- External/live gates unchanged (no Cloudflare account, provider, or channel tests run).

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: implement and evidence F1 from the architecture review follow-up checklist.

## 2026-12-23 - F2 fix: abort timed-out provider HTTP requests (cycle item)

- `src/providers.ts`: `withTimeout` now takes a runner callback, creates an `AbortController`, passes the signal to the fallback/paid `fetch`, and calls `controller.abort()` when the timeout fires before rejecting. The Cloudflare binding call has no abort hook and is still raced; captured the narrowed `env.AI` reference to satisfy TypeScript.
- Reason: previously `Promise.race` left slow fetch/provider work running after the timeout, potentially consuming provider quota after the router had already failed over.
- Tests: added a fake-timer regression test where the fallback fetch never resolves; the test asserts the request signal is aborted and the deterministic fallback is returned.
- Verification: `npm run verify` passed - 39/39 tests, typecheck, production Wrangler dry-run, 0 production dependency vulnerabilities, clean whitespace check.
- External/live gates unchanged.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: implement and evidence F2 from the architecture review follow-up checklist.

## 2026-12-23 - F3 fix: block private/loopback feed hosts (cycle item)

- `src/sources.ts`: added exported `isPublicFeedHostname` and used it in `discoverConfiguredFeeds`. Rejects `localhost`, `*.localhost`, `*.internal`, `*.local`, IPv4 private/loopback/link-local/CGNAT/reserved/documentation ranges, and IPv6 loopback/unspecified/ULA/link-local/mapped/documentation literals; public IPv4/IPv6 literals and DNS hostnames remain allowed.
- Reason: the previous check only blocked `localhost`/`*.internal`, so owner-configured feed URLs pointing at internal IP literals could pass the guard.
- Residual limit: DNS resolution to a private address cannot be inspected in the Worker fetch path; feed hosts remain owner-configured trusted settings. Documented in `WORK_NEEDED.md` F3 note.
- Tests: added boundary cases for blocked and allowed hostnames.
- Verification: `npm run verify` passed - 40/40 tests, typecheck, production Wrangler dry-run, 0 production dependency vulnerabilities, clean whitespace check.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: implement and evidence F3 from the architecture review follow-up checklist.

## 2026-12-23 - F4 fix: harden proxied private JSON responses and bearer check (cycle item)

- `src/index.ts`: added `stateJson(response)` to attach `Content-Type: application/json`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: DENY`; used it for the proxied profile, memory, usage, runs, audit, services, and policy responses. `validSession` now compares `Authorization` with `constantTimeEqual`.
- Reason: those routes previously forwarded raw Durable Object responses without the hardening headers, and the Bearer token check used `===`.
- Tests: added a worker-level test asserting all five private GET routes carry the hardening headers and a wrong Bearer token returns 401.
- Verification: `npm run verify` passed - 41/41 tests, typecheck, production Wrangler dry-run, 0 production dependency vulnerabilities, clean whitespace check.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: implement and evidence F4 from the architecture review follow-up checklist.

## 2026-12-23 - F5 fix: retry-safe Telegram update deduplication (cycle item)

- `src/state.ts`: Telegram update claims now store `{ at, status: "processing" | "done" }`; a processing claim blocks duplicates for a 120s lease, done claims are retained for 7 days/1000 entries, and legacy numeric entries are read as done. Added `/telegram/update/release` (drops a processing claim) and `/telegram/update/complete` (marks done).
- `src/telegram-webhook.ts`: calls complete after reply delivery succeeds and release in the failure path before returning 503, so Telegram retries can reprocess failed updates while successful ones stay deduplicated.
- Reason: previously the update ID was claimed before processing and never released, so a failed reply delivery caused Telegram retries to be silently dropped as duplicates.
- Tests: added state-level release/claim/complete transition test and webhook failure-then-retry test asserting one failed send, one successful retry, and duplicate suppression afterward.
- Verification: `npm run verify` passed - 43/43 tests, typecheck, production Wrangler dry-run, 0 production dependency vulnerabilities, clean whitespace check.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: implement and evidence F5 from the architecture review follow-up checklist.

## 2026-12-23 - F6: final two-pass local verification after review fixes

- Ran the complete `npm run verify` baseline twice from fresh shell invocations after F1-F5 code, test, and documentation changes.
- Pass 1: 43/43 tests passed; TypeScript passed; Wrangler production dry-run passed (2,239.95 KiB upload, 539.88 KiB gzip); `npm audit --omit=dev` found 0 vulnerabilities; `git diff --check` passed.
- Pass 2: 43/43 tests passed; TypeScript passed; Wrangler production dry-run passed (2,239.95 KiB upload, 539.88 KiB gzip); `npm audit --omit=dev` found 0 vulnerabilities; `git diff --check` passed.
- All six post-review checklist items (F1-F6) in `WORK_NEEDED.md` are now checked. Live Cloudflare deployment, account bindings/migrations, real provider/channel delivery, restore rehearsal, and external security review were not run and remain outstanding release gates as stated in `ARCHITECTURE.md` sections 11-12.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: satisfy F6 and record two consecutive passing local verification passes for handoff.

## 2026-12-23 - Retention controls and encrypted backup lifecycle (offline cycle item)

- `src/types.ts`: added `RetentionPolicy`.
- `src/state.ts`: added `retentionPolicy` storage, `GET/PUT /retention`, and `POST /maintenance/prune` (removes expired runs, expired audit events, and expired sent/failed communications; keeps drafts/approved/sending records and all personal profile/memory/opportunity/application/service/policy data). `/data/export` now includes `retentionPolicy` and `jobs`.
- `src/backup.ts`: new module implementing PBKDF2-SHA256 (250k iterations) + AES-256-GCM encrypted backup envelopes with random salt/IV, bounded field validation, payload validation (profile/policy/retention/array limits), state export builder, and restore via Durable Object transaction with explicit `RESTORE` confirmation.
- `src/index.ts`: added `GET/PUT /api/retention`, `POST /api/maintenance/prune`, `POST /api/backup/export`, `POST /api/backup/restore`. Backup routes are in the expensive rate-limit bucket; restore has a 20 MiB request-body bound; errors do not echo secrets.
- Backup scope documented: state categories only; R2 document bytes, jobs, runs, audit, usage, provider health, rate-limit/login/Telegram dedup state are excluded.
- Tests added in `tests/opportunities.test.ts` for encryption roundtrip/no-plaintext/wrong-passphrase/tamper rejection, payload validation bounds, and retention pruning keeping drafts.
- Verification note: per owner instruction this turn, no commands were run. Tests/typecheck/dry-run were NOT executed after these edits; owner must run `npm run verify` twice before deployment.
- External/live gates unchanged.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: implement the retention and encrypted backup checklist item using the progress cycle without external connections.

## 2026-12-23 - Bounded resumable agent-job queue (offline cycle item)

- `src/types.ts`: added `AgentJobStatus` and `AgentJob`.
- `src/state.ts`: added bounded `agentJobs` store (max 100) with `GET/POST /jobs`, atomic `/jobs/claim` (queued or lease-expired running jobs, 5-minute lease, attempt increment), and `/jobs/complete` (completion or failure requeue until `maxAttempts`, then terminal failed). Generic failure text only; state persists across Worker failures.
- `src/jobs.ts`: new module wrapping create/list/run, validating input and mapping job failures to safe statuses. Runs through the existing `runAgent` orchestration and records normal agent run history.
- `src/index.ts`: added `GET/POST /api/jobs` and `POST /api/jobs/:id/run`; job runs count in the expensive rate-limit bucket.
- Tests added for validation, queue/claim/lease blocking, failure requeue, attempt limit, and terminal failure.
- Verification note: no commands run this turn per owner instruction; `npm run verify` remains required before deployment.
- External/live gates unchanged.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: implement the task-queue/resumable-jobs checklist item using the progress cycle without external connections.

## 2026-12-23 - Connector policy, deployment runbook, and static security review (offline cycle item)

- Added `CONNECTOR_POLICY.md`: implemented intake paths (owner manual + bounded public RSS/Atom only), robots/terms/CAPTCHA/MFA stop conditions, connector addition gate, and explicit unimplemented status for Bdjobs/LinkedIn/Facebook.
- Added `DEPLOYMENT.md`: local preflight, required secrets/config, first-deployment order, retention/prune procedure, encrypted backup export/restore scope and passphrase handling, R2 exclusion, rollback limits, source governance, and static review record.
- Updated `README.md` links and stale backup/job status text.
- Updated `WORK_NEEDED.md` retention/backup, task queue, stop-condition, backup/recovery, and connector-review items with evidence and the unexecuted-verification caveat.
- Static security review conducted locally by reading code; live penetration test and account-dependent checks remain open.
- No commands run this turn per owner instruction.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Reason for this entry: complete locally feasible governance/runbook items in the progress cycle without external connections.

## 2026-12-23 - Independent recheck, queue lifecycle fix, and deployment PDF

- Rechecked the entire changed checkout after the offline DeepSeek/opencode additions. The first full preflight exposed TypeScript errors in the new backup crypto BufferSource typing and optional restore data narrowing; fixed both and re-ran the checks.
- Found and fixed a job-queue lifecycle hole: completed/failed jobs could fill the 100-item limit with no removal path. Added authenticated `DELETE /api/jobs/{id}`, blocked deletion while a job has an active lease, documented it, and added regression assertions for leased and terminal jobs.
- Added a reproducible PDF generation script using the deployment Markdown source. Generated `Personal-Agent-Deployment-Manual.pdf` (40 pages); checked it with the project PDF text extractor for page count and key deploy, backup, queue, and troubleshooting content. Fixed an initial footer pagination issue before the final PDF was generated.
- Updated `DEPLOYMENT.md` with exact Cloudflare Workers Builds settings: build command `npm run verify`, deploy command `npm run deploy`, matching Worker name, runtime-secret separation, and previews disabled initially. Updated the CPU-limit warning and corrected stale “not yet tested” descriptions.
- Final two full `npm run verify` passes after all code, test, and documentation changes: 47/47 tests passed on each; TypeScript passed; production Wrangler dry-run passed (2,264.34 KiB upload, 544.54 KiB gzip); production dependency audit found 0 vulnerabilities; `git diff --check` passed. A separate full `npm audit` also found 0 vulnerabilities.
- Local verification does not perform Cloudflare deployment, live provider/channel calls, or production backup restore. Five checklist items remain open: Bdjobs, LinkedIn, Facebook connectors, voice provider selection, and deployed-account penetration/security review. The first three remain gated on permitted APIs/terms; do not scrape or bypass controls.
