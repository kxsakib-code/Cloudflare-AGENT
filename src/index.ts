import { processGmailInboxWatch, runAgent, scheduledRun, summarizeAgentRuns } from "./agent";
import { stateStub, PersonalAgentState } from "./state";
import type { AgentRunRequest, Env, AgentMode, NegotiationPolicy, ServicePackage } from "./types";
import { deleteDocument, downloadDocument, listDocuments, organizeDocumentsInDrive, uploadDocument } from "./documents";
import { listOpportunities, normalizeOpportunityUrl, PreFilterRejectedError, saveOpportunity, updateOpportunity } from "./opportunities";
import { dashboardHtml } from "./dashboard";
import { analyzeProfileText } from "./profile-analysis";
import { createApplication, listApplications, updateApplication } from "./applications";
import { draftApplicationMaterials } from "./drafts";
import { approveAndSend, createCommunicationDraft, evaluateNegotiation, listCommunications } from "./communications";
import { boundRequestBody, constantTimeEqual, createSession, isSameOrigin, verifySession } from "./security";
import { extractDocumentText } from "./document-text";
import { validateProfile } from "./profile";
import { draftProposal } from "./proposals";
import { createDocx } from "./docx-export";
import { createPdf } from "./pdf-export";
import { draftPortfolioCaseStudy } from "./portfolio";
import { handleTelegramWebhook } from "./telegram-webhook";
import { decryptBackup, encryptBackup, exportBackupPayload, restoreBackupPayload, validateRetentionPolicy } from "./backup";
import { createJob, listJobs, runJob } from "./jobs";
import { deleteDriveFile, isGoogleDriveConfigured } from "./google-drive";
import { isGmailConfigured, listRecentGmailMessages } from "./gmail";
import { consolidatePersona } from "./persona";
import { analyzeImage } from "./vision";
import { notifyTelegramBrief } from "./notifications";

export { PersonalAgentState };

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" } });
}

function stateJson(response: Response): Response {
  return new Response(response.body, { status: response.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" } });
}

function decodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new Error("Invalid URL encoding");
  }
}

function stringList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.length > 30 || value.some((item) => typeof item !== "string" || !item.trim() || item.length > 300)) throw new Error(`${name} must be a list of at most 30 strings`);
  return value.map((item) => item.trim());
}

export function validateServicePackage(value: unknown): Omit<ServicePackage, "id" | "createdAt" | "updatedAt"> {
  if (!value || typeof value !== "object") throw new Error("service package must be an object");
  const item = value as Record<string, unknown>;
  if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 200 || typeof item.description !== "string" || item.description.length > 4000 || typeof item.minimumPriceBDT !== "number" || !Number.isFinite(item.minimumPriceBDT) || item.minimumPriceBDT < 0 || item.minimumPriceBDT > 1000000000 || typeof item.active !== "boolean") throw new Error("invalid service package fields");
  return { name: item.name.trim(), description: item.description.trim(), deliverables: stringList(item.deliverables, "deliverables"), targetMarkets: stringList(item.targetMarkets, "targetMarkets"), minimumPriceBDT: item.minimumPriceBDT, active: item.active };
}

export function validateNegotiationPolicy(value: unknown): NegotiationPolicy {
  if (!value || typeof value !== "object") throw new Error("negotiation policy must be an object");
  const item = value as Record<string, unknown>;
  if (typeof item.minimumMonthlySalaryBDT !== "number" || !Number.isFinite(item.minimumMonthlySalaryBDT) || item.minimumMonthlySalaryBDT < 0 || typeof item.minimumProjectValueBDT !== "number" || !Number.isFinite(item.minimumProjectValueBDT) || item.minimumProjectValueBDT < 0 || !Number.isInteger(item.minimumProjectDurationDays) || Number(item.minimumProjectDurationDays) < 1 || Number(item.minimumProjectDurationDays) > 3650) throw new Error("invalid negotiation policy floors or duration");
  return { minimumMonthlySalaryBDT: item.minimumMonthlySalaryBDT, minimumProjectValueBDT: item.minimumProjectValueBDT, minimumProjectDurationDays: Number(item.minimumProjectDurationDays), allowedTopics: stringList(item.allowedTopics, "allowedTopics"), requireApprovalFor: stringList(item.requireApprovalFor, "requireApprovalFor") };
}

async function validSession(request: Request, env: Env): Promise<boolean> {
  const authorization = request.headers.get("Authorization");
  if (env.ADMIN_TOKEN && authorization && constantTimeEqual(authorization, `Bearer ${env.ADMIN_TOKEN}`)) return true;
  const value = request.headers.get("Cookie")?.match(/(?:^|; )agent_session=([^;]+)/)?.[1];
  return Boolean(env.ADMIN_TOKEN && await verifySession(value, env.ADMIN_TOKEN));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
    const incomingUrl = new URL(request.url);
    const requestLimit = incomingUrl.pathname === "/api/documents"
      ? 10 * 1024 * 1024 + 64 * 1024
      : incomingUrl.pathname === "/api/vision/analyze"
        ? 4 * 1024 * 1024 + 64 * 1024
        : incomingUrl.pathname === "/api/backup/restore"
          ? 20 * 1024 * 1024 + 64 * 1024
          : incomingUrl.pathname === "/api/opportunities/batch"
            ? 256 * 1024
            : 64 * 1024;
    const bounded = await boundRequestBody(request, requestLimit);
    if (!bounded) return json({ error: "Request body exceeds the endpoint size limit" }, 413);
    request = bounded;
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      const stateResponse = await stateStub(env).fetch("https://state/health");
      const ready = stateResponse.ok && Boolean(env.ADMIN_TOKEN);
      return json({
        ok: ready,
        components: {
          worker: true,
          durableState: stateResponse.ok,
          authenticationConfigured: Boolean(env.ADMIN_TOKEN),
          storageBackend: "google-drive",
          storageConfigured: isGoogleDriveConfigured(env),
          gmailConfigured: isGmailConfigured(env),
          openJobApisEnabled: (env.OPEN_JOB_APIS_ENABLED || "").toLowerCase() === "true",
          visionConfigured: Boolean(
            env.AI ||
            ((env.VISION_PROVIDER_ENABLED || "").toLowerCase() === "true" && env.VISION_PROVIDER_API_KEY && env.VISION_PROVIDER_BASE_URL && env.VISION_PROVIDER_MODEL) ||
            ((env.FREE_FALLBACK_A_ENABLED || "").toLowerCase() === "true" && env.FREE_FALLBACK_A_API_KEY && env.FREE_FALLBACK_A_BASE_URL && env.FREE_FALLBACK_A_MODEL) ||
            ((env.FREE_FALLBACK_B_ENABLED || "").toLowerCase() === "true" && env.FREE_FALLBACK_B_API_KEY && env.FREE_FALLBACK_B_BASE_URL && env.FREE_FALLBACK_B_MODEL)
          )
        }
      }, ready ? 200 : 503);
    }
    if (url.pathname === "/dashboard") {
      const authenticated = (env.REQUIRE_AUTH ?? "true").toLowerCase() !== "true" || await validSession(request, env);
      return new Response(dashboardHtml(authenticated), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" } });
    }
    if (url.pathname === "/api/session" && request.method === "POST") {
      if (!isSameOrigin(request)) return json({ error: "Cross-origin request rejected" }, 403);
      if (!env.ADMIN_TOKEN) return json({ error: "ADMIN_TOKEN is not configured" }, 503);
      const attemptResponse = await stateStub(env).fetch("https://state/auth/attempt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ success: false }) });
      const attempt = await attemptResponse.json() as { allowed: boolean; retryAfterSeconds?: number };
      if (!attempt.allowed) return new Response(JSON.stringify({ error: "Too many sign-in attempts; try again later." }), { status: 429, headers: { "Content-Type": "application/json", "Retry-After": String(attempt.retryAfterSeconds || 900), "Cache-Control": "no-store" } });
      const body = await request.json().catch(() => ({})) as { token?: string };
      if (!body.token || !constantTimeEqual(body.token, env.ADMIN_TOKEN)) return json({ error: "Invalid credentials" }, 401);
      await stateStub(env).fetch("https://state/auth/attempt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ success: true }) });
      const session = await createSession(env.ADMIN_TOKEN);
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Set-Cookie": `agent_session=${session.value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800` } });
    }
    if (url.pathname === "/api/session" && request.method === "DELETE") {
      if (!isSameOrigin(request)) return json({ error: "Cross-origin request rejected" }, 403);
      return new Response(null, { status: 204, headers: { "Set-Cookie": "agent_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0", "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/api/telegram/webhook" && request.method === "POST") return await handleTelegramWebhook(request, env);
    if ((env.REQUIRE_AUTH ?? "true").toLowerCase() === "true" && !(await validSession(request, env))) return json({ error: "Unauthorized" }, 401);
    if (request.method !== "GET" && request.method !== "HEAD" && !isSameOrigin(request)) return json({ error: "Cross-origin request rejected" }, 403);
    if (url.pathname.startsWith("/api/") && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      const expensive = ["/api/agent/run", "/api/profile/analyze", "/api/applications/draft", "/api/proposals/draft", "/api/portfolio/draft", "/api/backup/export", "/api/backup/restore", "/api/persona/consolidate", "/api/vision/analyze"].includes(url.pathname) || (url.pathname.startsWith("/api/jobs/") && url.pathname.endsWith("/run")) || url.pathname.endsWith("/extract") || url.pathname.endsWith("/send");
      const rate = await stateStub(env).fetch("https://state/rate-limit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: expensive ? "owner-expensive" : "owner-mutating", limit: expensive ? 10 : 120, windowMs: expensive ? 15 * 60 * 1000 : 60 * 1000 }) });
      if (!rate.ok) {
        const result = await rate.json() as { retryAfterSeconds?: number };
        return new Response(JSON.stringify({ error: "Too many requests; retry later." }), { status: 429, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": String(result.retryAfterSeconds || 60) } });
      }
    }
    if (url.pathname === "/api/profile") {
      if (request.method === "PUT") {
        try {
          const profile = validateProfile(await request.json());
          const response = await stateStub(env).fetch("https://state/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
          return stateJson(response);
        } catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid profile" }, 400); }
      }
      const response = await stateStub(env).fetch("https://state/profile");
      return stateJson(response);
    }
    if (url.pathname === "/api/memory" && ["GET", "POST", "PATCH"].includes(request.method)) {
      if (request.method === "POST" || request.method === "PATCH") {
        try {
          const body = await request.json() as Record<string, unknown>;
          const categories = ["identity", "professional_profile", "technical_skills", "certificates", "education", "work_history", "projects", "portfolio", "career_preferences", "salary_preferences", "communication_style", "negotiation_rules", "client_leads", "job_applications", "service_packages", "project_history"];
          const scopes = ["career", "clients", "services", "applications", "projects", "profile"];
          if (request.method === "POST" && (typeof body.content !== "string" || !body.content.trim() || body.content.length > 5000 || typeof body.category !== "string" || !categories.includes(body.category) || (body.scope !== undefined && !scopes.includes(String(body.scope))))) return json({ error: "Invalid or oversized memory entry" }, 400);
          if (request.method === "PATCH" && (typeof body.id !== "string" || body.id.length > 100 || (body.content !== undefined && (typeof body.content !== "string" || !body.content.trim() || body.content.length > 5000)) || (body.category !== undefined && (typeof body.category !== "string" || !categories.includes(body.category))))) return json({ error: "Invalid memory update" }, 400);
          const payload = request.method === "POST" ? { ...body, approved: false } : body;
          const forwarded = new Request("https://state/memory", { method: request.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
          const response = await stateStub(env).fetch(forwarded);
          return stateJson(response);
        } catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid memory request" }, 400); }
      }
      const response = await stateStub(env).fetch("https://state/memory");
      return stateJson(response);
    }
    if (url.pathname === "/api/memory/short-term" && (request.method === "GET" || request.method === "DELETE")) {
      const response = await stateStub(env).fetch("https://state/memory/short-term", { method: request.method });
      return stateJson(response);
    }
    if (url.pathname === "/api/persona" && (request.method === "GET" || request.method === "PUT")) {
      let bodyText: string | undefined;
      if (request.method === "PUT") {
        try {
          const parsed = await request.json();
          bodyText = JSON.stringify(parsed);
        } catch {
          return json({ error: "Invalid persona JSON body" }, 400);
        }
      }
      const response = await stateStub(env).fetch("https://state/persona", {
        method: request.method,
        headers: request.method === "PUT" ? { "Content-Type": "application/json" } : undefined,
        body: bodyText
      });
      return stateJson(response);
    }
    if (url.pathname === "/api/persona/consolidate" && request.method === "POST") {
      try { return json(await consolidatePersona(env)); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "Persona synthesis failed" }, 400); }
    }
    if (url.pathname === "/api/usage" && request.method === "GET") {
      const response = await stateStub(env).fetch("https://state/usage");
      return stateJson(response);
    }
    if (url.pathname === "/api/runs" && request.method === "GET") {
      const response = await stateStub(env).fetch("https://state/runs");
      return stateJson(response);
    }
    if (url.pathname === "/api/audit" && request.method === "GET") {
      const response = await stateStub(env).fetch("https://state/audit");
      return stateJson(response);
    }
    if (url.pathname === "/api/diagnostics" && request.method === "GET") {
      const [usageResponse, providersResponse, runsResponse, companionResponse] = await Promise.all([
        stateStub(env).fetch("https://state/usage"),
        stateStub(env).fetch("https://state/provider-health"),
        stateStub(env).fetch("https://state/runs"),
        stateStub(env).fetch("https://state/companion/heartbeat")
      ]);
      const runs = await runsResponse.json<import("./types").AgentRunRecord[]>();
      const companion = await companionResponse.json<{ runners?: import("./types").CompanionHeartbeat[] }>();
      return json({
        usageToday: await usageResponse.json(),
        providerHealth: await providersResponse.json(),
        recentRunSummary: summarizeAgentRuns(runs),
        companionRunners: companion.runners || [],
        paidFailoverEnabled: (env.PAID_FAILOVER_ENABLED || "").toLowerCase() === "true",
        checkedAt: new Date().toISOString()
      });
    }
    if (url.pathname === "/api/data/export" && request.method === "GET") {
      const response = await stateStub(env).fetch("https://state/data/export");
      return new Response(response.body, { status: response.status, headers: { "Content-Type": "application/json", "Content-Disposition": "attachment; filename=personal-agent-data-export.json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" } });
    }
    if (url.pathname === "/api/data" && request.method === "DELETE") {
      const documents = await listDocuments(env);
      for (const document of documents) await deleteDriveFile(env, document.key);
      const response = await stateStub(env).fetch("https://state/data/reset", { method: "POST" });
      if (!response.ok) return json({ error: "Google Drive files removed, but state reset failed; contact the administrator before retrying." }, 500);
      return json({ ok: true, message: "Profile, memories, metadata, pipeline, and private document objects were deleted." });
    }
    if (url.pathname === "/api/documents" && request.method === "GET") return json(await listDocuments(env));
    if (url.pathname === "/api/documents" && request.method === "POST") {
      try { return json(await uploadDocument(request, env), 201); }
      catch (error) { return json({ error: String(error instanceof Error ? error.message : error) }, 400); }
    }
    if (url.pathname === "/api/documents/organize" && request.method === "POST") {
      try { return json(await organizeDocumentsInDrive(env)); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "Drive organization failed" }, 400); }
    }
    const docDownloadMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/download$/);
    if (docDownloadMatch && request.method === "GET") {
      try { return await downloadDocument(decodeSegment(docDownloadMatch[1]), env); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid document request" }, 400); }
    }
    const docExtractMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/extract$/);
    if (docExtractMatch && request.method === "POST") {
      try { return json(await extractDocumentText(env, decodeSegment(docExtractMatch[1]))); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "Document extraction failed" }, 400); }
    }
    if (url.pathname === "/api/profile/analyze" && request.method === "POST") {
      try {
        const body = await request.json() as { text?: string };
        if (!body || typeof body.text !== "string" || !body.text.trim() || body.text.length > 30000) return json({ error: "Profile text is required and limited to 30,000 characters" }, 400);
        return json(await analyzeProfileText(env, body.text || ""));
      } catch (error) {
        return json({ error: String(error instanceof Error ? error.message : error) }, 400);
      }
    }
    const docDeleteMatch = url.pathname.match(/^\/api\/documents\/([^/]+)$/);
    if (docDeleteMatch && request.method === "DELETE") {
      try {
        await deleteDocument(decodeSegment(docDeleteMatch[1]), env);
        return json({ ok: true });
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Document deletion failed" }, 400);
      }
    }
    if (url.pathname === "/api/vision/analyze" && request.method === "POST") {
      try {
        const form = await request.formData();
        const file = form.get("file");
        if (!(file instanceof File)) return json({ error: "image file is required" }, 400);
        const prompt = typeof form.get("prompt") === "string" ? String(form.get("prompt")) : undefined;
        const bytes = new Uint8Array(await file.arrayBuffer());
        return json(await analyzeImage(env, { bytes, mimeType: file.type || undefined, prompt }));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Image analysis failed" }, 400);
      }
    }
    if (url.pathname === "/api/opportunities" && request.method === "GET") return json(await listOpportunities(env));
    if (url.pathname === "/api/opportunities" && request.method === "PATCH") {
      try { return json(await updateOpportunity(env, await request.json())); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "Opportunity update failed" }, 400); }
    }
    if (url.pathname === "/api/opportunities" && request.method === "POST") {
      try { return json(await saveOpportunity(env, await request.json()), 201); }
      catch (error) {
        if (error instanceof PreFilterRejectedError) {
          return json({ discarded: true, reason: error.reason, error: error.message }, 422);
        }
        return json({ error: String(error instanceof Error ? error.message : error) }, 400);
      }
    }
    if (url.pathname === "/api/opportunities/batch" && request.method === "POST") {
      try {
        const raw = await request.json() as unknown;
        const list = Array.isArray(raw) ? raw : (raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : null);
        if (!list || list.length === 0 || list.length > 20) return json({ error: "Provide an array (or { items: [...] }) of 1 to 20 opportunities" }, 400);
        const existing = await listOpportunities(env);
        const known = new Set(existing.map((item) => item.normalizedUrl).filter((value): value is string => Boolean(value)));
        const saved = [];
        let skipped = 0;
        let discarded = 0;
        for (const entry of list) {
          const rawEntry = (entry && typeof entry === "object" ? entry : {}) as Partial<import("./types").OpportunityRecord>;
          const record: import("./types").OpportunityRecord = {
            ...rawEntry,
            id: typeof rawEntry.id === "string" && rawEntry.id.trim() ? rawEntry.id : `companion:${crypto.randomUUID()}`,
            title: typeof rawEntry.title === "string" ? rawEntry.title : "",
            source: typeof rawEntry.source === "string" && rawEntry.source.trim() ? rawEntry.source : "laptop-companion",
            kind: rawEntry.kind ?? "employment",
            status: rawEntry.status ?? "new",
            remote: typeof rawEntry.remote === "boolean" ? rawEntry.remote : /remote/i.test(`${rawEntry.location || ""} ${rawEntry.title || ""}`),
            score: typeof rawEntry.score === "number" ? rawEntry.score : 0,
            discoveredAt: typeof rawEntry.discoveredAt === "string" ? rawEntry.discoveredAt : new Date().toISOString()
          };
          const normalized = normalizeOpportunityUrl(typeof record.url === "string" ? record.url : undefined);
          if (normalized && known.has(normalized)) {
            skipped += 1;
            continue;
          }
          try {
            const created = await saveOpportunity(env, record);
            if (normalized) known.add(normalized);
            saved.push(created);
          } catch (error) {
            if (error instanceof PreFilterRejectedError) {
              discarded += 1;
              continue;
            }
            throw error;
          }
        }
        return json({ saved: saved.length, skipped, discarded, items: saved }, 201);
      } catch (error) { return json({ error: error instanceof Error ? error.message : "Batch opportunity upload failed" }, 400); }
    }
    if (url.pathname === "/api/companion/heartbeat") {
      if (request.method === "GET") {
        const res = await stateStub(env).fetch("https://state/companion/heartbeat");
        const data = await res.json<{ runners?: import("./types").CompanionHeartbeat[] }>();
        const parsedHours = Number(env.COMPANION_MAX_SILENCE_HOURS);
        return json({ runners: data.runners || [], maxSilenceHours: Number.isFinite(parsedHours) && parsedHours >= 1 ? parsedHours : 24 });
      }
      if (request.method === "POST") {
        try {
          const payload = await request.json() as Record<string, unknown>;
          const res = await stateStub(env).fetch("https://state/companion/heartbeat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
          if (!res.ok) return stateJson(res);
          const recorded = await res.json<import("./types").CompanionHeartbeat>();
          if (!recorded.authHealthy || recorded.status === "auth_expired" || recorded.status === "error") {
            const urgent = [
              `🚨 Agent 2 Immediate Alert (${recorded.runnerId})`,
              `Status: ${recorded.status}${recorded.authHealthy ? "" : " (portal cookies/auth expired)"}`,
              recorded.portals.length ? `Portals: ${recorded.portals.join(", ")}` : "",
              recorded.note ? `Note: ${recorded.note}` : ""
            ].filter(Boolean).join("\n");
            const delivered = await notifyTelegramBrief(env, urgent);
            if (delivered) {
              await stateStub(env).fetch("https://state/companion/alerted", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ runnerId: recorded.runnerId, alertedAt: new Date().toISOString() })
              }).catch(() => undefined);
            }
          }
          return json(recorded, 201);
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : "Heartbeat failed" }, 400);
        }
      }
    }
    if (url.pathname === "/api/gmail/messages" && request.method === "GET") {
      if (!isGmailConfigured(env)) {
        return json({ error: "Gmail API is not enabled. Set GMAIL_ENABLED=\"true\" and configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN (or GOOGLE_REFRESH_TOKEN) with Gmail scopes." }, 503);
      }
      try {
        const query = url.searchParams.get("q") || "newer_than:7d";
        const maxResults = Number(url.searchParams.get("max") || 10);
        const messages = await listRecentGmailMessages(env, { query, maxResults });
        return json({ query, count: messages.length, messages });
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Gmail inbox read failed" }, 502);
      }
    }
    if (url.pathname === "/api/gmail/sync" && request.method === "POST") {
      if (!isGmailConfigured(env)) {
        return json({ error: "Gmail API is not enabled. Set GMAIL_ENABLED=\"true\" and configure Gmail OAuth credentials first." }, 503);
      }
      try {
        return json(await processGmailInboxWatch(env));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Gmail sync failed" }, 502);
      }
    }
    if (url.pathname === "/api/applications" && request.method === "GET") return json(await listApplications(env));
    if (url.pathname === "/api/applications" && request.method === "POST") {
      try {
        const body = await request.json() as { opportunityId?: string };
        return json(await createApplication(env, body.opportunityId || ""), 201);
      } catch (error) { return json({ error: String(error instanceof Error ? error.message : error) }, 400); }
    }
    if (url.pathname === "/api/applications" && request.method === "PATCH") {
      try { return json(await updateApplication(env, await request.json())); }
      catch (error) { return json({ error: String(error instanceof Error ? error.message : error) }, 400); }
    }
    if (url.pathname === "/api/applications/draft" && request.method === "POST") {
      try {
        const body = await request.json() as { opportunityId?: string };
        return json(await draftApplicationMaterials(env, body.opportunityId || ""));
      } catch (error) { return json({ error: String(error instanceof Error ? error.message : error) }, 400); }
    }
    if (url.pathname === "/api/proposals/draft" && request.method === "POST") {
      try {
        const body = await request.json() as { opportunityId?: string };
        return json(await draftProposal(env, body.opportunityId || ""));
      } catch (error) { return json({ error: error instanceof Error ? error.message : "Proposal drafting failed" }, 400); }
    }
    if (url.pathname === "/api/portfolio/draft" && request.method === "POST") {
      try {
        const body = await request.json() as { projectName?: string };
        return json(await draftPortfolioCaseStudy(env, body.projectName || ""));
      } catch (error) { return json({ error: error instanceof Error ? error.message : "Portfolio drafting failed" }, 400); }
    }
    if (url.pathname === "/api/documents/export-docx" && request.method === "POST") {
      try {
        const body = await request.json() as { title?: string; sections?: Array<{ heading?: string; text: string }> };
        const bytes = createDocx(body.title || "Reviewed draft", body.sections || []);
        const exportBytes = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(exportBytes).set(bytes);
        return new Response(exportBytes, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": "attachment; filename=personal-agent-draft.docx", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
      } catch (error) { return json({ error: error instanceof Error ? error.message : "Document export failed" }, 400); }
    }
    if (url.pathname === "/api/documents/export-pdf" && request.method === "POST") {
      try {
        const body = await request.json() as { title?: string; sections?: Array<{ heading?: string; text: string }> };
        const bytes = createPdf(body.title || "Reviewed draft", body.sections || []);
        const exportBytes = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(exportBytes).set(bytes);
        return new Response(exportBytes, { headers: { "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=personal-agent-draft.pdf", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
      } catch (error) { return json({ error: error instanceof Error ? error.message : "PDF export failed" }, 400); }
    }
    if (url.pathname === "/api/communications" && request.method === "GET") return json(await listCommunications(env));
    if (url.pathname === "/api/communications" && request.method === "POST") {
      try { return json(await createCommunicationDraft(env, await request.json()), 201); }
      catch (error) { return json({ error: String(error instanceof Error ? error.message : error) }, 400); }
    }
    const commSendMatch = url.pathname.match(/^\/api\/communications\/([^/]+)\/send$/);
    if (commSendMatch && request.method === "POST") {
      try { return json(await approveAndSend(env, decodeSegment(commSendMatch[1]))); }
      catch (error) { return json({ error: String(error instanceof Error ? error.message : error) }, 400); }
    }
    if (url.pathname === "/api/negotiation/evaluate" && request.method === "POST") {
      try { return json(await evaluateNegotiation(env, await request.json())); }
      catch (error) { return json({ error: String(error instanceof Error ? error.message : error) }, 400); }
    }
    if (url.pathname === "/api/services" && (request.method === "GET" || request.method === "POST")) {
      let body: ServicePackage | undefined;
      if (request.method === "POST") {
        try { body = { ...validateServicePackage(await request.json()), id: crypto.randomUUID(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; }
        catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid service package" }, 400); }
      }
      const response = await stateStub(env).fetch("https://state/services", { method: request.method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      return stateJson(response);
    }
    if (url.pathname === "/api/policy" && (request.method === "GET" || request.method === "PUT")) {
      let body: NegotiationPolicy | undefined;
      if (request.method === "PUT") {
        try { body = validateNegotiationPolicy(await request.json()); }
        catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid negotiation policy" }, 400); }
      }
      const response = await stateStub(env).fetch("https://state/policy", { method: request.method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      return stateJson(response);
    }
    if (url.pathname === "/api/agent/run" && request.method === "POST") {
      try {
        const body = await request.json() as AgentRunRequest;
        if (!body || typeof body !== "object" || !body.mode || !["career", "outsourcing", "portfolio"].includes(body.mode)) return json({ error: "Invalid mode" }, 400);
        if (body.instruction !== undefined && (typeof body.instruction !== "string" || body.instruction.length > 4000)) return json({ error: "Instruction must be at most 4,000 characters" }, 400);
        return json(await runAgent(env, body.mode as AgentMode, body.instruction || "Prepare a safe work plan."));
      } catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid agent request" }, 400); }
    }
    if (url.pathname === "/api/jobs" && request.method === "GET") return json(await listJobs(env));
    if (url.pathname === "/api/jobs" && request.method === "POST") {
      try { return json(await createJob(env, await request.json()), 201); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid job request" }, 400); }
    }
    const jobDeleteMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)$/);
    if (jobDeleteMatch && request.method === "DELETE") {
      let id: string;
      try { id = decodeSegment(jobDeleteMatch[1]); }
      catch { return json({ error: "Invalid job id" }, 400); }
      if (!id || id.length > 100) return json({ error: "Invalid job id" }, 400);
      return stateJson(await stateStub(env).fetch("https://state/jobs/delete", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id })
      }));
    }
    const jobRunMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/run$/);
    if (jobRunMatch && request.method === "POST") {
      try { return json(await runJob(env, decodeSegment(jobRunMatch[1]))); }
      catch (error) { return json({ error: error instanceof Error ? error.message : "Job could not be run" }, 400); }
    }
    if (url.pathname === "/api/retention" && (request.method === "GET" || request.method === "PUT")) {
      let policy: ReturnType<typeof validateRetentionPolicy> | undefined;
      if (request.method === "PUT") {
        try { policy = validateRetentionPolicy(await request.json()); }
        catch (error) { return json({ error: error instanceof Error ? error.message : "Invalid retention policy" }, 400); }
      }
      const response = await stateStub(env).fetch("https://state/retention", { method: request.method, headers: { "Content-Type": "application/json" }, body: policy ? JSON.stringify(policy) : undefined });
      return stateJson(response);
    }
    if (url.pathname === "/api/maintenance/prune" && request.method === "POST") {
      const response = await stateStub(env).fetch("https://state/maintenance/prune", { method: "POST" });
      return stateJson(response);
    }
    if (url.pathname === "/api/backup/export" && request.method === "POST") {
      try {
        const body = await request.json() as { passphrase?: unknown };
        const payload = await exportBackupPayload(env);
        const envelope = await encryptBackup(payload, body?.passphrase);
        return new Response(JSON.stringify(envelope), { headers: {
          "Content-Type": "application/json", "Content-Disposition": "attachment; filename=personal-agent-encrypted-backup.json",
          "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY"
        } });
      } catch (error) { return json({ error: error instanceof Error ? error.message : "Backup export failed" }, 400); }
    }
    if (url.pathname === "/api/backup/restore" && request.method === "POST") {
      try {
        const body = await request.json() as { envelope?: unknown; passphrase?: unknown };
        const decrypted = await decryptBackup(body?.envelope, body?.passphrase);
        const result = await restoreBackupPayload(env, decrypted);
        return json({ ok: true, restored: result.restored, note: "Google Drive document files, jobs, usage, provider health, and audit events are excluded from encrypted state backups." });
      } catch (error) { return json({ error: error instanceof Error ? error.message : "Backup restore failed" }, 400); }
    }
    return json({ error: "Not found" }, 404);
    } catch (error) {
      console.error(JSON.stringify({ event: "request_failed", method: request.method, path: new URL(request.url).pathname, error: "request_processing_error" }));
      return json({ error: "Internal server error" }, 500);
    }
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const mode: AgentMode = controller.cron === "0 14 * * *" ? "outsourcing" : "career";
    await scheduledRun(env, mode);
  }
};
