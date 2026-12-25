# AI Personal Agent & Orchestrator — Reusable Client Feature & Technology Template

> **Template Notice:** This specification is brandless and ready to customize for any client engagement. Replace bracketed placeholders (`[Client Name]`, `[Target Currency]`, `[Primary Domain]`, `[Cloudflare Worker URL]`) during onboarding.

---

## 1. Executive Summary

A private, always-on **AI Orchestrator & Career/Client Operations Platform** for `[Client Name]`.  
It combines a 24/7 cloud workspace, multi-channel messaging (Web Dashboard, Telegram, Gmail, WhatsApp), structured cloud document storage, continuous three-tier memory, vision-based screenshot reading, and an optional scheduled companion worker for heavy browser/research tasks.

- **Ownership & Privacy:** Single-tenant private deployment controlled exclusively by `[Client Name]`.
- **Cost-Efficient Hybrid Design:** Built on serverless edge compute and free-tier-friendly AI routing, scaling cleanly with optional specialized AI models.

---

## 2. Core Features

### A. Private Command Center (Web Dashboard)
- **Strict Auth Gate:** Unauthenticated visitors receive only a minimal sign-in screen; zero workspace UI or data loads prior to login.
- **Session Security:** 8-hour signed `HttpOnly`, `Secure`, `SameSite=Strict` cookies with failed-login throttling and cross-origin protection.
- **7-Tab Workspace:**
  1. **Overview & Agent:** Run task-specific AI workflows and inspect execution history.
  2. **Profile & Memory:** Manage verified facts, approve/revoke memories, inspect short-term context, and directly edit or auto-evolve the persona summary.
  3. **Documents & Vision:** Upload PDF, DOCX, TXT/CSV/MD/JSON, images, audio, or video (max 10 MB) to organized cloud folders, extract text, or run AI Vision/OCR on screenshots.
  4. **Opportunities:** Track jobs, contracts, and client leads with automated fit scoring, deduplication, and scam/floor risk warnings.
  5. **Applications & Drafts:** Manage stages (`review` -> `offer`), draft tailored cover letters, client proposals/SOWs, and portfolio case studies with one-click DOCX and PDF export.
  6. **Communications & Policy:** Draft messages, evaluate pricing/terms against minimum negotiation floors, search or sync Gmail threads, and require explicit approval before sending.
  7. **System & Privacy:** Check component readiness, monitor AI provider health/quotas, inspect mutation audit logs, download/restore AES-256-GCM encrypted backups, or reset workspace state.

### B. Three-Tier Continuous Memory System
1. **Permanent Approved Memory:** Scoped facts (skills, credentials, pricing minimums, negotiation rules, projects) stored cleanly—only owner-approved facts feed AI reasoning.
2. **Shared Short-Term Working Memory:** Unified 30-turn conversation buffer shared across the Web Dashboard and Telegram so discussions continue naturally across devices.
3. **Self-Updating Persona Summary:** Periodically synthesizes conversations and approved facts into an evolving understanding of `[Client Name]`'s communication style, strengths, priorities, and boundaries—helping the agent think and write closer to the owner's voice over time.

### C. Multi-Model AI & Vision Orchestration
Instead of forcing one model to do everything, requests are automatically routed by task complexity:
- **Fast Chat & Triage:** Lightweight fast model for instant conversation and low quota usage.
- **Deep Reasoning & Drafting:** High-capability reasoning model for client proposals, contract evaluations, negotiation analysis, and persona synthesis.
- **Multimodal Media Intelligence:** Reads uploaded images (`PNG`/`JPEG`/`WebP`), scanned PDFs, audio/voice notes, and short videos (up to 4 MB inline via Gemini native `inline_data` or Workers AI Vision/Whisper up to 1.5 MB), transferring extracted details directly into chat context and the Opportunity pipeline.
- **Built-in Guardrails:** Per-provider daily quota reservations, spending caps (paid failover disabled by default), request timeouts, and automatic circuit breakers.

### D. Automated Cloud Document Organization (Google Drive)
- Connects securely via OAuth (`drive.file` scope—zero third-party bucket billing required).
- Automatically creates a dedicated `[Workspace Root]` folder with structured category subfolders:
  - `01 - Resumes & CVs`
  - `02 - Certificates & Credentials`
  - `03 - Portfolio & Case Studies`
  - `04 - Working & Misc`
  - `05 - Active Contracts & Clients`
- Persists resolved folder IDs in Durable Object state (with automatic stale-cache recovery) to avoid redundant API lookups, tracks numbered document versions, and includes a one-click **Organize Drive folders** tool to tidy legacy uploads without breaking links or file IDs.

### E. Two-Way Communications & 1-Tap Approval Cockpit
- **Telegram Bot, Multimedia Uploads & 1-Tap Decision Cards:** Private owner-only chat accepting text, commands, photos, PDFs, DOCX, TXT/CSV/MD/JSON, audio/voice notes, and videos (up to 10 MB archived to Google Drive; `<= 4 MB` analyzed by AI/OCR/transcription with `extraContext`), plus `/career`, `/outsourcing`, `/portfolio`, `/drafts`, `/approve`, `/reject`, `/remember`, `/memories`, `/persona`, `/evolve`, `/drive`, `/inbox`, `/reset`, and interactive inline buttons (**Approve & Send**, **Shortlist**, **Revise**, **Reject**).
- **High-Fit Auto-Briefing:** Automatically prepares tailored response drafts and concise "why it fits / rate & risk check" briefings for top-scoring (`>= 65`, non-scam) opportunities while summarizing lower-priority leads cleanly to preserve AI quota.
- **Gmail Two-Way Threading & Watcher:** Drafts and sends threaded owner-approved emails (`In-Reply-To` / `References` / `threadId`, up to 3 Drive attachments), polls *only* active tracked client threads and curated reputable job-alert domains (saving API/LLM quota via a persistent deduplication cursor), evaluates inbound pricing offers against minimum floors, and pushes threaded counter-reply drafts to Telegram for 1-tap approval.
- **WhatsApp / Resend Ready:** Optional client outreach adapters and domain-verified transactional email.
- **Human-in-the-Loop Safety:** No outbound email, client message, or binding contract acceptance is ever triggered automatically without explicit owner approval.

### F. Automated Lead Discovery & Reliable Companion Runner Support
- **Built-in Public Discovery & Pre-LLM Filtering:** Scheduled cron triggers scan configured RSS/Atom feeds and open job APIs (`RemoteOK`, `Remotive`, `Arbeitnow`), deduplicate URLs, deterministically discard spam/unpaid/expired listings and offers beyond a configurable tolerance below `[Minimum Rate/Salary] [Target Currency]` before spending AI quota, score remaining leads, and flag negotiable tolerance-zone items.
- **Companion Tool Runner API & Dead-Man's Switch (`POST /api/opportunities/batch`, `/api/companion/heartbeat`):** Ready for any external scheduled workstation/browser agent to pull live `[Client Name]` profile/persona context, push batches of curated leads, and report portal cookie health—automatically alerting the owner on Telegram immediately if cookies expire or if the companion runner goes silent past its configured schedule window.

---

## 3. Technology Stack

| Layer | Technology Used | Purpose |
|---|---|---|
| **Runtime & Compute** | Cloudflare Workers (TypeScript, ESM) | 24/7 serverless API, auth gate, scheduling, and AI orchestration |
| **Database & State** | Cloudflare Durable Objects (SQLite-backed) | Strongly consistent JSON storage, atomic rate/claim locks, memory, pipeline state |
| **Document Storage** | Google Drive API v3 (OAuth 2.0) | Categorized cloud document storage with version tracking |
| **Email Transport** | Gmail API v3 (OAuth 2.0 MIME) + Resend fallback | Inbox search/read and attachment-capable outbound email |
| **Chat Interface** | Telegram Bot API (Secret Webhook) + Web SPA | Mobile-first owner control and notification delivery |
| **AI & Vision Engine** | Cloudflare Workers AI + OpenAI-Compatible & Gemini Native Routing | Multi-model task routing (8B fast, 70B reasoning, Llama 3.2 Vision, Whisper audio, Gemini native multimodal `inline_data`) |
| **Document Processing** | `unpdf` (PDF parsing), `fflate` (DOCX ZIP/XML), pure-TS PDF 1.4 export, Web Crypto (`AES-256-GCM`) | Text extraction, DOCX & PDF export generation, encrypted state backup/restore |
| **Quality & CI** | Vitest, TypeScript (`tsc`), Wrangler CLI, GitHub Actions | Automated unit tests, strict type verification, bundle validation |

---

## 4. Client Rebranding & Customization Checklist

When deploying this template for a new client:
1. Update the workspace brand/title strings (`src/dashboard.ts`) and default root Drive folder name (`src/google-drive.ts`).
2. Seed the client's initial profile, service packages, target markets, and `[Target Currency]` salary/project minimums (`src/state.ts`, `wrangler.jsonc`).
3. Provision dedicated runtime secrets in Cloudflare (`ADMIN_TOKEN`, Google OAuth credentials, Telegram Bot credentials, and optional external AI/Vision API keys).
4. Enable desired scheduled features (`AGENT_ENABLED`, `OPEN_JOB_APIS_ENABLED`, `GMAIL_ENABLED`, `VISION_PROVIDER_ENABLED`) and attach optional scheduled companion feeders if browser-gated portals are required.
