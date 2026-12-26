import type { Env, MemoryItem, PersonalProfile, PrivateDocument, OpportunityRecord, ApplicationRecord, CommunicationRecord, ServicePackage, NegotiationPolicy, AgentRunRecord, RetentionPolicy, AgentJob, ChatTurn, PersonaSummary, GmailWatcherState, CompanionHeartbeat } from "./types";
import { scopeForCategory } from "./memory";
import { incrementRateWindow, type RateWindow } from "./security";

const PROFILE_KEY = "profile";
const MEMORY_KEY = "memory";
const USAGE_KEY = "usage";
const DOCUMENTS_KEY = "documents";
const OPPORTUNITIES_KEY = "opportunities";
const APPLICATIONS_KEY = "applications";
const COMMUNICATIONS_KEY = "communications";
const SERVICES_KEY = "servicePackages";
const POLICY_KEY = "negotiationPolicy";
const HEALTH_KEY = "providerHealth";
const LOGIN_KEY = "loginAttempts";
const RUNS_KEY = "agentRuns";
const AUDIT_KEY = "auditEvents";
const RATE_LIMIT_KEY = "rateLimits";
const TELEGRAM_UPDATES_KEY = "telegramUpdates";
const SHORT_TERM_MEMORY_KEY = "shortTermMemory";
const SHORT_TERM_COUNT_KEY = "shortTermTurnCount";
const PERSONA_KEY = "personaSummary";
const RETENTION_KEY = "retentionPolicy";
const JOBS_KEY = "agentJobs";
const DRIVE_FOLDERS_KEY = "driveFolderCache";
const GMAIL_WATCHER_KEY = "gmailWatcherState";
const COMPANION_HEARTBEATS_KEY = "companionHeartbeats";
const MEMORY_CATEGORIES: MemoryItem["category"][] = ["identity", "professional_profile", "technical_skills", "certificates", "education", "work_history", "projects", "portfolio", "career_preferences", "salary_preferences", "communication_style", "negotiation_rules", "client_leads", "job_applications", "service_packages", "project_history"];
const MEMORY_SCOPES = ["career", "clients", "services", "applications", "projects", "profile"] as const;

interface AuditEvent { at: string; method: string; action: string; status: number }

export class PersonalAgentState implements DurableObject {
  private readonly state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    let response: Response;
    try {
      response = await this.handle(request);
    } catch (error) {
      await this.recordAudit(request, 500);
      throw error;
    }
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) await this.recordAudit(request, response.status);
    return response;
  }

  private async recordAudit(request: Request, status: number): Promise<void> {
    const url = new URL(request.url);
    const events = await this.state.storage.get<AuditEvent[]>(AUDIT_KEY) ?? [];
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    events.unshift({ at: new Date().toISOString(), method: request.method, action: url.pathname, status });
    await this.state.storage.put(AUDIT_KEY, events.filter((event) => Date.parse(event.at) >= cutoff).slice(0, 500));
  }

  private async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return Response.json({ ok: true });
    if (url.pathname === "/audit" && request.method === "GET") return Response.json(await this.state.storage.get<AuditEvent[]>(AUDIT_KEY) ?? []);
    if (url.pathname === "/profile" && request.method === "GET") {
      return Response.json(await this.getProfile());
    }
    if (url.pathname === "/profile" && request.method === "PUT") {
      const profile = (await request.json()) as PersonalProfile;
      await this.state.storage.put(PROFILE_KEY, profile);
      return Response.json(profile);
    }
    if (url.pathname === "/memory" && request.method === "GET") {
      return Response.json(await this.getMemory());
    }
    if (url.pathname === "/memory" && request.method === "POST") {
      const body = (await request.json()) as Omit<MemoryItem, "id" | "createdAt" | "updatedAt">;
      const now = new Date().toISOString();
      if (!body || !MEMORY_CATEGORIES.includes(body.category) || typeof body.content !== "string" || !body.content.trim() || body.content.length > 5000 || (body.source !== undefined && (typeof body.source !== "string" || body.source.length > 200)) || (body.scope !== undefined && !MEMORY_SCOPES.includes(body.scope))) return Response.json({ error: "Invalid or oversized memory item" }, { status: 400 });
      const autoApprove = body.source === "telegram" && body.approved === true;
      const item: MemoryItem = { ...body, scope: body.scope || scopeForCategory(body.category), approved: autoApprove, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
      const memory = await this.getMemory();
      if (memory.length >= 500) return Response.json({ error: "Memory limit reached; review and remove outdated items first." }, { status: 409 });
      memory.push(item);
      await this.state.storage.put(MEMORY_KEY, memory);
      return Response.json(item, { status: 201 });
    }
    if (url.pathname === "/memory" && request.method === "PATCH") {
      const body = await request.json() as { id: string; approved?: boolean; content?: string; category?: MemoryItem["category"] };
      if (!body || typeof body.id !== "string" || !body.id || body.id.length > 100 || (body.approved !== undefined && typeof body.approved !== "boolean") || (body.content !== undefined && (typeof body.content !== "string" || !body.content.trim() || body.content.length > 5000)) || (body.category !== undefined && !MEMORY_CATEGORIES.includes(body.category))) return Response.json({ error: "Invalid memory update" }, { status: 400 });
      const memory = await this.getMemory();
      const item = memory.find((candidate) => candidate.id === body.id);
      if (!item) return Response.json({ error: "Memory not found" }, { status: 404 });
      if (typeof body.approved === "boolean") item.approved = body.approved;
      if (typeof body.content === "string" && body.content.trim()) item.content = body.content.trim();
      if (body.category) item.category = body.category;
      item.updatedAt = new Date().toISOString();
      await this.state.storage.put(MEMORY_KEY, memory);
      return Response.json(item);
    }
    if (url.pathname === "/usage" && request.method === "GET") {
      return Response.json(await this.getUsage());
    }
    if (url.pathname === "/documents" && request.method === "GET") {
      return Response.json(await this.getDocuments());
    }
    if (url.pathname === "/documents" && request.method === "POST") {
      const document = await request.json() as PrivateDocument;
      const documents = await this.getDocuments();
      if (documents.length >= 50) return Response.json({ error: "Document limit reached; delete an outdated document first." }, { status: 409 });
      documents.push(document);
      await this.state.storage.put(DOCUMENTS_KEY, documents);
      return Response.json(document, { status: 201 });
    }
    if (url.pathname === "/documents" && request.method === "DELETE") {
      const body = await request.json() as { id: string };
      const documents = (await this.getDocuments()).filter((item) => item.id !== body.id);
      await this.state.storage.put(DOCUMENTS_KEY, documents);
      return Response.json({ ok: true });
    }
    if (url.pathname === "/opportunities" && request.method === "GET") {
      return Response.json(await this.getOpportunities());
    }
    if (url.pathname === "/opportunities" && request.method === "POST") {
      const opportunity = await request.json() as OpportunityRecord;
      const opportunities = await this.getOpportunities();
      const duplicate = opportunities.find((item) => item.normalizedUrl && item.normalizedUrl === opportunity.normalizedUrl);
      if (duplicate) return Response.json(duplicate);
      if (opportunities.length >= 500) {
        const closed = opportunities.findIndex((item) => ["archived", "rejected", "won"].includes(item.status));
        if (closed < 0) return Response.json({ error: "Opportunity limit reached; archive an old closed opportunity before adding more." }, { status: 409 });
        opportunities.splice(closed, 1);
      }
      opportunities.push(opportunity);
      await this.state.storage.put(OPPORTUNITIES_KEY, opportunities);
      return Response.json(opportunity, { status: 201 });
    }
    if (url.pathname === "/opportunities" && request.method === "PATCH") {
      const body = await request.json() as { id: string; status?: OpportunityRecord["status"]; notes?: string };
      const opportunities = await this.getOpportunities();
      const item = opportunities.find((candidate) => candidate.id === body.id);
      if (!item) return Response.json({ error: "Opportunity not found" }, { status: 404 });
      if (body.status) item.status = body.status;
      if (typeof body.notes === "string") item.notes = body.notes;
      item.updatedAt = new Date().toISOString();
      await this.state.storage.put(OPPORTUNITIES_KEY, opportunities);
      return Response.json(item);
    }
    if (url.pathname === "/opportunities/reviewed" && request.method === "POST") {
      const body = await request.json() as { ids: string[]; reviewedAt: string; mode: "career" | "outsourcing" | "portfolio" };
      if (!Array.isArray(body.ids) || body.ids.length > 15 || body.ids.some((id) => typeof id !== "string" || id.length > 200) || typeof body.reviewedAt !== "string" || !Number.isFinite(Date.parse(body.reviewedAt)) || !["career", "outsourcing", "portfolio"].includes(body.mode)) return Response.json({ error: "Invalid review marker" }, { status: 400 });
      const opportunities = await this.getOpportunities();
      for (const opportunity of opportunities) if (body.ids.includes(opportunity.id)) {
        opportunity.lastReviewedAt = body.reviewedAt;
        opportunity.reviewedModes = [...new Set([...(opportunity.reviewedModes || []), body.mode])];
      }
      await this.state.storage.put(OPPORTUNITIES_KEY, opportunities);
      return Response.json({ updated: body.ids.length });
    }
    if (url.pathname === "/applications" && request.method === "GET") {
      return Response.json(await this.getApplications());
    }
    if (url.pathname === "/applications" && request.method === "POST") {
      const application = await request.json() as ApplicationRecord;
      const applications = await this.getApplications();
      const existing = applications.find((item) => item.opportunityId === application.opportunityId);
      if (existing) return Response.json(existing);
      if (applications.length >= 500) return Response.json({ error: "Application limit reached; archive or remove old records first." }, { status: 409 });
      applications.push(application);
      await this.state.storage.put(APPLICATIONS_KEY, applications);
      return Response.json(application, { status: 201 });
    }
    if (url.pathname === "/applications" && request.method === "PATCH") {
      const body = await request.json() as Partial<ApplicationRecord> & { id: string };
      const applications = await this.getApplications();
      const application = applications.find((item) => item.id === body.id);
      if (!application) return Response.json({ error: "Application not found" }, { status: 404 });
      if (body.stage) application.stage = body.stage;
      if (typeof body.cvDocumentId === "string") application.cvDocumentId = body.cvDocumentId;
      if (typeof body.coverLetterDocumentId === "string") application.coverLetterDocumentId = body.coverLetterDocumentId;
      if (typeof body.notes === "string") application.notes = body.notes;
      if (typeof body.nextActionAt === "string") application.nextActionAt = body.nextActionAt;
      if (typeof body.lastReminderDate === "string") application.lastReminderDate = body.lastReminderDate;
      application.updatedAt = new Date().toISOString();
      await this.state.storage.put(APPLICATIONS_KEY, applications);
      return Response.json(application);
    }
    if (url.pathname === "/communications" && request.method === "GET") return Response.json(await this.getCommunications());
    if (url.pathname === "/communications" && request.method === "POST") {
      const communication = await request.json() as CommunicationRecord;
      const communications = await this.getCommunications();
      if (communications.length >= 500) return Response.json({ error: "Communication history limit reached; export data before clearing old records." }, { status: 409 });
      communications.push(communication);
      await this.state.storage.put(COMMUNICATIONS_KEY, communications);
      return Response.json(communication, { status: 201 });
    }
    if (url.pathname === "/communications" && request.method === "PATCH") {
      const body = await request.json() as Partial<CommunicationRecord> & { id: string };
      const communications = await this.getCommunications();
      const communication = communications.find((item) => item.id === body.id);
      if (!communication) return Response.json({ error: "Communication not found" }, { status: 404 });
      if (body.status) communication.status = body.status;
      if (typeof body.subject === "string" && communication.status === "draft") communication.subject = body.subject.trim().slice(0, 250);
      if (typeof body.body === "string" && body.body.trim() && communication.status === "draft") communication.body = body.body.trim().slice(0, 4000);
      if (typeof body.approvedAt === "string") communication.approvedAt = body.approvedAt;
      if (typeof body.sentAt === "string") communication.sentAt = body.sentAt;
      if (typeof body.externalMessageId === "string" && body.externalMessageId.trim()) communication.externalMessageId = body.externalMessageId.trim().slice(0, 200);
      if (typeof body.externalThreadId === "string" && body.externalThreadId.trim()) communication.externalThreadId = body.externalThreadId.trim().slice(0, 200);
      if (typeof body.inReplyToMessageId === "string" && body.inReplyToMessageId.trim() && communication.status === "draft") communication.inReplyToMessageId = body.inReplyToMessageId.trim().slice(0, 300);
      if (typeof body.error === "string") communication.error = body.error;
      await this.state.storage.put(COMMUNICATIONS_KEY, communications);
      return Response.json(communication);
    }
    if (url.pathname === "/communications/claim" && request.method === "POST") {
      const body = await request.json() as { id: string; approvedAt: string };
      const claimed = await this.state.storage.transaction(async (transaction) => {
        const communications = await transaction.get<CommunicationRecord[]>(COMMUNICATIONS_KEY) ?? [];
        const communication = communications.find((item) => item.id === body.id);
        if (!communication || (communication.status !== "draft" && communication.status !== "approved")) return false;
        communication.status = "sending";
        communication.approvedAt = body.approvedAt;
        await transaction.put(COMMUNICATIONS_KEY, communications);
        return true;
      });
      return Response.json({ claimed }, { status: claimed ? 200 : 409 });
    }
    if (url.pathname === "/services" && request.method === "GET") return Response.json(await this.getServices());
    if (url.pathname === "/services" && request.method === "POST") {
      const service = await request.json() as ServicePackage;
      const services = await this.getServices();
      if (services.length >= 100) return Response.json({ error: "Service package limit reached." }, { status: 409 });
      services.push(service);
      await this.state.storage.put(SERVICES_KEY, services);
      return Response.json(service, { status: 201 });
    }
    if (url.pathname === "/policy" && request.method === "GET") return Response.json(await this.getPolicy());
    if (url.pathname === "/policy" && request.method === "PUT") {
      const policy = await request.json() as NegotiationPolicy;
      await this.state.storage.put(POLICY_KEY, policy);
      return Response.json(policy);
    }
    if (url.pathname === "/usage" && request.method === "POST") {
      const delta = (await request.json()) as Record<string, number>;
      const today = new Date().toISOString().slice(0, 10);
      const usage = await this.getUsage();
      for (const [key, value] of Object.entries(delta)) usage[key] = (usage[key] ?? 0) + value;
      await this.state.storage.put(USAGE_KEY, { date: today, values: usage });
      return Response.json(usage);
    }
    if (url.pathname === "/usage/reserve" && request.method === "POST") {
      const body = await request.json() as { key: string; amount: number; limit: number };
      if (!body || !["cloudflareEstimatedNeurons", "paidEstimatedCostUSD", "fallbackARequests", "fallbackBRequests", "paidProviderRequests"].includes(body.key) || !Number.isFinite(body.amount) || body.amount <= 0 || !Number.isFinite(body.limit) || body.limit < 0) return Response.json({ error: "Invalid usage reservation" }, { status: 400 });
      const today = new Date().toISOString().slice(0, 10);
      const stored = await this.state.storage.get<{ date: string; values: Record<string, number> }>(USAGE_KEY);
      const current = stored?.date === today ? stored.values : {};
      const next = (current[body.key] ?? 0) + Math.max(0, body.amount);
      if (next > body.limit) return Response.json({ allowed: false, usage: current }, { status: 429 });
      current[body.key] = next;
      await this.state.storage.put(USAGE_KEY, { date: today, values: current });
      return Response.json({ allowed: true, usage: current });
    }
    if (url.pathname === "/provider-health" && request.method === "GET") {
      return Response.json(await this.state.storage.get<Record<string, { failures: number; unavailableUntil: number; lastError?: string; lastErrorAt?: string }>>(HEALTH_KEY) ?? {});
    }
    if (url.pathname === "/provider-health" && request.method === "POST") {
      const body = await request.json() as { provider: string; success: boolean; error?: string };
      const health = await this.state.storage.get<Record<string, { failures: number; unavailableUntil: number; lastError?: string; lastErrorAt?: string }>>(HEALTH_KEY) ?? {};
      const current = health[body.provider] ?? { failures: 0, unavailableUntil: 0 };
      const safeError = typeof body.error === "string" && /^[a-z0-9_:-]{1,64}$/.test(body.error) ? body.error : undefined;
      health[body.provider] = body.success
        ? { failures: 0, unavailableUntil: 0 }
        : {
            failures: current.failures + 1,
            unavailableUntil: current.failures + 1 >= 3 ? Date.now() + 300000 : current.unavailableUntil,
            ...(safeError ? { lastError: safeError, lastErrorAt: new Date().toISOString() } : current.lastError ? { lastError: current.lastError, lastErrorAt: current.lastErrorAt } : {})
          };
      await this.state.storage.put(HEALTH_KEY, health);
      return Response.json(health[body.provider]);
    }
    if (url.pathname === "/data/export" && request.method === "GET") {
      return Response.json({
        profile: await this.getProfile(), memory: await this.getMemory(), personaSummary: await this.getPersona(),
        shortTermMemory: await this.state.storage.get<ChatTurn[]>(SHORT_TERM_MEMORY_KEY) ?? [],
        documents: await this.getDocuments(),
        opportunities: await this.getOpportunities(), applications: await this.getApplications(),
        communications: await this.getCommunications(), services: await this.getServices(), policy: await this.getPolicy(),
        auditEvents: await this.state.storage.get<AuditEvent[]>(AUDIT_KEY) ?? [],
        usage: await this.getUsage(), providerHealth: await this.state.storage.get<Record<string, { failures: number; unavailableUntil: number }>>(HEALTH_KEY) ?? {},
        agentRuns: await this.getRuns(), jobs: await this.getJobs(), retentionPolicy: await this.getRetention(),
        exportedAt: new Date().toISOString()
      });
    }
    if (url.pathname === "/data/reset" && request.method === "POST") {
      await this.state.storage.deleteAll();
      return Response.json({ ok: true });
    }
    if (url.pathname === "/auth/attempt" && request.method === "POST") {
      const body = await request.json() as { success: boolean };
      const result = await this.state.storage.transaction(async (transaction) => {
        const now = Date.now();
        const current = await transaction.get<{ windowStart: number; failures: number }>(LOGIN_KEY);
        const active = current && now - current.windowStart < 15 * 60 * 1000 ? current : { windowStart: now, failures: 0 };
        if (body.success) {
          await transaction.delete(LOGIN_KEY);
          return { allowed: true, failures: 0 };
        }
        active.failures += 1;
        await transaction.put(LOGIN_KEY, active);
        return { allowed: active.failures < 5, failures: active.failures, retryAfterSeconds: Math.max(1, Math.ceil((active.windowStart + 15 * 60 * 1000 - now) / 1000)) };
      });
      return Response.json(result);
    }
    if (url.pathname === "/rate-limit" && request.method === "POST") {
      const body = await request.json() as { key: string; limit: number; windowMs: number };
      if (!/^(owner-mutating|owner-expensive)$/.test(body.key) || !Number.isInteger(body.limit) || body.limit < 1 || body.limit > 1000 || !Number.isInteger(body.windowMs) || body.windowMs < 1000 || body.windowMs > 3600000) return Response.json({ error: "Invalid rate limit request" }, { status: 400 });
      const result = await this.state.storage.transaction(async (transaction) => {
        const limits = await transaction.get<Record<string, RateWindow>>(RATE_LIMIT_KEY) ?? {};
        const decision = incrementRateWindow(limits[body.key], Date.now(), body.limit, body.windowMs);
        if (decision.allowed) limits[body.key] = decision.next;
        await transaction.put(RATE_LIMIT_KEY, limits);
        return { allowed: decision.allowed, retryAfterSeconds: decision.retryAfterSeconds };
      });
      return Response.json(result, { status: result.allowed ? 200 : 429 });
    }
    if (url.pathname === "/telegram/update/claim" && request.method === "POST") {
      const body = await request.json() as { updateId: number };
      if (!body || !Number.isSafeInteger(body.updateId) || body.updateId < 0) return Response.json({ error: "Invalid Telegram update ID" }, { status: 400 });
      const claimed = await this.state.storage.transaction(async (transaction) => {
        const raw = await transaction.get<Record<string, number | { at: number; status: "processing" | "done" }>>(TELEGRAM_UPDATES_KEY) ?? {};
        const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const updates: Record<string, { at: number; status: "processing" | "done" }> = {};
        for (const [id, value] of Object.entries(raw)) {
          const entry = typeof value === "number" ? { at: value, status: "done" as const } : value;
          if (entry.at >= cutoff) updates[id] = entry;
        }
        const key = String(body.updateId);
        const existing = updates[key];
        if (existing && (existing.status === "done" || Date.now() - existing.at < 120000)) return false;
        updates[key] = { at: Date.now(), status: "processing" };
        const entries = Object.entries(updates).sort((left, right) => right[1].at - left[1].at).slice(0, 1000);
        await transaction.put(TELEGRAM_UPDATES_KEY, Object.fromEntries(entries));
        return true;
      });
      return Response.json({ claimed }, { status: claimed ? 200 : 409 });
    }
    if (url.pathname === "/telegram/update/release" && request.method === "POST") {
      const body = await request.json() as { updateId: number };
      if (!body || !Number.isSafeInteger(body.updateId) || body.updateId < 0) return Response.json({ error: "Invalid Telegram update ID" }, { status: 400 });
      await this.state.storage.transaction(async (transaction) => {
        const raw = await transaction.get<Record<string, number | { at: number; status: "processing" | "done" }>>(TELEGRAM_UPDATES_KEY) ?? {};
        const key = String(body.updateId);
        const value = raw[key];
        const entry = typeof value === "number" ? { at: value, status: "done" as const } : value;
        if (!entry || entry.status !== "processing") return;
        delete raw[key];
        await transaction.put(TELEGRAM_UPDATES_KEY, raw);
      });
      return Response.json({ released: true });
    }
    if (url.pathname === "/telegram/update/complete" && request.method === "POST") {
      const body = await request.json() as { updateId: number };
      if (!body || !Number.isSafeInteger(body.updateId) || body.updateId < 0) return Response.json({ error: "Invalid Telegram update ID" }, { status: 400 });
      await this.state.storage.transaction(async (transaction) => {
        const raw = await transaction.get<Record<string, number | { at: number; status: "processing" | "done" }>>(TELEGRAM_UPDATES_KEY) ?? {};
        const key = String(body.updateId);
        if (!raw[key]) return;
        raw[key] = { at: Date.now(), status: "done" };
        await transaction.put(TELEGRAM_UPDATES_KEY, raw);
      });
      return Response.json({ ok: true });
    }
    if ((url.pathname === "/memory/short-term" || url.pathname === "/telegram/history") && request.method === "GET") {
      const history = await this.state.storage.get<ChatTurn[]>(SHORT_TERM_MEMORY_KEY) ?? [];
      if (url.searchParams.get("meta") === "1") {
        const totalTurns = await this.state.storage.get<number>(SHORT_TERM_COUNT_KEY) ?? history.length;
        return Response.json({ turns: history, totalTurns });
      }
      return Response.json(history);
    }
    if ((url.pathname === "/memory/short-term" || url.pathname === "/telegram/history") && request.method === "POST") {
      const body = await request.json() as { role?: string; content?: string; channel?: ChatTurn["channel"]; mode?: ChatTurn["mode"] };
      if (!body || (body.role !== "user" && body.role !== "assistant") || typeof body.content !== "string" || !body.content.trim()) {
        return Response.json({ error: "Invalid chat turn" }, { status: 400 });
      }
      const channel: ChatTurn["channel"] = body.channel === "telegram" || body.channel === "dashboard" || body.channel === "system" ? body.channel : "telegram";
      const history = await this.state.storage.get<ChatTurn[]>(SHORT_TERM_MEMORY_KEY) ?? [];
      history.push({
        role: body.role,
        content: body.content.trim().slice(0, 1200),
        channel,
        mode: body.mode,
        at: new Date().toISOString()
      });
      const trimmed = history.slice(-30);
      const totalTurns = (await this.state.storage.get<number>(SHORT_TERM_COUNT_KEY) ?? (history.length - 1)) + 1;
      await this.state.storage.put(SHORT_TERM_MEMORY_KEY, trimmed);
      await this.state.storage.put(SHORT_TERM_COUNT_KEY, totalTurns);
      return Response.json({ turns: trimmed, totalTurns });
    }
    if ((url.pathname === "/memory/short-term" || url.pathname === "/telegram/history") && request.method === "DELETE") {
      await this.state.storage.delete(SHORT_TERM_MEMORY_KEY);
      return Response.json({ ok: true, cleared: true });
    }
    if (url.pathname === "/persona" && request.method === "GET") {
      return Response.json(await this.getPersona());
    }
    if (url.pathname === "/persona" && request.method === "PUT") {
      const raw = await request.json() as Partial<PersonaSummary>;
      if (!raw || typeof raw !== "object" || typeof raw.summary !== "string" || !raw.summary.trim() || raw.summary.length > 3000) {
        return Response.json({ error: "Invalid persona summary" }, { status: 400 });
      }
      const current = await this.getPersona();
      const updated: PersonaSummary = {
        summary: raw.summary.trim().slice(0, 3000),
        communicationStyle: typeof raw.communicationStyle === "string" ? raw.communicationStyle.trim().slice(0, 500) : current.communicationStyle,
        strengthsAndTraits: Array.isArray(raw.strengthsAndTraits) ? raw.strengthsAndTraits.filter((x): x is string => typeof x === "string" && Boolean(x.trim())).map((x) => x.trim().slice(0, 200)).slice(0, 12) : current.strengthsAndTraits,
        prioritiesAndBoundaries: Array.isArray(raw.prioritiesAndBoundaries) ? raw.prioritiesAndBoundaries.filter((x): x is string => typeof x === "string" && Boolean(x.trim())).map((x) => x.trim().slice(0, 200)).slice(0, 12) : current.prioritiesAndBoundaries,
        turnCountAtLastUpdate: typeof raw.turnCountAtLastUpdate === "number" && Number.isFinite(raw.turnCountAtLastUpdate) ? raw.turnCountAtLastUpdate : current.turnCountAtLastUpdate,
        version: current.version + 1,
        updatedAt: new Date().toISOString()
      };
      await this.state.storage.put(PERSONA_KEY, updated);
      return Response.json(updated);
    }
    if (url.pathname === "/retention" && request.method === "GET") return Response.json(await this.getRetention());
    if (url.pathname === "/retention" && request.method === "PUT") {
      const policy = await request.json() as RetentionPolicy;
      if (!policy || typeof policy !== "object" || (policy as unknown as Record<string, unknown>).runRetentionDays === undefined || !["runRetentionDays", "auditRetentionDays", "communicationRetentionDays"].every((field) => Number.isInteger((policy as unknown as Record<string, unknown>)[field]) && Number((policy as unknown as Record<string, unknown>)[field]) >= 1 && Number((policy as unknown as Record<string, unknown>)[field]) <= 3650)) return Response.json({ error: "Invalid retention policy" }, { status: 400 });
      const clean: RetentionPolicy = { runRetentionDays: policy.runRetentionDays, auditRetentionDays: policy.auditRetentionDays, communicationRetentionDays: policy.communicationRetentionDays };
      await this.state.storage.put(RETENTION_KEY, clean);
      return Response.json(clean);
    }
    if (url.pathname === "/maintenance/prune" && request.method === "POST") {
      const policy = await this.getRetention();
      const now = Date.now();
      const runs = await this.getRuns();
      const keptRuns = runs.filter((run) => Date.parse(run.finishedAt || run.startedAt) >= now - policy.runRetentionDays * 24 * 60 * 60 * 1000).slice(0, 100);
      const events = await this.state.storage.get<AuditEvent[]>(AUDIT_KEY) ?? [];
      const keptEvents = events.filter((event) => Date.parse(event.at) >= now - policy.auditRetentionDays * 24 * 60 * 60 * 1000).slice(0, 500);
      const communications = await this.getCommunications();
      const keptCommunications = communications.filter((item) => !["sent", "failed", "rejected"].includes(item.status) || Date.parse(item.createdAt) >= now - policy.communicationRetentionDays * 24 * 60 * 60 * 1000);
      await this.state.storage.put(RUNS_KEY, keptRuns);
      await this.state.storage.put(AUDIT_KEY, keptEvents);
      await this.state.storage.put(COMMUNICATIONS_KEY, keptCommunications);
      return Response.json({ policy, removed: { runs: runs.length - keptRuns.length, auditEvents: events.length - keptEvents.length, communications: communications.length - keptCommunications.length } });
    }
    if (url.pathname === "/jobs" && request.method === "GET") return Response.json(await this.getJobs());
    if (url.pathname === "/jobs" && request.method === "POST") {
      const body = await request.json() as { mode?: string; instruction?: string; maxAttempts?: number };
      if (!body || !["career", "outsourcing", "portfolio"].includes(String(body.mode)) || typeof body.instruction !== "string" || !body.instruction.trim() || body.instruction.length > 4000 || (body.maxAttempts !== undefined && (!Number.isInteger(body.maxAttempts) || body.maxAttempts < 1 || body.maxAttempts > 5))) return Response.json({ error: "Invalid job request" }, { status: 400 });
      const jobs = await this.getJobs();
      if (jobs.length >= 100) return Response.json({ error: "Job limit reached; wait for or remove completed jobs." }, { status: 409 });
      const now = new Date().toISOString();
      const job: AgentJob = { id: crypto.randomUUID(), mode: body.mode as AgentJob["mode"], instruction: body.instruction.trim(), status: "queued", attempts: 0, maxAttempts: body.maxAttempts ?? 3, createdAt: now, updatedAt: now };
      jobs.unshift(job);
      await this.state.storage.put(JOBS_KEY, jobs);
      return Response.json(job, { status: 201 });
    }
    if (url.pathname === "/jobs/delete" && request.method === "POST") {
      const body = await request.json() as { id?: string };
      if (!body || typeof body.id !== "string" || !body.id || body.id.length > 100) return Response.json({ error: "Invalid job id" }, { status: 400 });
      const removed = await this.state.storage.transaction(async (transaction) => {
        const jobs = await transaction.get<AgentJob[]>(JOBS_KEY) ?? [];
        const index = jobs.findIndex((job) => job.id === body.id);
        if (index < 0) return false;
        if (jobs[index].status === "running" && (jobs[index].leaseUntil ?? 0) > Date.now()) return "running" as const;
        jobs.splice(index, 1);
        await transaction.put(JOBS_KEY, jobs);
        return true;
      });
      if (removed === "running") return Response.json({ error: "A running job cannot be removed until its lease expires." }, { status: 409 });
      return Response.json({ removed }, { status: removed ? 200 : 404 });
    }
    if (url.pathname === "/jobs/claim" && request.method === "POST") {
      const body = await request.json() as { id: string };
      if (!body || typeof body.id !== "string" || !body.id || body.id.length > 100) return Response.json({ error: "Invalid job id" }, { status: 400 });
      const result = await this.state.storage.transaction(async (transaction) => {
        const jobs = await transaction.get<AgentJob[]>(JOBS_KEY) ?? [];
        const job = jobs.find((item) => item.id === body.id);
        if (!job) return { claimed: false, reason: "not_found" as const };
        const now = Date.now();
        const leaseActive = job.status === "running" && (job.leaseUntil ?? 0) > now;
        const canClaim = job.status === "queued" || (job.status === "running" && !leaseActive);
        if (!canClaim || job.attempts >= job.maxAttempts) {
          if (canClaim && job.attempts >= job.maxAttempts) {
            job.status = "failed"; job.finishedAt = new Date(now).toISOString(); job.updatedAt = job.finishedAt; job.leaseUntil = undefined; job.lastError = "Attempt limit reached; review the failure and create a new job if needed.";
            await transaction.put(JOBS_KEY, jobs);
          }
          return { claimed: false, reason: "not_claimable" as const };
        }
        job.attempts += 1;
        job.status = "running";
        job.startedAt = job.startedAt || new Date(now).toISOString();
        job.updatedAt = new Date(now).toISOString();
        job.leaseUntil = now + 5 * 60 * 1000;
        await transaction.put(JOBS_KEY, jobs);
        return { claimed: true as const, job };
      });
      if (!result.claimed) return Response.json({ error: "Job is not claimable (missing, busy, or attempt limit reached)", reason: result.reason }, { status: result.reason === "not_found" ? 404 : 409 });
      return Response.json(result);
    }
    if (url.pathname === "/jobs/complete" && request.method === "POST") {
      const body = await request.json() as { id: string; outcome: "completed" | "failed"; error?: string };
      if (!body || typeof body.id !== "string" || !["completed", "failed"].includes(String(body.outcome))) return Response.json({ error: "Invalid job completion" }, { status: 400 });
      const job = await this.state.storage.transaction(async (transaction) => {
        const jobs = await transaction.get<AgentJob[]>(JOBS_KEY) ?? [];
        const job = jobs.find((item) => item.id === body.id);
        if (!job) return undefined;
        const now = new Date().toISOString();
        job.updatedAt = now;
        job.leaseUntil = undefined;
        if (body.outcome === "completed") {
          job.status = "completed"; job.finishedAt = now; job.lastError = undefined;
        } else if (job.attempts < job.maxAttempts) {
          job.status = "queued"; job.lastError = typeof body.error === "string" && body.error.trim() ? body.error.trim().slice(0, 300) : "Job attempt failed; queued for retry.";
        } else {
          job.status = "failed"; job.finishedAt = now; job.lastError = typeof body.error === "string" && body.error.trim() ? body.error.trim().slice(0, 300) : "Job attempt failed; attempt limit reached.";
        }
        await transaction.put(JOBS_KEY, jobs);
        return job;
      });
      if (!job) return Response.json({ error: "Job not found" }, { status: 404 });
      return Response.json({ job });
    }
    if (url.pathname === "/backup/restore" && request.method === "POST") {
      const body = await request.json() as { confirm?: string; data?: Record<string, unknown> };
      if (!body || body.confirm !== "RESTORE" || !body.data || typeof body.data !== "object" || Array.isArray(body.data)) return Response.json({ error: "Restore requires confirm RESTORE and a data object" }, { status: 400 });
      const restoreData = body.data;
      const keys: Record<string, string> = { profile: PROFILE_KEY, memory: MEMORY_KEY, personaSummary: PERSONA_KEY, opportunities: OPPORTUNITIES_KEY, applications: APPLICATIONS_KEY, communications: COMMUNICATIONS_KEY, services: SERVICES_KEY, policy: POLICY_KEY, retentionPolicy: RETENTION_KEY };
      const arrayLimits: Record<string, number> = { memory: 500, opportunities: 500, applications: 500, communications: 500, services: 100 };
      const data: Record<string, unknown> = {};
      for (const [key, storageKey] of Object.entries(keys)) {
        if (!(key in restoreData) || restoreData[key] === undefined) continue;
        const value = restoreData[key];
        if (key in arrayLimits) {
          if (!Array.isArray(value) || value.length > arrayLimits[key]) return Response.json({ error: `Invalid backup ${key}` }, { status: 400 });
        } else if (!value || typeof value !== "object" || Array.isArray(value)) return Response.json({ error: `Invalid backup ${key}` }, { status: 400 });
        data[storageKey] = value;
      }
      const restored = Object.keys(keys).filter((key) => key in restoreData && restoreData[key] !== undefined);
      if (!restored.length) return Response.json({ error: "No restorable categories supplied" }, { status: 400 });
      await this.state.storage.transaction(async (transaction) => {
        for (const [storageKey, value] of Object.entries(data)) await transaction.put(storageKey, value);
      });
      return Response.json({ restored });
    }
    if (url.pathname === "/drive-folders" && request.method === "GET") {
      return Response.json(await this.state.storage.get<Record<string, string>>(DRIVE_FOLDERS_KEY) ?? {});
    }
    if (url.pathname === "/drive-folders" && request.method === "PUT") {
      const body = await request.json() as { cacheKey?: unknown; folderId?: unknown };
      if (!body || typeof body.cacheKey !== "string" || !body.cacheKey.trim() || body.cacheKey.length > 160 || typeof body.folderId !== "string" || !/^[A-Za-z0-9_-]{10,120}$/.test(body.folderId)) {
        return Response.json({ error: "Invalid Drive folder cache entry" }, { status: 400 });
      }
      const cache = await this.state.storage.get<Record<string, string>>(DRIVE_FOLDERS_KEY) ?? {};
      cache[body.cacheKey] = body.folderId;
      const entries = Object.entries(cache).slice(-100);
      await this.state.storage.put(DRIVE_FOLDERS_KEY, Object.fromEntries(entries));
      return Response.json({ ok: true });
    }
    if (url.pathname === "/drive-folders" && request.method === "DELETE") {
      const body = await request.json().catch(() => ({})) as { cacheKey?: unknown; prefix?: unknown };
      const cache = await this.state.storage.get<Record<string, string>>(DRIVE_FOLDERS_KEY) ?? {};
      if (typeof body.cacheKey === "string" && body.cacheKey) {
        delete cache[body.cacheKey];
        await this.state.storage.put(DRIVE_FOLDERS_KEY, cache);
      } else if (typeof body.prefix === "string" && body.prefix) {
        const next = Object.fromEntries(Object.entries(cache).filter(([key]) => !key.startsWith(body.prefix as string)));
        await this.state.storage.put(DRIVE_FOLDERS_KEY, next);
      } else {
        await this.state.storage.delete(DRIVE_FOLDERS_KEY);
      }
      return Response.json({ ok: true });
    }
    if (url.pathname === "/gmail/watcher" && request.method === "GET") {
      return Response.json((await this.state.storage.get<GmailWatcherState>(GMAIL_WATCHER_KEY)) ?? { processedMessageIds: [] });
    }
    if (url.pathname === "/gmail/watcher" && request.method === "PUT") {
      const body = await request.json() as Partial<GmailWatcherState>;
      const processedMessageIds = Array.isArray(body?.processedMessageIds)
        ? [...new Set(body.processedMessageIds.filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(id)))].slice(-500)
        : [];
      const next: GmailWatcherState = {
        processedMessageIds,
        lastCheckedAt: typeof body?.lastCheckedAt === "string" ? body.lastCheckedAt : new Date().toISOString()
      };
      await this.state.storage.put(GMAIL_WATCHER_KEY, next);
      return Response.json(next);
    }
    if (url.pathname === "/companion/heartbeat" && request.method === "GET") {
      const runners = await this.state.storage.get<Record<string, CompanionHeartbeat>>(COMPANION_HEARTBEATS_KEY) ?? {};
      return Response.json({ runners: Object.values(runners).sort((a, b) => Date.parse(b.reportedAt) - Date.parse(a.reportedAt)) });
    }
    if (url.pathname === "/companion/heartbeat" && request.method === "POST") {
      const raw = await request.json() as Partial<CompanionHeartbeat>;
      const runnerId = typeof raw?.runnerId === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(raw.runnerId.trim()) ? raw.runnerId.trim() : "";
      if (!runnerId) return Response.json({ error: "Invalid companion runnerId" }, { status: 400 });
      const status = ["ok", "warning", "auth_expired", "error"].includes(String(raw?.status)) ? raw.status as CompanionHeartbeat["status"] : "ok";
      const portals = Array.isArray(raw?.portals)
        ? raw.portals.filter((p): p is string => typeof p === "string" && Boolean(p.trim())).map((p) => p.trim().slice(0, 60)).slice(0, 20)
        : [];
      const toCount = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(10000, Math.floor(v)) : 0;
      const authHealthy = typeof raw?.authHealthy === "boolean" ? raw.authHealthy : status !== "auth_expired";
      const note = typeof raw?.note === "string" && raw.note.trim() ? raw.note.trim().slice(0, 500) : undefined;
      const map = await this.state.storage.get<Record<string, CompanionHeartbeat>>(COMPANION_HEARTBEATS_KEY) ?? {};
      const prior = map[runnerId];
      const record: CompanionHeartbeat = {
        runnerId,
        status,
        portals,
        discoveredCount: toCount(raw?.discoveredCount),
        savedCount: toCount(raw?.savedCount),
        discardedCount: toCount(raw?.discardedCount),
        authHealthy,
        note,
        reportedAt: new Date().toISOString(),
        lastAlertedAt: status === "ok" && authHealthy ? undefined : prior?.lastAlertedAt
      };
      map[runnerId] = record;
      const trimmed = Object.fromEntries(
        Object.entries(map).sort((a, b) => Date.parse(b[1].reportedAt) - Date.parse(a[1].reportedAt)).slice(0, 20)
      );
      await this.state.storage.put(COMPANION_HEARTBEATS_KEY, trimmed);
      return Response.json(record, { status: 201 });
    }
    if (url.pathname === "/companion/alerted" && request.method === "POST") {
      const body = await request.json() as { runnerId?: string; alertedAt?: string };
      if (!body || typeof body.runnerId !== "string" || !body.runnerId.trim()) return Response.json({ error: "Invalid runnerId" }, { status: 400 });
      const map = await this.state.storage.get<Record<string, CompanionHeartbeat>>(COMPANION_HEARTBEATS_KEY) ?? {};
      const target = map[body.runnerId.trim()];
      if (!target) return Response.json({ error: "Runner not found" }, { status: 404 });
      target.lastAlertedAt = typeof body.alertedAt === "string" && Number.isFinite(Date.parse(body.alertedAt)) ? body.alertedAt : new Date().toISOString();
      await this.state.storage.put(COMPANION_HEARTBEATS_KEY, map);
      return Response.json(target);
    }
    if (url.pathname === "/runs" && request.method === "GET") return Response.json(await this.getRuns());
    if (url.pathname === "/runs" && request.method === "POST") {
      const run = await request.json() as AgentRunRecord;
      const runs = await this.getRuns();
      runs.unshift(run);
      await this.state.storage.put(RUNS_KEY, runs.slice(0, 100));
      return Response.json(run, { status: 201 });
    }
    return new Response("Not found", { status: 404 });
  }

  private async getProfile(): Promise<PersonalProfile> {
    return (await this.state.storage.get<PersonalProfile>(PROFILE_KEY)) ?? {
      name: "Kawam Zahin Sakib",
      location: "Dhaka, Bangladesh",
      languages: ["Bengali", "English"],
      primaryTracks: [
        "Enterprise security systems",
        "AI automation and custom solutions",
        "Remote technical consulting",
        "Outsourcing service delivery",
        "CCTV and access-control design",
        "ELV and integrated security systems",
        "Technical project management"
      ],
      skills: [
        "Access control", "IP CCTV", "Intruder alarm systems", "Fire alarm systems",
        "Time and attendance", "System integration", "Technical solution design",
        "Project implementation", "Site survey", "Commissioning", "Troubleshooting",
        "AutoCAD", "Microsoft Visio", "Windows Server", "Active Directory",
        "TCP/IP", "DNS", "DHCP", "VPN", "VLAN", "React", "Cloudflare Workers",
        "AI automation", "E-commerce solutions"
      ],
      minimumMonthlySalaryBDT: 50000,
      maximumMonthlySalaryBDT: 150000,
      minimumProjectValueBDT: 50000,
      preferredChannels: ["Telegram", "WhatsApp", "Email"],
      targetMarkets: ["Bangladesh", "International", "Remote"],
      portfolioProjects: [
        {
          name: "FUGLU COLLECTION",
          url: "https://fuglu.kawam-zahin.workers.dev/",
          summary: "AI-assisted React e-commerce project hosted on Cloudflare Workers."
        }
      ]
    };
  }

  private async getMemory(): Promise<MemoryItem[]> {
    return (await this.state.storage.get<MemoryItem[]>(MEMORY_KEY)) ?? [];
  }

  private async getUsage(): Promise<Record<string, number>> {
    const today = new Date().toISOString().slice(0, 10);
    const stored = await this.state.storage.get<{ date: string; values: Record<string, number> }>(USAGE_KEY);
    return stored?.date === today ? stored.values : {};
  }

  private async getDocuments(): Promise<PrivateDocument[]> {
    return (await this.state.storage.get<PrivateDocument[]>(DOCUMENTS_KEY)) ?? [];
  }

  private async getOpportunities(): Promise<OpportunityRecord[]> {
    return (await this.state.storage.get<OpportunityRecord[]>(OPPORTUNITIES_KEY)) ?? [];
  }

  private async getApplications(): Promise<ApplicationRecord[]> {
    return (await this.state.storage.get<ApplicationRecord[]>(APPLICATIONS_KEY)) ?? [];
  }

  private async getRuns(): Promise<AgentRunRecord[]> {
    return (await this.state.storage.get<AgentRunRecord[]>(RUNS_KEY)) ?? [];
  }

  private async getCommunications(): Promise<CommunicationRecord[]> {
    return (await this.state.storage.get<CommunicationRecord[]>(COMMUNICATIONS_KEY)) ?? [];
  }

  private async getServices(): Promise<ServicePackage[]> {
    return (await this.state.storage.get<ServicePackage[]>(SERVICES_KEY)) ?? [
      { id: "security-consulting", name: "Enterprise Security Systems Consulting", description: "Access control, CCTV, ELV, alarm, integration, site survey, and technical support.", deliverables: ["requirements review", "solution design", "technical report", "remote consultation"], minimumPriceBDT: 50000, targetMarkets: ["Bangladesh", "International"], active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: "ai-automation", name: "AI Automation and Custom Solutions", description: "AI assistants, workflow automation, e-commerce, dashboards, and Cloudflare/React solutions.", deliverables: ["discovery", "architecture", "implementation", "handover"], minimumPriceBDT: 50000, targetMarkets: ["International", "Remote"], active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: "technical-operations", name: "Remote Technical Operations", description: "Technical documentation, data operations, product listings, research, and support.", deliverables: ["organized data", "reports", "documentation", "support summary"], minimumPriceBDT: 50000, targetMarkets: ["International", "Remote"], active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
    ];
  }

  private async getPolicy(): Promise<NegotiationPolicy> {
    return (await this.state.storage.get<NegotiationPolicy>(POLICY_KEY)) ?? {
      minimumMonthlySalaryBDT: 50000,
      minimumProjectValueBDT: 50000,
      minimumProjectDurationDays: 14,
      allowedTopics: ["salary", "scope", "timeline", "payment schedule", "remote work", "benefits", "joining date", "revisions", "support period"],
      requireApprovalFor: ["accept offer", "sign contract", "bind delivery date", "share sensitive document", "spend money", "agree below minimum"]
    };
  }

  private async getRetention(): Promise<RetentionPolicy> {
    return (await this.state.storage.get<RetentionPolicy>(RETENTION_KEY)) ?? { runRetentionDays: 30, auditRetentionDays: 90, communicationRetentionDays: 365 };
  }

  private async getJobs(): Promise<AgentJob[]> {
    return (await this.state.storage.get<AgentJob[]>(JOBS_KEY)) ?? [];
  }

  private async getPersona(): Promise<PersonaSummary> {
    return (await this.state.storage.get<PersonaSummary>(PERSONA_KEY)) ?? {
      summary: "",
      communicationStyle: "",
      strengthsAndTraits: [],
      prioritiesAndBoundaries: [],
      turnCountAtLastUpdate: 0,
      version: 0,
      updatedAt: ""
    };
  }
}

export function stateStub(env: Env): DurableObjectStub {
  return env.AGENT_STATE.get(env.AGENT_STATE.idFromName("primary-profile"));
}
