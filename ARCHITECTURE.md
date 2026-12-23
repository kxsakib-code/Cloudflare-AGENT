# Personal Agent - Architecture and AI Maintainer Guide

This document describes the standalone Personal Agent codebase. It is a maintenance contract for future developers and AI coding agents. FUGLU COLLECTION is a separate portfolio project: do not import its code, secrets, database, Worker binding, or deployment configuration here.

## 1. Product boundary

The service is a single-owner career/client/outsourcing assistant for Bangladesh-first and international remote work. It stores the owner’s profile, private documents, approved memory, opportunities, applications, drafts, communication records, provider health, usage reservations, and run history. It can discover only configured public feeds, accept user-entered opportunities, draft and rank, and notify the owner. It must not infer permission to scrape gated portals, bypass access controls, contact third parties, submit applications, sign/accept offers, or make commitments. Any such future external action needs an explicit, reviewable owner-confirmation gate.

## 2. System map

```mermaid
flowchart TB
  subgraph Edge[Cloudflare account boundary]
    Browser[Owner browser / phone]
    Worker[Worker API and dashboard]
    Telegram[Owner Telegram chat]
    Cron[Workers Cron]
    DO[(SQLite Durable Object<br/>PersonalAgentState)]
    R2[(Private R2 bucket<br/>document bytes)]
    AI[Workers AI]
    Worker --> DO
    Worker --> R2
    Worker --> AI
    Cron --> Worker
  end
  Fallbacks[Optional OpenAI-compatible A / B / paid endpoints]
  Msg[Optional Telegram / WhatsApp owner notifications]
  Feeds[Owner-configured HTTPS RSS / Atom feeds]
  Worker --> Fallbacks
  Worker --> Msg
  Telegram -->|Secret-verified webhook| Worker
  Cron --> Feeds
  Browser -->|HTTPS + session cookie| Worker
```

## 3. Trust boundaries and data classification

1. Browser is untrusted input. Every API route except `/health` and the static dashboard must require auth when `REQUIRE_AUTH=true`; mutation routes must enforce same-origin for browser requests.
2. Worker is the policy boundary. Validate shape, type, range, length, URL protocol, and route-specific semantics before persistence or provider calls. Never place credentials in responses, browser storage, logs, or prompts unless needed for the provider call.
3. Durable Object holds structured personal state. It is private behind the Worker binding, not an external database endpoint. Keep operations bounded and ensure multi-step claims use storage transactions.
4. R2 holds uploaded document bytes. Bucket is private. Store only metadata and opaque object keys in the Durable Object. Verify content type/signature/size, authenticate reads/deletes, and roll metadata back if upload persistence fails.
5. Model providers are external processors. Send only relevant bounded context and approved memory. Treat model output as untrusted and non-authoritative; validate structured output and never execute generated code/actions directly.
6. Feed content is untrusted prompt material. Bound URL count, protocol, timeout, response bytes, and item count. Do not fetch arbitrary user URLs, internal addresses, or pages behind authentication. Preserve source attribution and be alert for prompt injection.
7. Telegram/WhatsApp are third-party channels. Only owner-configured destination notifications or explicitly confirmed drafts may be sent. Redact transport errors; never log token-bearing URLs.

## 4. Request and scheduled flows

```mermaid
sequenceDiagram
  participant O as Owner
  participant W as Worker
  participant D as Durable Object
  participant M as Model provider
  participant N as Owner notification
  O->>W: HTTPS dashboard/API request
  W->>W: authenticate, origin-check, bound and validate input
  W->>D: load only necessary profile/state
  D-->>W: profile + approved, scoped memory
  W->>M: bounded task/context (only if needed)
  M-->>W: untrusted text/structured proposal
  W->>W: validate and label provider/fallback; do not enact third-party action
  W->>D: persist bounded run/draft/record
  W->>N: optional owner notification
  W-->>O: result for owner review
```

Cron path: trigger -> if disabled, return -> send due application reminder only to owner (mark reminder only after successful delivery) -> fetch configured public feeds within limits -> persist/dedupe -> select up to 15 unreviewed items for that workflow mode -> if none, record safe no-op and return -> run bounded career/outsourcing review -> mark selected opportunity IDs reviewed for that mode only after a non-deterministic provider succeeds. Retry items on future triggers after provider failure. Never add employer outreach to the scheduled path without a new explicit approval design.

## 5. Module responsibilities and contracts

| Module | Responsibility | Change contract |
|---|---|---|
| `src/index.ts` | HTTP routing, auth, origin/body-size gates, error boundary | Keep routes thin; no business rule duplication; fail closed on auth/config errors; no raw exception text in logs |
| `src/state.ts` | Durable Object routes, serialized state, bounded privacy-safe audit events | Treat as internal RPC; validate any state transition; use transactions for races/claims; preserve migration compatibility |
| `src/types.ts` | Shared domain and binding contracts | Update consumers/tests together; avoid `any` crossing trust boundaries |
| `src/profile.ts` | Profile validation | Keep salary bounds and list/string limits; use before saving owner-edited profile |
| `src/memory.ts` | Memory scopes, approval, retrieval | Only approved, relevant, bounded memory enters model context; new memory defaults pending |
| `src/documents.ts` | R2 upload/list/download/delete and numbered document version lineage | Private bucket, opaque IDs, file bounds/signatures, authenticated access, metadata consistency; new uploads never overwrite prior version bytes |
| `src/document-text.ts` | User-triggered extraction | CPU/output/page/archive bounds; no implicit persistence; clearly report unsupported scanned PDFs |
| `src/sources.ts` | RSS/Atom parsing and configured feed fetch | HTTPS only, finite feeds, timeout, bytes/items caps; no portal scraping or URL expansion |
| `src/opportunities.ts` | URL normalization, dedupe, score, quality flags | Never guess FX or compensation; preserve meaningful URL query IDs; remove only known tracking keys |
| `src/applications.ts` | Application lifecycle and follow-up timing | Validate allowed stages; reminder dates idempotent per local date |
| `src/drafts.ts` | AI-assisted application material drafting | Draft only; verified facts exposed; no sending/submission side effects |
| `src/proposals.ts` | Structured client proposal/SOW drafting | Strict bounded JSON fields; approved context only; draft only; no contact, price invention, or acceptance |
| `src/portfolio.ts` | Truthful case-study drafting from profile-listed projects | Require project to exist in profile; approved memory only; unknowns explicit; no claims of publication or unsupported metrics |
| `src/docx-export.ts` | Escaped, bounded DOCX generation | Treat all input as hostile text; only text paragraphs; no macros, links, or embedded files |
| `src/communications.ts` | Draft validation, negotiation checks, explicit send approval | State transitions must be guarded; binding/out-of-policy values require owner review; never silently auto-send |
| `src/telegram-webhook.ts` | Owner-only inbound Telegram conversation | Verify Telegram secret header and allowlisted chat ID; deduplicate update IDs with processing/done claim, release on failure and complete on success; do not mark opportunities reviewed or send owner-notification echoes |
| `src/providers.ts` | Ordered model routing, timeout, fallback, cost/quota guards | Keep provider secrets server-side; bounded output; circuit breaker; paid provider disabled by default; provider response is untrusted |
| `src/budget.ts` | Daily estimated usage/spend and provider-call reservation | Reserve before call; fail closed when any configured app cap is exhausted; label all caps as estimates/app-level controls |
| `src/notifications.ts` | Telegram/WhatsApp owner notifications and Resend reviewed outbound email | Validate message/recipient; timeout; use email idempotency; cap attachments; redact exceptions; report success only on actual delivery response |
| `src/dashboard.ts` | Single-page phone-friendly owner UI | Escape/render user data as text (currently JSON via `textContent`); no secrets in local storage; confirm irreversible send/delete actions |
| `src/security.ts` | Signed sessions, constant-time token check, origin rule | Secure cookie defaults; session expiry; do not weaken SameSite/HttpOnly/Secure in production |
| `src/agent.ts` | Orchestration and cron behavior | Only approved context; bounded task; safe run records; no third-party action; skip model on no new work |
| `src/jobs.ts` | Bounded resumable agent-job queue wrapper and Worker routes | Validate mode/instruction/attempts; atomic claim with lease; requeue failures only below attempt cap; generic errors; no auto-contact |
| `src/backup.ts` | Encrypted state backup envelope and validated restore | AES-256-GCM with PBKDF2-SHA256 (≥100k iterations), random salt/IV, bounded ciphertext/arrays, explicit RESTORE confirmation; never log/store passphrase; exclude R2 bytes |
| `src/profile-analysis.ts` | Resume-text analysis returning a proposed profile only (not auto-persisted) | Validate model JSON shape before returning; never overwrite approved profile/contact/salary fields without owner action |

## 6. Provider failover contract

Provider order is Workers AI (`@cf/meta/llama-3.1-8b-instruct-fast`) -> enabled fallback A -> enabled fallback B -> paid provider only when explicitly enabled and its estimated daily guard allows reservation -> deterministic safe fallback/error according to existing router behavior. The Cloudflare model identifier is checked against the current model catalog; recheck Cloudflare's model catalog/changelog before upgrading because names and availability change. A provider may be skipped when disabled, missing config, an app-side daily call cap is reached, a usage reservation is denied, a circuit breaker is open, or call fails/times out. Fallback request counters reset on UTC date change and count failed attempts. These are configurable guardrails, not assertions about the provider's current official quota. Dashboard run analytics summarize only the most recent 100 run records.

When adding a provider: (a) define configuration and data-processing implications; (b) use one adapter that conforms to current response format; (c) cap timeout, request, and output; (d) test success, malformed response, HTTP failure, timeout, disabled/missing key, and paid-budget stop; (e) update manual and operator docs. Do not hard-code model names that can go stale without a configurable override.

## 7. Durable state and migrations

`PersonalAgentState` uses one Durable Object instance for this personal service and stores bounded JSON records under keys defined in `state.ts`. R2 bytes are separate. Current Wrangler migration uses `new_sqlite_classes` for `PersonalAgentState`. Deployed migration tags are append-only history; never edit or delete an already deployed migration to make local dry-run pass. Add a new migration tag and test compatibility. Before destructive data/schema changes: export test data, define backward/forward behavior, test both old and new records, and describe rollback limits. Worker code rollback does not roll back durable storage writes or migrations.

Current state categories: profile, memory, provider usage, document metadata, opportunities, applications, communications, service packages, negotiation policy, provider health/circuit state, login attempt window, bounded agent runs, bounded agent jobs, retention policy, rate-limit windows, and a bounded deduplication window of Telegram update IDs (no message text). Exports include user-owned categories plus diagnostics; encrypted state backups include profile, memory, opportunities, applications, communications, services, policy, and retention policy only, excluding R2 document bytes/metadata, jobs, runs/audit/usage/health, and rate-limit/dedup windows. Restore is owner-triggered, requires explicit confirmation and validated payload, writes in a transaction, and never restores R2 bytes. Do not include provider credentials or raw CV extraction in history.

## 8. Security and privacy invariants (must not regress)

- Production API auth remains enabled. The dashboard token is submitted only to sign-in and replaced with an eight-hour signed `HttpOnly; Secure; SameSite=Strict` cookie. Do not persist the token in JS storage.
- Every mutating browser request is same-origin checked; preserve cross-origin rejection.
- Enforce request-body bounds and field-level limits before expensive parsing/model work. Consider chunked requests without Content-Length as well; do not trust that header alone.
- Keep atomic Durable Object rate limits for expensive AI/draft/send/extract operations and a separate general mutation cap; update this guide and tests if thresholds change.
- Never render untrusted HTML. Use `textContent` or proper escaping; do not interpolate stored user content into markup.
- Never log request bodies, CV/profile text, API tokens, full recipient/message, or raw provider errors. Store generic failure labels where possible.
- Audit events contain only internal method/path/status/time and are retained to a maximum of 500 events from 90 days; they are not a full compliance audit or tamper-proof log.
- Documents are private. Do not make R2 public. Keep content extraction user-triggered and bounded; extracted text is not automatically remembered.
- New memory requires explicit approval; relevance selection is mode/query scoped and capped.
- Paid fallback is false by default and daily-estimate guarded. No paid provider call if disabled or over budget.
- Never add automatic application submission, employer/client outreach, offer acceptance, or signature without a conspicuous confirmation step and durable idempotency.
- Data export/delete are destructive/privacy operations. Confirm deletion in UI and test on synthetic data first.
- Encrypted state backups use a passphrase supplied only for that request; never persist, log, or prompt it. Wrong passphrase/tamper must fail closed. Backups exclude R2 document bytes; document backup must be handled separately.
- Retention pruning is owner-triggered and must never remove drafts, approved/sending communications, or core profile/memory/opportunity/application/service/policy state. Job retries are bounded by `maxAttempts` and lease expiry.

## 9. Local development and test strategy

```bash
npm ci
npm test
npm run typecheck
npx wrangler deploy --dry-run
npm audit --omit=dev
git diff --check
```

The suite includes pure domain tests plus a Durable Object state harness that exercises memory approval/export, atomic communication claiming, daily provider-budget reservation validation, health, destructive reset, encrypted backup roundtrip/tamper validation, retention pruning, and resumable job claim/retry limits. This is not a substitute for Cloudflare's SQLite implementation: run the manual's deployment smoke tests against a disposable account namespace before relying on persistence or recovery behavior. Do not interpret unit coverage as a claim that every remote integration has been tested.

Tests should prioritize boundary conditions and safety properties, not only happy paths: malformed JSON, long inputs, unsupported MIME/magic, duplicate records, scoped/unapproved memory, origin/session tamper/expiry, notification failure, concurrent send claim, budget rollover, provider timeout/malformed output, feed caps, and data deletion consistency. Add tests before changing a safety boundary. Use synthetic fixture data; never commit a real resume or production export.

For runtime behavior, use Wrangler local development with synthetic data and fake/test endpoints. Do not point failure tests at real recipients or accidentally enabled paid keys. Integration tests that require account credentials must remain opt-in and must not print secrets.

The default `npm run dev` selects `wrangler.local.jsonc`, which omits the `AI` binding to avoid Wrangler's remote AI proxy/authentication dependency. The provider router then exercises a configured compatible fallback or its deterministic response. Production `wrangler.jsonc` includes the Workers AI binding. A real Workers AI inference call requires the account-backed binding and may consume account quota; keep this distinction explicit in test reports.

## 10. AI coding agent operating instructions

1. Read `ARCHITECTURE.md`, `USER_MANUAL.md`, `WORK_NEEDED.md`, then the relevant implementation and tests. Keep this repository separate from FUGLU. Check section 13 and the "Post-review follow-up" checklist first: those findings were documented by a read-only review and are NOT fixed until the checklist boxes are checked with evidence.
2. Inspect current git status first and preserve all user changes. Never reset, discard, or overwrite unrelated work.
3. Convert one checklist item into a small, testable scope. Update `WORK_NEEDED.md` only when evidence says it is done; append dated evidence and verification commands to `WORK_DONE.md` after implementation.
4. Trace route -> validation -> domain module -> state/R2 -> response before changing behavior. Find every caller and test. Do not patch only the UI or only the backend when a feature crosses both.
5. State assumptions; do not invent third-party API policy or free quotas. Verify changing platform/provider facts with authoritative current docs when relevant.
6. Implement via minimal modular edits. Add regression tests for the bug and at least one adversarial/boundary case. Avoid unnecessary refactors or new dependencies.
7. Run all commands in section 9. Inspect the diff and ensure docs match actual behavior. Report failures and external blockers plainly.
8. Never call a local build production-ready by itself. Live Cloudflare deployment, secret binding, real provider/channel tests, account-specific cost/limit review, backup/restore rehearsal, and security review require the owner’s environment and must be explicitly marked outstanding until completed.

## 11. Known external/unfinished boundaries

No live Cloudflare account is assumed available in the coding environment. Do not attempt live deployment unless owner credentials are independently available and the owner explicitly requests deployment. LinkedIn/Bdjobs/Facebook integrations need current policy/API review and may remain manual. OCR, inbound email, voice, exact provider metering, and live penetration review are not claimed complete unless checklist evidence is added. Encrypted state backup/restore and a bounded resumable agent-job queue are implemented locally but not live-verified; they exclude R2 document bytes. Reviewed outbound email is implemented but not live-verified. The current bounded audit records metadata but is not tamper-proof. Source governance and stop conditions are documented in `CONNECTOR_POLICY.md`; deployment/recovery steps are in `DEPLOYMENT.md`.

## 12. First-deployment confidence boundary

The local acceptance baseline is `npm run verify`: all Vitest tests pass, TypeScript has no errors, Wrangler produces a dry-run bundle with the expected bindings, production dependency audit is clean, and `git diff --check` is clean. Re-run this baseline twice from a clean command invocation before handoff and record results. Even two identical local passes cannot validate account IDs, binding permissions, migrations against a real namespace, real model response formats, provider quotas, WhatsApp/Telegram credentials, cron delivery, or restore procedures. Keep scheduled work and paid fallback disabled until the owner finishes those live checks.

The workflow is intentionally conservative: the agent can discover configured public feeds, score and draft, but portal intake remains user-assisted; it does not auto-apply, negotiate binding terms, sign, or promise delivery. Telegram is owner-only conversational input. Outbound employer email is an explicitly approved Resend send; it requires a verified sender domain and a sending-only API key. Inbound email/reply ingestion and voice are not implemented. Do not treat a local mocked email call as delivery verification.

## 14. Offline completion addendum (2026-12-23, opencode)

> Added by opencode (`deepseek-v4.1-flash-free`) after the owner requested all locally feasible work without commands, git, Cloudflare, or external connections.

- Implemented retention policy + owner-triggered prune and encrypted AES-256-GCM state backup/restore (`src/backup.ts`, state/index/routes, tests, `DEPLOYMENT.md`).
- Implemented bounded Durable Object agent-job queue with atomic claim, lease, attempt cap, and failure requeue (`src/jobs.ts`, state/index routes, tests).
- Added `CONNECTOR_POLICY.md`, `DEPLOYMENT.md`, and static security review record; updated `README.md`, `ARCHITECTURE.md`, `WORK_NEEDED.md`, `WORK_DONE.md`.
- **Verification caveat:** per owner instruction no commands were run during this addendum. Newly added tests/typecheck/dry-run are UNEXECUTED until the owner runs `npm run verify` twice. Do not mark this offline work as deployment-verified or production-certified.
- Remaining open items are account/policy dependent: Bdjobs/LinkedIn/Facebook connectors, voice provider selection, live penetration test, live Cloudflare/provider/channel/restore checks.

## 13. Open architecture review findings (documented 2026-12-23, unresolved)

> Status: documentation-only update. The code changes below have **not** been applied yet. A future agent must implement each fix with regression tests, update `WORK_NEEDED.md` / `WORK_DONE.md`, and re-run the full section 9 baseline twice. Reasons are recorded so the next maintainer does not assume these are already handled.
>
> Per-finding status (append-only, signed): **F1 RESOLVED 2026-12-23 by opencode (`deepseek-v4.1-flash-free`)** — pending filtering now precedes ranking/capping and `runAgent` context uses pending items; regression tests added; `npm run verify` passed 38/38. **F2 RESOLVED 2026-12-23 by opencode (`deepseek-v4.1-flash-free`)** — `withTimeout` now aborts fallback/provider `fetch` via `AbortController` on timeout; host-binding Cloudflare call has no abort hook so it remains raced; timeout regression test added; `npm run verify` passed 39/39. **F3 RESOLVED 2026-12-23 by opencode (`deepseek-v4.1-flash-free`)** — added `isPublicFeedHostname` rejecting private/loopback/link-local/CGNAT/reserved IPv4 and local/private/documentation IPv6 literals plus `.local`; runtime DNS checks remain a documented residual limit; `npm run verify` passed 40/40. **F4 RESOLVED 2026-12-23 by opencode (`deepseek-v4.1-flash-free`)** — `stateJson` applies `no-store`/`nosniff`/`Referrer-Policy`/`X-Frame-Options` to proxied state JSON and Bearer auth uses `constantTimeEqual`; header/auth test added; `npm run verify` passed 41/41. **F5 RESOLVED 2026-12-23 by opencode (`deepseek-v4.1-flash-free`)** — Telegram claim is now processing/done with a 120s lease, `/telegram/update/release` on failure and `/telegram/update/complete` on success preserve retry-safety for 7 days/1000 updates; retry test added; `npm run verify` passed 43/43. **F6 COMPLETED 2026-12-23 by opencode (`deepseek-v4.1-flash-free`)** — two consecutive `npm run verify` passes each passed 43/43 tests, typecheck, Wrangler production dry-run, 0 production dependency vulnerabilities, and whitespace check; evidence logged in `WORK_DONE.md`. All code findings from this review are resolved locally; live Cloudflare/provider/channel/restore gates in sections 11-12 remain open and untested.

1. **Scheduled review can starve unreviewed opportunities (contract breach of section 4).**
   - Where: `src/agent.ts` (`selectPendingAgentOpportunities`, `profileContext`, `runAgent`).
   - Reason: `selectAgentOpportunities` slices to the top 15 first, and only then does `selectPendingAgentOpportunities` filter out items already marked reviewed for that mode. Once the top 15 are reviewed, pending is empty and lower-scored unreviewed items are never selected, never sent to a provider, and never marked. `profileContext`/`runAgent` also select from all opportunities rather than pending ones, so context and review-marking can include already-reviewed items instead of the intended up-to-15 unreviewed set.
   - Required fix: filter unreviewed (for the mode) before ranking/capping, build provider context and review-marking from that pending set, and add a regression test where the top 15 are reviewed and lower-ranked pending items still get selected/reviewed.

2. **Provider timeout does not cancel the underlying request.**
   - Where: `src/providers.ts` (`withTimeout`, `openAICompatible`, `runAI` Cloudflare call).
   - Reason: `Promise.race` rejects on timeout but the `fetch` / `env.AI.run` promise keeps running, so a slow provider can still consume quota/CPU after the router moved on. The doc's timeout guardrail is enforced only at the result layer, not on the request.
   - Required fix: pass an abort mechanism (e.g. `AbortSignal.timeout`/`AbortController` cleared on completion) to `fetch`; handle cancellation for `env.AI.run` where the runtime allows; add a timeout test asserting no late usage/response.

3. **Feed fetch host check is incomplete for internal addresses.**
   - Where: `src/sources.ts` (`discoverConfiguredFeeds`).
   - Reason: the check blocks `localhost`, `*.localhost`, and `*.internal`, but not private/loopback/link-local IP literals (`127.0.0.1`, `10.x`, `172.16-31.x`, `192.168.x`, `169.254.169.254`, `[::1]`, `fc00::/7`, `fe80::/10`) or DNS resolving to those ranges. Section 3 item 6 says internal addresses must not be fetched.
   - Required fix: reject private/loopback/link-local literal hosts (IPv4 and IPv6) before fetch; consider resolving/denying non-public addresses at runtime if the platform permits; add boundary tests.

4. **Private JSON pass-through routes lose hardening headers; bearer check not constant-time.**
   - Where: `src/index.ts` (`GET /api/profile`, `/api/memory`, `/api/usage`, `/api/services`, `/api/policy` raw responses; `validSession` bearer comparison).
   - Reason: these routes forward the DO response with only `Content-Type: application/json`, omitting the `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `X-Frame-Options` headers applied by the `json()` helper, so personal data may be cached by the browser. The `Authorization: Bearer` comparison also uses `===` instead of the constant-time helper used elsewhere.
   - Required fix: route these responses through the hardened JSON helper (or equivalent headers) and compare bearer tokens with `constantTimeEqual`; add a route header test.

5. **Telegram update claim happens before processing success.**
   - Where: `src/telegram-webhook.ts` (`handleTelegramWebhook`).
   - Reason: the update ID is claimed durably before running the agent and sending the reply. If processing or reply delivery fails, Telegram's retry is treated as a duplicate and the message is permanently dropped (webhook returns 503, but retries return `{ok:true, duplicate:true}`).
   - Required fix: either claim only on successful processing (risk duplicate processing) or track a failed/retryable state with a short lease/attempt cap so legitimate retries can reprocess; document the chosen dedup semantics and test failure-then-retry.

Reviewer signature: opencode (model `deepseek-v4.1-flash-free`), 2026-12-23. Findings recorded from a read-only review of the files listed above; no code was changed in that review.
