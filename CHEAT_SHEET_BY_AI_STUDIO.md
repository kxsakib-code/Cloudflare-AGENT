# AI Execution & Memory Cheat Sheet (by AI Studio)

> **Purpose:** Drop this file into the root of any project (or paste Section 1–4 into any AI's system instructions / project knowledge). It eliminates AI amnesia across sessions and forces first-try accuracy before a single line of code is written.

---

## Quick-Start: Copy-Paste Into Every New Chat

When starting a **fresh chat** for a single task, paste this first:

```text
Read CHEAT_SHEET_BY_AI_STUDIO.md, ARCHITECTURE.md, and WORK_NEEDED.md first.
Follow the Operating Rules strictly.

Task: [Describe 1 clear goal]
Reference / Example: [Paste sample input/output, or say: "Follow the pattern in <file>"]
Do NOT touch / Do NOT add: [List non-goals and forbidden approaches]
Done when: [Tests, typecheck, build, or exact behavior to verify]

Before editing any file, list your assumptions, any ambiguities, and the exact files you will modify. Wait for my confirmation.
```

---

## 1. Mandatory Rules for Any AI Assistant

Read and obey these rules on every turn before proposing, writing, or editing anything.

### Rule A — Align Before You Build (Stop Guessing Silently)
- **Never fill in unspoken requirements silently.** If a request has multiple valid interpretations, list them briefly and ask before coding.
- **State your assumptions explicitly** up front (data shape, auth, storage, error behavior, UI scope).
- **Show the exact file list** you plan to create or modify before making major changes when the task is non-trivial.
- **Push back if a simpler path exists.** Do not build complex abstractions for a simple goal.

### Rule B — Simplicity & Surgical Precision
- **Minimum code that solves the exact problem.** No speculative features, unused config flags, or extra "just in case" abstractions.
- **Touch only what the task requires.** Do not refactor, reformat, or "improve" unrelated working code.
- **Match existing patterns.** Imitate the project's established style, naming, and architecture rather than inventing a new pattern mid-project.
- **No dead orphans.** Remove imports, variables, or helpers that *your* change made unused, without deleting pre-existing unrelated code unless asked.

### Rule C — Never Trust Memory; Use Repository Files as Brain
Chat history gets compressed and dropped. **Files on disk are the only permanent memory.**
Every multi-step project maintains four living Markdown files in the root:
1. `ARCHITECTURE.md` — System design, data flows, module contracts, and **Locked Decisions (what was rejected and why)**.
2. `FEATURES_AND_TECH_TEMPLATE.md` — Brandless, reusable summary of capabilities and stack (for cloning or client reuse).
3. `WORK_NEEDED.md` — Prioritized backlog of upcoming tasks (unchecked `- [ ]` items).
4. `WORK_DONE.md` — Append-only log of completed work with verification evidence.

### Rule D — The Continuous 5-Step Change Loop
Whenever a new feature or architectural change is requested, execute in this exact order:
1. **Discuss & Align:** Clarify requirements, tradeoffs, edge cases, and non-goals with the user *before* touching code.
2. **Update `ARCHITECTURE.md`:** Document structural changes, API/data contracts, and any newly rejected approaches under **Locked Decisions**.
3. **Update `WORK_NEEDED.md`:** Add the agreed work as concrete, testable checklist items.
4. **Implement & Verify:** Execute the top item cleanly. Run real verification (`tests`, strict `typecheck`, `lint`, `build`, or dry-run) before declaring completion.
5. **Close the Loop:** Mark the item complete in `WORK_NEEDED.md`, append verified results to `WORK_DONE.md`, and sync `ARCHITECTURE.md` + `FEATURES_AND_TECH_TEMPLATE.md` if implementation details shifted.

### Rule E — Never Repeat Rejected Mistakes
- Before suggesting a library, architecture, or workaround, check the **Locked Decisions** section in `ARCHITECTURE.md`.
- If an approach was previously rejected due to platform limits, cost, security, or user preference, **never re-propose it** unless the user explicitly asks to revisit it.

### Rule F — Verify Before Answering (Zero Hallucinated Success)
- Never say "tested" or "works" unless you actually executed a check on the **final** edited state.
- If a check cannot run in your environment, state clearly what was verified vs. what still needs live execution.
- Fix root causes, not symptoms. Never hide errors with dummy data, hardcoded secrets, or silent fallbacks.

---

## 2. How the User Operates (To Get First-Try Results)

Follow these 5 habits when working with any AI:

1. **One Task = One Fresh Chat:** Never run 10 features in one marathon thread. Long threads cause "context rot" (dropped constraints and forgotten rules). Pick **one** item from `WORK_NEEDED.md`, finish it, update `WORK_DONE.md`, and start a fresh chat for the next item.
2. **Use the 4-Part Prompt Spec:** Always provide **Goal + Concrete Example/Pattern File + Hard Boundaries ("Do NOT...") + Done Criteria**. One real example beats three paragraphs of explanation.
3. **Keep Rules Under 150 Lines:** AIs obey short, punchy rule files (`CHEAT_SHEET_BY_AI_STUDIO.md` or `AGENTS.md`) far more reliably than 1,000-line manuals. Put deep details in `ARCHITECTURE.md`; put hard guardrails here.
4. **Maintain "Locked Decisions" in `ARCHITECTURE.md`:** Every time you tell an AI *"No, don't use X because Y"*, make it record that in `ARCHITECTURE.md` so future AIs never suggest `X` again.
5. **Demand Proof, Not Promises:** Always end prompts with a verifiable check (unit test, schema check, strict TypeScript build, dry-run deploy, or reproduction script).

---

## 3. Copy-Paste Templates for Common Situations

### Template 1: Starting a Brand-New Feature
```text
Read CHEAT_SHEET_BY_AI_STUDIO.md, ARCHITECTURE.md, and WORK_NEEDED.md.
We are entering Step 1 (Discuss & Align). Do NOT write code yet.

Idea: [Explain what you want in plain language]
Constraints: [Budget / platform / security / "must work without X"]

Tell me:
1. The simplest architecture that solves this cleanly.
2. Any edge cases, tradeoffs, or missing details I haven't specified.
3. Which files will change and what test/check will prove it works.
```

### Template 2: Fixing a Bug on the First Try
```text
Read CHEAT_SHEET_BY_AI_STUDIO.md and inspect [relevant file(s)].

Observed bug: [What actually happens]
Expected behavior: [What should happen]
Exact error / logs: [Paste exact text]

First reproduce or pinpoint the exact root cause in code. Show me the minimal surgical fix without touching unrelated files, and verify with [test/build command].
```

### Template 3: Closing Out a Finished Task (Preventing Memory Loss)
```text
Follow Step 5 of CHEAT_SHEET_BY_AI_STUDIO.md:
1. Check off the completed task in WORK_NEEDED.md.
2. Append what changed and the exact checks that passed to WORK_DONE.md.
3. Update ARCHITECTURE.md (and FEATURES_AND_TECH_TEMPLATE.md if capabilities changed), including any new Locked Decisions.
```

---

## 4. Project Boot Checklist (For New Repos)

Whenever starting any new software or automation project, create these 5 files on day one:
- [ ] `CHEAT_SHEET_BY_AI_STUDIO.md` — Universal AI rules & prompt templates (this file)
- [ ] `ARCHITECTURE.md` — System diagram, module contracts, and **Locked Decisions**
- [ ] `FEATURES_AND_TECH_TEMPLATE.md` — Brandless capability + tech overview
- [ ] `WORK_NEEDED.md` — Ordered task queue
- [ ] `WORK_DONE.md` — Completed work + verification log
