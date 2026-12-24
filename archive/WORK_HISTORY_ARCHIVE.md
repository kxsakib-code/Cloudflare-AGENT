# Personal Agent — Archived Work History (Superseded / Completed Pre-Bundle 5)

> **Archive Notice:** This file stores completed foundations and superseded pre-R2-migration milestones moved out of root `WORK_DONE.md` and `WORK_NEEDED.md` so active chats stay focused on `CHEAT_SHEET_BY_AI_STUDIO.md`, `ARCHITECTURE.md`, and open tasks only. Do **not** treat references here (such as legacy R2 bucket notes or older test counts) as current architecture.

---

## Completed Foundations Snapshot (Archived from `WORK_NEEDED.md`)

- [x] Core Cloudflare Worker, SQLite Durable Object, signed 8-hour HttpOnly session auth, and server-side dashboard login gate.
- [x] Zero-R2 Google Drive API v3 (`drive.file` scope) + auto-created `Personal Agent/` root and numbered category subfolders (`01`–`05`) + `/api/documents/organize` & Telegram `/drive organize`.
- [x] Three-tier memory system: approved permanent memory, shared 30-turn cross-channel working memory (`Dashboard` + `Telegram`), and self-updating evolving persona synthesis (`src/persona.ts`, `/persona`, `/evolve`).
- [x] Task-based AI router (`8B` fast chat vs `70B`/external reasoning & drafting) + image/screenshot Vision adapter (`src/vision.ts`, `/api/vision/analyze`).
- [x] Gmail API v3 MIME send/read (`src/gmail.ts`), Resend fallback, Telegram two-way bot (`/remember`, `/memories`, `/reset`, `/drive`, `/inbox`), and WhatsApp basic outbound adapter.
- [x] Open Job API discovery (`RemoteOK`, `Remotive`, `Arbeitnow`), RSS/Atom feeds, opportunity scoring/BDT floor checks, and companion batch ingestion (`POST /api/opportunities/batch` + `scripts/feed-opportunity.mjs`).
- [x] Encrypted AES-256-GCM state backup/restore (PBKDF2 100k Workers cap) and resumable job queue (`src/jobs.ts`).
- [x] Universal execution rules (`CHEAT_SHEET_BY_AI_STUDIO.md`), brandless client template (`FEATURES_AND_TECH_TEMPLATE.md`), and updated `ARCHITECTURE.md` with Locked Decisions.
- [x] **Priority Bundle 1:** Durable Object Drive folder ID caching with 404 self-healing, `05 - Active Contracts & Clients/` (`contract` category), and deterministic `-15%` floor / scam / unpaid / expired pre-LLM opportunity filter.
- [x] **Priority Bundle 2:** High-fit persuasion brief & auto-drafting (`score >= 65`, max 3 per cron run) + 1-tap Telegram inline cockpit (`callback_query` Approve & Send / Revise / Reject / Shortlist, `/drafts`, `/approve`, `/reject`, channel-readiness guards, and idempotent callback handling).
- [x] **Priority Bundle 3:** Two-way Gmail MIME threading (`threadId`, `In-Reply-To`, `References`), quota-saving Durable Object `processedMessageIds` watcher polling tracked threads + curated reputable job-alert domains (`remoteok.com`, `remotive.com`, `weworkremotely.com`, `wellfound.com`, `himalayas.app`, `workingnomads.com`, `toptal.com`, `upwork.com`, `fiverr.com`, `linkedin.com`, `indeed.com`, `glassdoor.com`, `bdjobs.com`, `chakri.com`), offer evaluation against `NegotiationPolicy`, Telegram counter-draft cards, `/api/gmail/sync`, and `/inbox sync`.
- [x] **Priority Bundle 4:** Companion Heartbeat API (`GET/POST /api/companion/heartbeat`), immediate Telegram cookie/error alerts, cron 24h Dead-Man's Switch watchdog (`checkCompanionHealth` with 12h repeat cooldown), `/api/diagnostics` telemetry, and upgraded `scripts/feed-opportunity.mjs` (`--sync-context`, `--heartbeat-only`, auto-heartbeat).

---

## Pre-Bundle 1 Implementation Detail (2026-12-23 — Zero-R2 Google Drive, 3-Tier Memory, Vision, Gmail & Docs)

- **Google Drive Storage & Auto-Organization (`src/google-drive.ts`, `src/documents.ts`):** Removed all Cloudflare R2 bindings (eliminating credit-card dependency) and integrated Google Drive API v3 (`drive.file` scope). Uploads auto-create `Personal Agent/` and organize files into `01 - Resumes & CVs`, `02 - Certificates & Credentials`, `03 - Portfolio & Case Studies`, and `04 - Working & Misc`. Added `POST /api/documents/organize`, Dashboard **Organize Drive folders**, and Telegram `/drive organize` to sort legacy files cleanly without breaking file IDs.
- **Server-Gated Dashboard (`src/dashboard.ts`, `src/index.ts`):** Replaced the unauthenticated view with a strict server-gated login card (`dashboardHtml(false)`) that exposes zero workspace HTML or API URLs until authenticated, backed by a clean 7-tab workspace (`dashboardHtml(true)`), toast feedback, loading states, and zero `innerHTML` sinks.
- **Three-Tier Memory (`src/state.ts`, `src/agent.ts`, `src/persona.ts`, `src/providers.ts`):** Unified short-term working memory (last 30 turns) across both Dashboard and Telegram, added approved permanent memory creation via `/remember`, and built an evolving owner **Persona Summary** that auto-consolidates every 6 turns (or on-demand via `/evolve` and `POST /api/persona/consolidate`).
- **Task-Based AI & Vision Routing (`src/providers.ts`, `src/vision.ts`):** Routed light chat to Workers AI 8B, heavy reasoning/proposals/drafts to Workers AI 70B or optional external reasoning models (`REASONING_PREFER_EXTERNAL`), and image/screenshot OCR to external vision providers or Workers AI Llama 3.2 Vision via `POST /api/vision/analyze` + a one-click Dashboard **Send text to Opportunities** flow.
- **Gmail API, Open Job APIs & Agent 2 Companion Feeder (`src/gmail.ts`, `src/sources.ts`, `scripts/feed-opportunity.mjs`):** Added RFC 2822 MIME Gmail sending (with Drive attachments) and inbox search/read (`GET /api/gmail/messages`, Telegram `/inbox`, Dashboard inbox checker), gated public API discovery (`RemoteOK`, `Remotive`, `Arbeitnow`), and batch companion ingestion (`POST /api/opportunities/batch` + `scripts/feed-opportunity.mjs`).

---

## Historical Pre-Migration Audit Lineage (Superseded)

Early 2026-12-23 milestones (Foundation, R2 Private Document Onboarding, Approved-Memory, Opportunity Pipeline, Phone Dashboard, Profile Intelligence, Public-Feed Discovery, Application Pipeline, Negotiation Policy, Provider Hardening, Failover & Negotiation Correctness, Production Security & Privacy Hardening, Safer Manual Intake, Production-Readiness Cycle, Offline Local Development, Document Lineage, Owner-Only Telegram Channel, Resend Email, F1–F6 Architecture Review Fixes, Retention & Encrypted Backup Lifecycle, Bounded Resumable Agent-Job Queue, and Connector Policy/Deployment Manual) have been consolidated into the current Zero-R2 Google Drive codebase documented in `ARCHITECTURE.md` and root `WORK_DONE.md`.
