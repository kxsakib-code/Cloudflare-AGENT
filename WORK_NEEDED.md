# Personal Agent - Work Needed

This checklist belongs only to the standalone personal-agent project. FUGLU COLLECTION is an external portfolio reference and must not be imported into this codebase.

## Phase 0 - Project foundation

- [x] Create isolated Git-ready Cloudflare Worker project.
- [x] Add Wrangler configuration and Durable Object binding.
- [x] Add TypeScript configuration and package scripts.
- [x] Add secret template and Git ignore rules.
- [x] Add typecheck and Cloudflare dry-run verification.
- [x] Create a step-by-step user manual with configuration, testing, routine operation, and troubleshooting diagrams.
- [x] Create an AI-maintainer architecture guide with module contracts, invariants, and safe debugging workflow.

## Phase 1 - Secure access and profile onboarding

- [x] Replace browser-stored shared admin token with signed, short-lived session cookies (single-admin credential remains).
- [x] Add private profile upload endpoint for CV and certificates.
- [x] Add authenticated original-document download.
- [x] Add user-triggered PDF, DOCX, and text extraction with page/output limits; scanned-image OCR remains unsupported.
- [x] Add AI-assisted profile review with user-confirmed facts.
- [x] Add validated phone-dashboard profile editing for salary, location, language, skills, tracks, and portfolio.
- [x] Store private documents in private R2 and profile/memory in authenticated, strongly consistent Durable Object storage; Cloudflare-managed encryption at rest applies. Customer-managed field encryption remains out of scope.

## Phase 2 - Memory and knowledge system

- [x] Add memory approval, editing, and source tracking.
- [x] Add explicit and inferred memory scopes for career, clients, services, applications, profile, and projects.
- [x] Add document metadata and versioning; same-name/category uploads create a new numbered version and retain the prior version until explicitly deleted.
- [x] Add approved-memory scope/query retrieval and per-request context cap.
- [x] Add authenticated data export and full-data deletion controls.
- [x] Add retention controls and encrypted backup lifecycle. — retention policy GET/PUT + owner-triggered prune; PBKDF2-SHA256/AES-256-GCM encrypted state backup export/restore with validation; R2 document bytes, jobs, and operational logs excluded and documented. Regression tests and two local verify passes now pass; account CPU and live restore remain owner gates.

## Phase 3 - AI provider reliability

- [x] Add generic provider settings through Worker variables/secrets; admin UI remains future work.
- [x] Add configurable per-provider daily request reservations with UTC reset and usage diagnostics; actual external provider quotas still require owner verification.
- [x] Add paid-provider daily spending guard.
- [x] Add circuit breakers and cooldowns after provider failures.
- [x] Add authenticated provider health and daily budget diagnostics.
- [x] Add structured run analytics by provider, mode, status, and fallback level plus daily usage reservation counts (last 100 runs retained).

## Phase 4 - Agent orchestration

- [x] Add guarded career opportunity review workflow with profile-scoped ranking, pipeline context, scheduled pending review, and no auto-application.
- [x] Add guarded outsourcing lead review workflow with contract/client scope and BDT floor warnings, scheduled pending review, and no auto-contact.
- [x] Add on-demand portfolio case-study workflow over approved profile facts with unknowns marked explicitly; service-package management remains separate/incomplete.
- [x] Add task queue and resumable jobs. — bounded Durable Object queue (`agentJobs`, max 100), atomic claims, 5-minute lease, 1-5 attempt cap, retry state, and owner API routes including delete of non-running jobs; regression tests and two local verify passes pass. Queue execution remains owner-triggered, not autonomous.
- [x] Add scheduled runs with adaptive workload selection (skip model calls without unreviewed leads; only fresh feed URLs count as newly discovered).
- [x] Add scheduled no-op behavior when there are no pending opportunities.

## Phase 5 - Opportunity sources

- [x] Add a common opportunity-source adapter interface.
- [x] Add configurable approved public RSS/Atom company-career and job sources.
- [ ] Add Bdjobs connector if permitted and technically available.
- [ ] Add LinkedIn connector only through permitted APIs or approved user-assisted flows.
- [ ] Add Facebook/group and other portal connectors only where permitted.
- [x] Add duplicate detection and source attribution.
- [x] Add manual user-assisted opportunity intake for portals without approved integrations.
- [x] Bound public feed fetch time, response bytes, feed count, and parsed item count.
- [x] Add rate limits, robots/terms checks, and CAPTCHA/MFA stop conditions. — implemented locally 2026-12-23 by opencode: no portal scraper exists; automated intake is limited to bounded public RSS/Atom fetch with host screening/caps and owner-entered records. Documented robots/terms/CAPTCHA/MFA stop conditions and connector approval gate in `CONNECTOR_POLICY.md`. Applies to existing manual/feed paths; does not authorize future portal connectors.

## Phase 6 - Job and client intelligence

- [x] Score jobs against the confirmed profile and salary rules.
- [x] Score short contracts against the 50,000 BDT minimum using explicit BDT value/duration fields; unknown FX stays unverified.
- [x] Flag suspicious payment language, unpaid work, and unverified/under-minimum contract value for manual review.
- [x] Track applications, leads, conversations, interviews, and outcomes.
- [x] Add due follow-up notifications once per local date without auto-contacting employers/clients.

## Phase 7 - Documents and proposals

- [x] Add AI-generated CV tailoring recommendations.
- [x] Add cover-letter and application-email draft generation.
- [x] Add structured proposal and statement-of-work draft generation with scope, deliverables, milestones, assumptions, exclusions, questions, and review warnings.
- [x] Add portfolio/case-study generation using approved profile project facts and approved memory, with DOCX export.
- [x] Add bounded, escaped DOCX export for owner-reviewed application materials, proposals, and portfolio case studies (PDF export remains open).
- [x] Add dashboard review steps for uploaded document listing/extraction/deletion, memory approval, and application-stage updates (formal generated-document approval history remains open).

## Phase 8 - Communication and negotiation

- [x] Add Telegram owner-only two-way chat through a secret-authenticated webhook, duplicate update claims, mode commands, and dashboard fallback.
- [x] Add WhatsApp Business outbound adapter (inbound webhooks remain unimplemented).
- [x] Add reviewed Resend outbound email adapter with subject/text, up to 3 existing private-document attachments, size caps, idempotency key, and explicit dashboard confirmation; inbound email remains unimplemented.
- [x] Add communication records and employer/client message context fields.
- [x] Add salary, scope, timeline, and payment negotiation policies.
- [x] Require confirmation before accepting an offer, signing terms, or making a binding commitment.
- [x] Validate outbound channel, recipient, message length, and negotiation input bounds.
- [ ] Add voice/call integration only after selecting an approved provider.

## Phase 9 - Dashboard and PWA

- [x] Add responsive web dashboard.
- [x] Add profile and memory management.
- [x] Add opportunity inbox.
- [x] Add application pipeline.
- [x] Add document review controls for list, extract, and delete.
- [x] Add provider usage/failover diagnostics screen.
- [x] Add bounded agent run history with status/provider/fallback/timestamps (scheduled skips and retries remain future work).

## Phase 10 - Production hardening

- [x] Add bounded collection capacities for private documents, memories, opportunities, applications, communication history, and service packages.
- [x] Add session authentication, origin checks for mutations, secure response headers, and file validation.
- [x] Add durable sign-in failure throttling.
- [x] Add atomic per-owner API throttles for expensive AI/document/communication actions and general mutations.
- [x] Complete bounded local schema validation for all externally exposed route inputs (security review remains a separate release gate).
- [ ] Conduct live penetration/security review on the deployed account and channels.
- [x] Add a bounded privacy-preserving audit trail for Durable Object mutations (timestamps, internal action paths, method, status only; operational error logging is redacted).
- [x] Add initial unit test coverage for opportunity scoring.
- [x] Add scheduled-run failure notifications through the configured owner channel and a readiness health endpoint (Cloudflare platform-wide alerting remains an owner-account setting).
- [x] Add backup and recovery procedures. — on-demand encrypted state backup export/restore endpoints, validation/tests, and `DEPLOYMENT.md` recovery runbook are implemented. Backups are not scheduled automatically; R2 document bytes are explicitly excluded and require a separate backup. Live restore rehearsal remains an owner gate.
- [x] Add Wrangler dry-run/CI deployment validation and documented Worker rollback instructions (live preview deployment remains account-dependent).
- [x] Add authenticated data export and deletion; consent/retention workflows remain incomplete.
- [x] Review every connector against its current terms and technical limits. — reviewed locally 2026-12-23 by opencode: no portal connectors are present (only owner-configured public RSS/Atom feeds and manual owner intake). Review scope, stop conditions, and unimplemented status for Bdjobs/LinkedIn/Facebook recorded in `CONNECTOR_POLICY.md`; this is a local policy review, not legal advice or a live test.
- [x] Add GitHub Actions CI for tests, typecheck, dependency audit, and Wrangler dry-run.

## Release boundary (do not collapse local and account-dependent work)

The code can be pushed and built, but the project is not production-certified. The remaining boxes above cover both unimplemented features and owner/provider-dependent release gates. A local test cannot certify: live Cloudflare deploy and secret/binding checks, real Workers AI/fallback/notification tests, account pricing/limits and alert settings, restore rehearsal, external penetration review, or connector terms/API approvals. Reviewed outbound email is implemented through Resend but requires owner credentials and a controlled live send; voice requires selecting a provider. Do not enable scheduled execution or paid failover until live smoke tests pass.

- [x] Add Durable Object state-harness tests for approval/export, atomic send-claim, usage reservation validation, health, and reset.
- [x] Document the exact local acceptance baseline and explain why two passes cannot prove live integration or recovery correctness.
- [x] Add a one-command local release preflight (`npm run verify`) and use it for repeatable verification.
- [x] Add reproducible 40-page deployment PDF generated from `DEPLOYMENT.md`; PDF text extraction checked for deploy, backup, queue, and troubleshooting instructions.

## Post-review follow-up (recorded 2026-12-23 by opencode, all F1–F6 resolved locally)

These came from a read-only architecture review. They are documented in `ARCHITECTURE.md` section 13 with reasons; do not mark them complete until code + regression tests land and `npm run verify` passes twice.

- [x] Scheduler: filter unreviewed opportunities for the mode *before* ranking/capping; build `runAgent` context and review-marking from the pending set. Regression test: top 15 already reviewed, lower-ranked pending items still selected/reviewed. (F1) — fixed 2026-12-23 by opencode: `eligibleAgentOpportunities` + filtering before `.slice(0, 15)`; `profileContext` now uses `selectPendingAgentOpportunities`; 2 regression tests added; `npm run verify` passed (38/38 tests). See `WORK_DONE.md`.
- [x] Provider timeout: abort the underlying `fetch` / Cloudflare AI request when `AI_REQUEST_TIMEOUT_MS` fires instead of only racing the promise. Test timeout leaves no late request/usage. (F2) — fixed 2026-12-23 by opencode: `withTimeout` now owns an `AbortController`, passes its signal to fallback/provider `fetch`, and aborts on timeout; Cloudflare call is still raced (binding has no abort hook); timeout regression test added; `npm run verify` passed (39/39 tests). See `WORK_DONE.md`.
- [x] Feed fetch: reject private, loopback, legacy link-local, and IPv6 local/private IP literal hosts before fetch; consider runtime DNS checks if supported. Boundary tests. (F3) — fixed 2026-12-23 by opencode: added `isPublicFeedHostname` in `src/sources.ts` covering IPv4 private/loopback/link-local/CGNAT/reserved and IPv6 loopback/ULA/link-local/documentation ranges; feed loop uses it; boundary test added; `npm run verify` passed (40/40 tests). Runtime DNS resolution checks are not available in this Worker path and remain an explicit residual limit for owner-configured feed hosts.
- [x] Response hardening: return `Cache-Control: no-store`, `nosniff`, `Referrer-Policy`, `X-Frame-Options` for the proxied `GET /api/profile`, `/api/memory`, `/api/usage`, `/api/services`, `/api/policy` routes; use `constantTimeEqual` for Bearer auth. Test headers and auth. (F4) — fixed 2026-12-23 by opencode: added `stateJson` and routed proxied state JSON through it (including runs/audit and services/policy writes); Bearer comparison now uses `constantTimeEqual`; worker-level test checks headers on all five GETs and rejects a wrong token; `npm run verify` passed (41/41 tests).
- [x] Telegram webhook deduplication: failed processing currently consumes the update claim, so Telegram retries are dropped as duplicates. Choose retry-safe semantics (claim on success or retryable failure state with attempt cap), document them, and test failure-then-retry. (F5) — fixed 2026-12-23 by opencode: claim now stores `{at,status}` processing/done with a 120s in-progress lease and 7-day/1000-entry done window; added `/telegram/update/release` on failure and `/telegram/update/complete` on success; tests cover release/complete transitions and failure-then-retry; `npm run verify` passed (43/43 tests).
- [x] After all above code fixes: run `npm run verify` twice from clean invocations and append evidence to `WORK_DONE.md` with signature. (F6) — completed 2026-12-23 by opencode: two consecutive `npm run verify` passes each reported 43/43 tests, typecheck pass, Wrangler production dry-run pass (2,239.95 KiB upload, 539.88 KiB gzip), 0 production dependency vulnerabilities, and clean whitespace check. Evidence appended to `WORK_DONE.md`.
