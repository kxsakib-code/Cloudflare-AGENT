import { describe, expect, it } from "vitest";
import { decryptBackup, encryptBackup, validateBackupPayload, validateRetentionPolicy } from "../src/backup";
import { isPublicFeedHostname, parseArbeitnowJobs, parseFeed, parseRemoteOkJobs, parseRemotiveJobs } from "../src/sources";
import { AUTO_DRAFT_MIN_SCORE, MAX_AUTO_DRAFTS_PER_RUN, buildTelegramDecisionKeyboard, checkCompanionHealth, extractInboundOfferBDT, extractVerifiedEmailFromOpportunity, parseHighFitBrief, processGmailInboxWatch, processHighFitBriefs, selectPendingAgentOpportunities } from "../src/agent";
import { constantTimeEqual, createSession, incrementRateWindow, isSameOrigin, verifySession } from "../src/security";
import { createDocx } from "../src/docx-export";
import { createPdf } from "../src/pdf-export";
import { extractText, getDocumentProxy } from "unpdf";
import { evaluateNegotiationPolicy } from "../src/communications";
import { nextDocumentVersion } from "../src/documents";
import { assessOpportunityQuality, extractExplicitMonthlyBDT, normalizeOpportunityUrl, screenOpportunityCandidate } from "../src/opportunities";
import { buildMultipartUploadBody, deleteDriveFile, folderNameForCategory, getDriveFile, isGoogleDriveConfigured, isValidDriveFileId, moveDriveFileToCategory, uploadDriveFile } from "../src/google-drive";
import { buildGmailMimeMessage, buildTrustedJobAlertQuery, bytesToBase64Url, isGmailConfigured, listRecentGmailMessages, sendGmailMessage, TRUSTED_JOB_ALERT_DOMAINS } from "../src/gmail";
import { buildMessages, isHeavyReasoningTask, runAI } from "../src/providers";
import { parsePersonaJson } from "../src/persona";
import { analyzeImage, analyzeMultimodalMedia, detectImageMime } from "../src/vision";
import { validateDocumentBytes } from "../src/documents";
import { extractDocumentTextFromBytes } from "../src/document-text";
import { dashboardHtml } from "../src/dashboard";
import { handleCallbackAction, handleTelegramWebhook } from "../src/telegram-webhook";
import { notify } from "../src/notifications";
import worker from "../src/index";
import type { ApplicationRecord, CommunicationRecord, CompanionHeartbeat, Env, GmailWatcherState, NegotiationPolicy, OpportunityRecord, PersonalProfile, PrivateDocument } from "../src/types";

describe("encrypted backup (Cloudflare Workers PBKDF2 cap)", () => {
  it("encrypts and decrypts using 100000 iterations by default", async () => {
    const sample = { format: "personal-agent-backup-payload", version: 1, data: { profile: { name: "Test" } } };
    const envelope = await encryptBackup(sample, "test-passphrase-12345");
    expect(envelope.iterations).toBe(100000);
    expect(envelope.kdf).toBe("PBKDF2-SHA256");
    expect(JSON.stringify(envelope)).not.toContain("Test");
    const decrypted = await decryptBackup(envelope, "test-passphrase-12345");
    expect(decrypted).toEqual(sample);
  });

  it("rejects iterations above 100000 (unsupported by Cloudflare Workers)", async () => {
    await expect(encryptBackup({ ok: true }, "test-passphrase-12345", 250000)).rejects.toThrow(/100000/);
    const envelope = await encryptBackup({ ok: true }, "test-passphrase-12345");
    await expect(decryptBackup({ ...envelope, iterations: 250000 }, "test-passphrase-12345")).rejects.toThrow(/100000/);
  });

  it("rejects wrong passphrase and tampered ciphertext", async () => {
    const envelope = await encryptBackup({ hello: "world" }, "correct-passphrase-123");
    await expect(decryptBackup(envelope, "wrong-passphrase-456")).rejects.toThrow(/decryption failed/i);
    const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -2) + "AA" };
    await expect(decryptBackup(tampered, "correct-passphrase-123")).rejects.toThrow(/decryption failed/i);
  });

  it("validates retention policy and backup payload bounds", () => {
    expect(validateRetentionPolicy({ runRetentionDays: 30, auditRetentionDays: 90, communicationRetentionDays: 365 }))
      .toEqual({ runRetentionDays: 30, auditRetentionDays: 90, communicationRetentionDays: 365 });
    expect(() => validateRetentionPolicy({ runRetentionDays: 0, auditRetentionDays: 90, communicationRetentionDays: 365 })).toThrow();
    expect(() => validateBackupPayload({ format: "personal-agent-backup-payload", version: 1, data: {} })).toThrow(/no restorable/);
  });
});

describe("public feed host screening and parsing", () => {
  it("blocks localhost, internal, private, loopback, link-local, TEST-NET-1, and non-global IPv6", () => {
    for (const host of ["localhost", "api.localhost", "svc.internal", "printer.local", "127.0.0.1", "10.0.0.1", "172.16.5.4", "192.168.1.10", "169.254.169.254", "100.64.0.1", "192.0.2.10", "[::1]", "[fc00::1]", "[fe80::1]", "[2001:db8::1]"]) {
      expect(isPublicFeedHostname(host), host).toBe(false);
    }
  });

  it("allows public hostnames and global IP addresses", () => {
    for (const host of ["example.com", "jobs.cloudflare.com", "1.1.1.1", "8.8.8.8", "[2606:4700:4700::1111]"]) {
      expect(isPublicFeedHostname(host), host).toBe(true);
    }
  });

  it("parses RSS items and detects remote roles", () => {
    const xml = `<rss><channel><item><title>Remote Security Engineer</title><description>Work from home role</description><link>https://example.com/job/1</link></item></channel></rss>`;
    const items = parseFeed(xml, "example.com");
    expect(items).toHaveLength(1);
    expect(items[0].remote).toBe(true);
    expect(items[0].url).toBe("https://example.com/job/1");
  });
});

describe("pending opportunity selection (F1)", () => {
  it("filters reviewed items before slicing to 15 so lower-ranked pending items are not starved", () => {
    const opps: OpportunityRecord[] = Array.from({ length: 20 }, (_, i) => ({
      id: `opp-${i}`,
      title: `Role ${i}`,
      source: "manual",
      remote: true,
      kind: "employment",
      score: 100 - i,
      status: "new",
      discoveredAt: new Date().toISOString(),
      reviewedModes: i < 15 ? ["career"] : []
    }));
    const pending = selectPendingAgentOpportunities(opps, "career");
    expect(pending.map((item) => item.id)).toEqual(["opp-15", "opp-16", "opp-17", "opp-18", "opp-19"]);
  });
});

describe("security helpers", () => {
  it("creates, verifies, and rejects tampered/expired sessions", async () => {
    const secret = "super-secret-token-for-unit-test";
    const now = 1_700_000_000_000;
    const session = await createSession(secret, now);
    expect(await verifySession(session.value, secret, now + 1000)).toBe(true);
    expect(await verifySession(session.value + "x", secret, now + 1000)).toBe(false);
    expect(await verifySession(session.value, secret, session.expiresAt + 1)).toBe(false);
    expect(constantTimeEqual("abc", "abc")).toBe(true);
    expect(constantTimeEqual("abc", "abd")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
  });

  it("enforces same-origin and rate windows", () => {
    expect(isSameOrigin(new Request("https://agent.example/api/profile", { headers: { Origin: "https://agent.example" } }))).toBe(true);
    expect(isSameOrigin(new Request("https://agent.example/api/profile", { headers: { Origin: "https://evil.example" } }))).toBe(false);
    const first = incrementRateWindow(undefined, 1000, 1, 60_000);
    expect(first.allowed).toBe(true);
    const second = incrementRateWindow(first.next, 2000, 1, 60_000);
    expect(second.allowed).toBe(false);
    expect(second.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe("domain helpers", () => {
  it("creates bounded escaped DOCX archives", () => {
    const bytes = createDocx("Title & <Tag>", [{ heading: "Section", text: "Line 1\nLine 2 <script>" }]);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes.byteLength).toBeGreaterThan(200);
  });

  it("evaluates negotiation policy floors separately for salary and project", () => {
    const policy: NegotiationPolicy = {
      minimumMonthlySalaryBDT: 50000,
      minimumProjectValueBDT: 50000,
      minimumProjectDurationDays: 14,
      allowedTopics: ["salary", "project rate"],
      requireApprovalFor: ["contract"]
    };
    expect(evaluateNegotiationPolicy(policy, { topic: "salary", proposedValueBDT: 40000, valueKind: "monthly_salary" }).requiresApproval).toBe(true);
    expect(evaluateNegotiationPolicy(policy, { topic: "project rate", proposedValueBDT: 60000, valueKind: "project_value" }).requiresApproval).toBe(false);
    expect(evaluateNegotiationPolicy(policy, { topic: "salary", proposedValueBDT: 60000, valueKind: "monthly_salary", binding: true }).requiresApproval).toBe(true);
  });

  it("tracks document versions case-insensitively per category", () => {
    const existing: PrivateDocument[] = [
      { id: "1", key: "k1", name: "Resume.pdf", contentType: "application/pdf", size: 10, category: "resume", version: 1, createdAt: "2026-01-01T00:00:00Z" }
    ];
    expect(nextDocumentVersion(existing, "resume.pdf", "resume")).toEqual({ version: 2, previousVersionId: "1" });
    expect(nextDocumentVersion(existing, "resume.pdf", "certificate")).toEqual({ version: 1, previousVersionId: undefined });
  });

  it("strips tracking query params while preserving listing IDs", () => {
    const a = normalizeOpportunityUrl("https://example.com/jobs?id=101&utm_source=linkedin");
    const b = normalizeOpportunityUrl("https://example.com/jobs?id=101&utm_medium=email");
    const c = normalizeOpportunityUrl("https://example.com/jobs?id=102");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("Google Drive storage adapter", () => {
  const driveEnv = {
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    GOOGLE_REFRESH_TOKEN: "test-refresh-token",
    GOOGLE_DRIVE_FOLDER_ID: "1AbCdEfGhIjKlMnOpQrStUvWxYz"
  } as Env;

  it("checks Drive configuration and validates file IDs", () => {
    expect(isGoogleDriveConfigured({} as Env)).toBe(false);
    expect(isGoogleDriveConfigured({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" } as Env)).toBe(false);
    expect(isGoogleDriveConfigured(driveEnv)).toBe(true);
    expect(isValidDriveFileId("1AbCdEfGhIjKlMnOpQrStUvWxYz")).toBe(true);
    expect(isValidDriveFileId("../etc/passwd")).toBe(false);
    expect(isValidDriveFileId("short")).toBe(false);
  });

  it("builds valid multipart/related upload bodies", () => {
    const body = buildMultipartUploadBody(
      { name: "cv.pdf", mimeType: "application/pdf", parents: ["1AbCdEfGhIjKlMnOpQrStUvWxYz"] },
      new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      "application/pdf",
      "test-boundary"
    );
    const decoded = new TextDecoder().decode(body);
    expect(decoded).toContain("--test-boundary\r\n");
    expect(decoded).toContain('"name":"cv.pdf"');
    expect(decoded).toContain('"parents":["1AbCdEfGhIjKlMnOpQrStUvWxYz"]');
    expect(decoded).toContain("%PDF");
    expect(decoded.endsWith("--test-boundary--")).toBe(true);
  });

  it("uploads, downloads, returns null on 404, and deletes via Drive API v3", async () => {
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      calls.push(`${init?.method || "GET"} ${target}`);
      if (target === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "ya29.mock-token", expires_in: 3600 });
      }
      if (target.startsWith("https://www.googleapis.com/drive/v3/files?q=")) {
        return Response.json({ files: [{ id: "1CategoryResumeFolderId99" }] });
      }
      if (target.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        return Response.json({ id: "1DriveFileIdExample12345" });
      }
      if (target.includes("1MissingFileIdExample123")) {
        return new Response("Not Found", { status: 404 });
      }
      if (target.includes("1DriveFileIdExample12345") && init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      if (target.includes("1DriveFileIdExample12345")) {
        return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
          status: 200,
          headers: { "Content-Length": "4" }
        });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    try {
      const uploaded = await uploadDriveFile(driveEnv, {
        name: "resume.pdf",
        contentType: "application/pdf",
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        category: "resume",
        appId: "doc-1"
      });
      expect(uploaded.fileId).toBe("1DriveFileIdExample12345");

      const file = await getDriveFile(driveEnv, uploaded.fileId);
      expect(file).not.toBeNull();
      expect(file?.size).toBe(4);
      expect(new Uint8Array(await file!.arrayBuffer())).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46]));

      expect(await getDriveFile(driveEnv, "1MissingFileIdExample123")).toBeNull();
      await expect(deleteDriveFile(driveEnv, uploaded.fileId)).resolves.toBeUndefined();
      // Token should be fetched once and cached for the subsequent Drive calls
      expect(calls.filter((c) => c.includes("oauth2.googleapis.com/token"))).toHaveLength(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("auto-creates Personal Agent root + category subfolder and moves older flat files cleanly", async () => {
    expect(folderNameForCategory("resume")).toBe("01 - Resumes & CVs");
    expect(folderNameForCategory("other")).toBe("04 - Working & Misc");

    const noFolderEnv = {
      GOOGLE_CLIENT_ID: "auto-folder-client-id",
      GOOGLE_CLIENT_SECRET: "auto-folder-secret",
      GOOGLE_REFRESH_TOKEN: "auto-folder-refresh-token"
    } as Env;
    const originalFetch = globalThis.fetch;
    let folderCreates = 0;
    let capturedBody = "";
    let patchedQuery = "";
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (target === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "ya29.folder-token", expires_in: 3600 });
      }
      if (target.startsWith("https://www.googleapis.com/drive/v3/files?q=")) {
        return Response.json({ files: [] });
      }
      if (target === "https://www.googleapis.com/drive/v3/files?fields=id" && init?.method === "POST") {
        folderCreates += 1;
        return Response.json({ id: folderCreates === 1 ? "1AutoCreatedRootId999" : "1AutoCreatedSubOther99" });
      }
      if (target.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        capturedBody = new TextDecoder().decode(init?.body as Uint8Array);
        return Response.json({ id: "1UploadedInFolderId9999" });
      }
      if (target.startsWith("https://www.googleapis.com/drive/v3/files/1LegacyFlatFileId999?fields=id,parents")) {
        return Response.json({ id: "1LegacyFlatFileId999", parents: ["1AutoCreatedRootId999"] });
      }
      if (target.startsWith("https://www.googleapis.com/drive/v3/files/1LegacyFlatFileId999?") && init?.method === "PATCH") {
        patchedQuery = target;
        return Response.json({ id: "1LegacyFlatFileId999", parents: ["1AutoCreatedSubOther99"] });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    try {
      await uploadDriveFile(noFolderEnv, {
        name: "notes.txt",
        contentType: "text/plain",
        bytes: new TextEncoder().encode("hello"),
        category: "other",
        appId: "doc-auto-1"
      });
      await uploadDriveFile(noFolderEnv, {
        name: "notes2.txt",
        contentType: "text/plain",
        bytes: new TextEncoder().encode("world"),
        category: "other",
        appId: "doc-auto-2"
      });
      // 1 root Personal Agent folder + 1 "04 - Working & Misc" subfolder reused across uploads
      expect(folderCreates).toBe(2);
      expect(capturedBody).toContain('"parents":["1AutoCreatedSubOther99"]');

      const moved = await moveDriveFileToCategory(noFolderEnv, "1LegacyFlatFileId999", "other");
      expect(moved.moved).toBe(true);
      expect(moved.targetFolder).toBe("04 - Working & Misc");
      expect(patchedQuery).toContain("addParents=1AutoCreatedSubOther99");
      expect(patchedQuery).toContain("removeParents=1AutoCreatedRootId999");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("dashboard HTML auth gate and script integrity", () => {
  it("renders only the login gate when unauthenticated with valid browser JS", () => {
    const html = dashboardHtml(false);
    const match = html.match(/<script>([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    expect(() => new Function(match![1])).not.toThrow();
    expect(html).toContain('id="loginForm"');
    expect(html).not.toContain('id="profileJson"');
    expect(html).not.toContain('id="uploadBtn"');
    expect(html).not.toContain("/api/documents");
    expect(html).not.toContain("/api/data");
  });

  it("renders the full workspace when authenticated with valid browser JS", () => {
    const html = dashboardHtml(true);
    const match = html.match(/<script>([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    expect(() => new Function(match![1])).not.toThrow();
    expect(html).toContain('id="logoutBtn"');
    expect(html).toContain('id="profileJson"');
    expect(html).toContain('id="uploadBtn"');
    expect(html).toContain('id="tab-documents"');
    expect(html).toContain('id="loadInboxBtn"');
    expect(html).toContain('id="evolvePersonaBtn"');
    expect(html).toContain('id="analyzeVisionBtn"');
    expect(html).toContain('id="organizeDriveBtn"');
  });
});

describe("conversation memory, evolving persona, and task routing", () => {
  it("keeps up to 16 recent non-empty turns with channel labels and injects personaSummary", () => {
    const history = Array.from({ length: 19 }, (_, idx) => ({
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      channel: (idx % 2 === 0 ? "telegram" : "dashboard") as "telegram" | "dashboard",
      content: idx === 18 ? "   " : `turn-${idx}`
    }));
    const messages = buildMessages({
      mode: "career",
      instruction: "Next step?",
      context: "{}",
      requestId: "req-1",
      personaSummary: {
        summary: "Direct, solution-focused technical engineer who values clear pricing floors.",
        communicationStyle: "Concise English and Bengali",
        strengthsAndTraits: ["ELV systems", "Cloudflare automation"],
        prioritiesAndBoundaries: ["50000 BDT floor"],
        turnCountAtLastUpdate: 12,
        version: 3,
        updatedAt: "2026-12-23T00:00:00Z"
      },
      conversationHistory: history
    });
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("Evolving owner understanding (v3");
    expect(messages[0].content).toContain("Concise English and Bengali");
    expect(messages[messages.length - 1].role).toBe("user");
    expect(messages[messages.length - 1].content).toContain("Next step?");
    const middle = messages.slice(1, -1);
    expect(middle).toHaveLength(15);
    expect(middle[0].content).toContain("turn-3");
    expect(middle[1].content).toBe("[telegram] turn-4");
  });

  it("identifies heavy reasoning tasks and parses evolving persona JSON", () => {
    expect(isHeavyReasoningTask({ mode: "career", instruction: "hi", context: "{}", requestId: "1", taskType: "chat" })).toBe(false);
    expect(isHeavyReasoningTask({ mode: "career", instruction: "draft", context: "{}", requestId: "2", taskType: "drafting" })).toBe(true);
    expect(isHeavyReasoningTask({ mode: "outsourcing", instruction: "review", context: "{}", requestId: "3" })).toBe(true);

    const parsed = parsePersonaJson(
      '```json\n{"summary":"Analytical builder focused on automation.","communicationStyle":"Direct and practical","strengthsAndTraits":["Security systems","Workers"],"prioritiesAndBoundaries":["Verify budget upfront"]}\n```',
      { summary: "", communicationStyle: "", strengthsAndTraits: [], prioritiesAndBoundaries: [], turnCountAtLastUpdate: 0, version: 0, updatedAt: "" },
      18
    );
    expect(parsed.summary).toContain("Analytical builder");
    expect(parsed.turnCountAtLastUpdate).toBe(18);
    expect(parsed.strengthsAndTraits).toEqual(["Security systems", "Workers"]);
  });
});

describe("vision image validation and provider routing", () => {
  it("validates PNG/JPEG/WEBP magic bytes and rejects mismatched or invalid files", () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    expect(detectImageMime(pngBytes, "image/png")).toBe("image/png");
    expect(() => detectImageMime(pngBytes, "image/jpeg")).toThrow(/does not match/);
    expect(() => detectImageMime(new Uint8Array(20))).toThrow(/Unsupported image format/);
  });

  it("routes images to an enabled OpenAI-compatible vision endpoint", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const originalFetch = globalThis.fetch;
    let capturedModel = "";
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (target === "https://vision.example.com/v1/chat/completions") {
        const body = JSON.parse(String(init?.body)) as { model: string };
        capturedModel = body.model;
        return Response.json({ choices: [{ message: { content: "Senior CCTV & Cloudflare Role — $3000/mo" } }] });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    const visionEnv = {
      VISION_PROVIDER_ENABLED: "true",
      VISION_PROVIDER_BASE_URL: "https://vision.example.com/v1",
      VISION_PROVIDER_MODEL: "gemini-2.5-flash",
      VISION_PROVIDER_API_KEY: "test-key"
    } as Env;

    try {
      // stub stateStub provider health by providing an AGENT_STATE mock
      const mockState = {
        idFromName: () => ({} as DurableObjectId),
        get: () => ({
          fetch: async (reqUrl: string) => {
            if (reqUrl.includes("provider-health")) return Response.json({});
            return Response.json({ ok: true });
          }
        })
      } as unknown as DurableObjectNamespace;
      const res = await analyzeImage({ ...visionEnv, AGENT_STATE: mockState }, {
        bytes: pngBytes,
        mimeType: "image/png",
        prompt: "Read job title"
      });
      expect(capturedModel).toBe("gemini-2.5-flash");
      expect(res.provider).toBe("vision-external");
      expect(res.text).toContain("Senior CCTV");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Gmail API v3 adapter", () => {
  const gmailEnv = {
    GMAIL_ENABLED: "true",
    GOOGLE_CLIENT_ID: "gmail-client-id",
    GOOGLE_CLIENT_SECRET: "gmail-client-secret",
    GMAIL_REFRESH_TOKEN: "gmail-refresh-token"
  } as Env;

  it("checks configuration flag and falls back to GOOGLE_REFRESH_TOKEN", () => {
    expect(isGmailConfigured({} as Env)).toBe(false);
    expect(isGmailConfigured({ GMAIL_ENABLED: "false", GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", GOOGLE_REFRESH_TOKEN: "c" } as Env)).toBe(false);
    expect(isGmailConfigured({ GMAIL_ENABLED: "true", GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", GOOGLE_REFRESH_TOKEN: "c" } as Env)).toBe(true);
    expect(isGmailConfigured(gmailEnv)).toBe(true);
  });

  it("encodes base64url safely and sanitizes MIME headers and attachments", () => {
    expect(bytesToBase64Url(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe("-__-");
    const plain = buildGmailMimeMessage({
      to: "client@example.com\r\nBcc: evil@example.com",
      subject: "প্রজেক্ট প্রস্তাব",
      body: "Hello from agent"
    });
    expect(plain).toContain("To: client@example.com Bcc: evil@example.com\r\n");
    expect(plain).toContain("Subject: =?UTF-8?B?");
    expect(plain).not.toContain("\r\nBcc:");

    const withAttachment = buildGmailMimeMessage({
      to: "hr@example.com",
      subject: "CV",
      body: "Attached",
      boundary: "test-mail-boundary",
      attachments: [{ name: 'resume".pdf', contentType: "application/pdf", bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }]
    });
    expect(withAttachment).toContain('multipart/mixed; boundary="test-mail-boundary"');
    expect(withAttachment).toContain('filename="resume_.pdf"');
    expect(withAttachment).toContain("JVBERg==");
  });

  it("sends and lists Gmail messages with token caching", async () => {
    const originalFetch = globalThis.fetch;
    let tokenCalls = 0;
    let sentRaw = "";
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (target === "https://oauth2.googleapis.com/token") {
        tokenCalls += 1;
        return Response.json({ access_token: "ya29.gmail-mock", expires_in: 3600 });
      }
      if (target === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { raw: string };
        sentRaw = body.raw;
        return Response.json({ id: "msg-sent-1" });
      }
      if (target.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages?q=")) {
        return Response.json({ messages: [{ id: "msg123", threadId: "thr123" }] });
      }
      if (target.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/msg123?")) {
        return Response.json({
          id: "msg123",
          threadId: "thr123",
          snippet: "Interview invitation for Remote Engineer",
          payload: {
            headers: [
              { name: "From", value: "recruiter@example.com" },
              { name: "Subject", value: "Interview Next Week" },
              { name: "Date", value: "Mon, 23 Dec 2026 10:00:00 +0000" }
            ]
          }
        });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    try {
      const sent = await sendGmailMessage(gmailEnv, {
        to: "client@example.com",
        subject: "Proposal",
        body: "Hello"
      });
      expect(sent.messageId).toBe("msg-sent-1");
      expect(sentRaw).toBeTruthy();

      const inbox = await listRecentGmailMessages(gmailEnv, { query: "newer_than:7d", maxResults: 5 });
      expect(inbox).toHaveLength(1);
      expect(inbox[0].subject).toBe("Interview Next Week");
      expect(inbox[0].from).toBe("recruiter@example.com");
      expect(tokenCalls).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("open public job API parsers", () => {
  it("parses RemoteOK, Remotive, and Arbeitnow responses cleanly", () => {
    const remoteOk = parseRemoteOkJobs([
      { legal: "notice row without position" },
      { id: 42, position: "Security Engineer", company: "Acme", location: "Worldwide", salary_min: 70000, salary_max: 90000, url: "https://remoteok.com/remote-jobs/42", description: "<p>Build <b>secure</b> systems</p>" }
    ]);
    expect(remoteOk).toHaveLength(1);
    expect(remoteOk[0].title).toBe("Security Engineer");
    expect(remoteOk[0].salaryText).toBe("$70000-$90000/yr");
    expect(remoteOk[0].description).toBe("Build secure systems");

    const remotive = parseRemotiveJobs({
      jobs: [{ id: 9, title: "AI Automation Specialist", company_name: "Beta", job_type: "contract", candidate_required_location: "Worldwide", salary: "$4k/mo", url: "https://remotive.com/jobs/9", description: "<div>Workflows</div>" }]
    });
    expect(remotive).toHaveLength(1);
    expect(remotive[0].kind).toBe("contract");
    expect(remotive[0].remote).toBe(true);

    const arbeitnow = parseArbeitnowJobs({
      data: [{ slug: "sys-eng-1", title: "Systems Engineer", company_name: "Gamma", location: "Berlin", remote: true, url: "https://www.arbeitnow.com/jobs/sys-eng-1", description: "<p>Cloudflare &amp; Linux</p>" }]
    });
    expect(arbeitnow).toHaveLength(1);
    expect(arbeitnow[0].remote).toBe(true);
    expect(arbeitnow[0].source).toBe("arbeitnow");
  });
});

describe("Priority Bundle 1: Drive folder DO cache, contract folder, and -15% pre-LLM filter", () => {
  it("supports 05 - Active Contracts & Clients and persists + heals Drive folder cache via AGENT_STATE", async () => {
    expect(folderNameForCategory("contract")).toBe("05 - Active Contracts & Clients");

    const doStore: Record<string, string> = {};
    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/drive-folders") && (!init?.method || init.method === "GET")) {
            return Response.json({ ...doStore });
          }
          if (reqUrl.endsWith("/drive-folders") && init?.method === "PUT") {
            const body = JSON.parse(String(init.body)) as { cacheKey: string; folderId: string };
            doStore[body.cacheKey] = body.folderId;
            return Response.json({ ok: true });
          }
          if (reqUrl.endsWith("/drive-folders") && init?.method === "DELETE") {
            const body = JSON.parse(String(init.body)) as { prefix?: string };
            for (const key of Object.keys(doStore)) {
              if (!body.prefix || key.startsWith(body.prefix)) delete doStore[key];
            }
            return Response.json({ ok: true });
          }
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const cachedEnv = {
      AGENT_STATE: mockState,
      GOOGLE_CLIENT_ID: "do-cache-client",
      GOOGLE_CLIENT_SECRET: "do-cache-secret",
      GOOGLE_REFRESH_TOKEN: "do-cache-refresh"
    } as Env;

    const originalFetch = globalThis.fetch;
    let searchCalls = 0;
    let uploadAttempt = 0;
    globalThis.fetch = (async (url: string | URL | Request) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (target === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "ya29.cache-token", expires_in: 3600 });
      }
      if (target.startsWith("https://www.googleapis.com/drive/v3/files?q=")) {
        searchCalls += 1;
        return Response.json({ files: [{ id: searchCalls % 2 === 1 ? "1RootPersistedFolder99" : "1ContractFolderId999" }] });
      }
      if (target.startsWith("https://www.googleapis.com/upload/drive/v3/files")) {
        uploadAttempt += 1;
        // First upload triggers a stale cached 404 recovery on attempt 1, then succeeds
        if (uploadAttempt === 1) return new Response("Not Found", { status: 404 });
        return Response.json({ id: "1ContractUploadedId99" });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    try {
      const res = await uploadDriveFile(cachedEnv, {
        name: "signed-sow.pdf",
        contentType: "application/pdf",
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        category: "contract",
        appId: "doc-contract-1"
      });
      expect(res.fileId).toBe("1ContractUploadedId99");
      expect(uploadAttempt).toBe(2);
      expect(Object.values(doStore)).toContain("1RootPersistedFolder99");
      expect(Object.values(doStore)).toContain("1ContractFolderId999");
      // Second upload uses cached folders without additional Drive search queries
      const priorSearches = searchCalls;
      await uploadDriveFile(cachedEnv, {
        name: "amendment.pdf",
        contentType: "application/pdf",
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        category: "contract",
        appId: "doc-contract-2"
      });
      expect(searchCalls).toBe(priorSearches);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("discards listings >15% below BDT floor, scam, unpaid, or expired, while keeping -15%..0% tolerance leads", () => {
    const floors = { minimumMonthlySalaryBDT: 50000, minimumProjectValueBDT: 50000 };

    expect(extractExplicitMonthlyBDT("BDT 40,000/month")).toBe(40000);
    expect(extractExplicitMonthlyBDT("3000 BDT/day")).toBeUndefined();

    // Strictly below -15% (42,500 BDT) -> discard
    const tooLowProject = screenOpportunityCandidate({ title: "CCTV Setup", kind: "contract", projectValueBDT: 42000 }, floors);
    expect(tooLowProject.accept).toBe(false);
    expect(tooLowProject.reason).toBe("below_15_percent_floor");

    const tooLowSalary = screenOpportunityCandidate({ title: "SysAdmin", kind: "employment", salaryText: "BDT 40k/mo" }, floors);
    expect(tooLowSalary.accept).toBe(false);
    expect(tooLowSalary.reason).toBe("below_15_percent_floor");

    // Within -15%..0% tolerance (45,000 BDT) -> keep & flag
    const toleranceLead = screenOpportunityCandidate({ title: "CCTV Setup", kind: "contract", projectValueBDT: 45000 }, floors);
    expect(toleranceLead.accept).toBe(true);
    expect(toleranceLead.withinToleranceZone).toBe(true);

    const flags = assessOpportunityQuality({
      id: "tol-1", title: "CCTV Setup", source: "manual", kind: "contract", remote: false,
      score: 60, status: "new", discoveredAt: new Date().toISOString(), projectValueBDT: 45000
    }, 50000, 50000);
    expect(flags.some((f) => f.includes("15% negotiation tolerance"))).toBe(true);

    // Scam / unpaid / expired -> discard
    expect(screenOpportunityCandidate({ title: "Security Lead", description: "Pay a registration fee to apply", kind: "employment" }, floors).reason).toBe("scam_spam");
    expect(screenOpportunityCandidate({ title: "Volunteer Dev", description: "Unpaid internship", kind: "employment" }, floors).reason).toBe("unpaid");
    expect(screenOpportunityCandidate({ title: "Old Role", description: "Listing expired and position filled", kind: "employment" }, floors).reason).toBe("expired");
  });

  it("skips low-score (<25) and scam-flagged unshortlisted items from LLM selection", () => {
    const opps: OpportunityRecord[] = [
      { id: "junk", title: "Junk", source: "rss", remote: false, kind: "employment", score: 15, status: "new", discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "flagged", title: "Scammy", source: "rss", remote: true, kind: "employment", score: 80, status: "new", qualityFlags: ["Potential scam language"], discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "good", title: "Good Role", source: "rss", remote: true, kind: "employment", score: 70, status: "new", discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "shortlisted-low", title: "Manual Shortlist", source: "manual", remote: false, kind: "employment", score: 20, status: "shortlisted", discoveredAt: "2026-12-23T00:00:00Z" }
    ];
    const selected = selectPendingAgentOpportunities(opps, "career");
    expect(selected.map((o) => o.id)).toEqual(["good", "shortlisted-low"]);
  });
});

describe("Priority Bundle 2: 1-tap Telegram inline cockpit & high-fit auto-briefing", () => {
  it("extracts verified contact emails while ignoring noreply and example placeholders", () => {
    expect(extractVerifiedEmailFromOpportunity({ description: "Apply via noreply@jobs.com or admin@example.com" })).toBeUndefined();
    expect(extractVerifiedEmailFromOpportunity({ description: "Contact mailto:hiring@dhakatech.io for interviews" })).toBe("hiring@dhakatech.io");
    expect(extractVerifiedEmailFromOpportunity({ notes: "Direct lead: cto@clientfirm.com" })).toBe("cto@clientfirm.com");
  });

  it("parses JSON briefs cleanly, falls back safely, and keeps Telegram callback_data <= 64 bytes", () => {
    const jsonBrief = parseHighFitBrief(
      '```json\n{"whyItFits":"Strong ELV + Cloudflare fit","rateAndRiskCheck":"Above 50k floor","recommendedAction":"Approve email send","subject":"Remote ELV Automation Lead","draftBody":"Hello team, I can deliver this cleanly."}\n```',
      { title: "ELV Lead", organization: "Acme" }
    );
    expect(jsonBrief.whyItFits).toContain("ELV + Cloudflare");
    expect(jsonBrief.subject).toBe("Remote ELV Automation Lead");

    const plainBrief = parseHighFitBrief("Concise cover pitch body.", { title: "Network Security", organization: "Beta" });
    expect(plainBrief.subject).toBe("Network Security — Beta");
    expect(plainBrief.draftBody).toBe("Concise cover pitch body.");

    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    const commKb = buildTelegramDecisionKeyboard({ commId: uuid, url: "https://jobs.example.com/1" });
    const appKb = buildTelegramDecisionKeyboard({ applicationId: uuid, url: "http://insecure.example.com/1" });
    for (const row of [...commKb, ...appKb]) {
      for (const btn of row) {
        if (btn.callback_data) {
          expect(new TextEncoder().encode(btn.callback_data).byteLength).toBeLessThanOrEqual(64);
        }
      }
    }
    expect(commKb).toHaveLength(2);
    expect(appKb).toHaveLength(1); // insecure http:// link excluded
  });

  it("auto-drafts only non-scam >=65 score leads up to MAX_AUTO_DRAFTS_PER_RUN and posts Telegram inline cards", async () => {
    expect(AUTO_DRAFT_MIN_SCORE).toBe(65);
    expect(MAX_AUTO_DRAFTS_PER_RUN).toBe(3);

    const apps: ApplicationRecord[] = [
      { id: "app-existing", opportunityId: "opp-already-drafted", stage: "drafted", createdAt: "2026-12-23T00:00:00Z", updatedAt: "2026-12-23T00:00:00Z" }
    ];
    const comms: CommunicationRecord[] = [];
    const profile: PersonalProfile = {
      name: "Sakib", location: "Dhaka", languages: ["English"], primaryTracks: ["Cloudflare"],
      skills: ["Cloudflare Workers"], minimumMonthlySalaryBDT: 50000, maximumMonthlySalaryBDT: 150000,
      minimumProjectValueBDT: 50000, preferredChannels: ["telegram"], targetMarkets: ["Global"], portfolioProjects: []
    };

    const pending: OpportunityRecord[] = [
      { id: "opp-low", title: "Low Score", source: "rss", remote: true, kind: "employment", score: 60, status: "new", discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "opp-scam", title: "Scam High", source: "rss", remote: true, kind: "employment", score: 95, qualityFlags: ["Potential scam language"], status: "new", discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "opp-already-drafted", title: "Old Drafted", source: "rss", remote: true, kind: "employment", score: 90, status: "new", discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "opp-hi-1", title: "Lead 1 With Email", source: "manual", remote: true, kind: "contract", score: 88, status: "new", description: "Write to founder@clientone.io", url: "https://clientone.io/job", discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "opp-hi-2", title: "Lead 2 No Email", source: "manual", remote: true, kind: "contract", score: 82, status: "new", url: "https://clienttwo.io/job", discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "opp-hi-3", title: "Lead 3", source: "manual", remote: true, kind: "employment", score: 75, status: "new", discoveredAt: "2026-12-23T00:00:00Z" },
      { id: "opp-hi-4", title: "Lead 4 Over Cap", source: "manual", remote: true, kind: "employment", score: 70, status: "new", discoveredAt: "2026-12-23T00:00:00Z" }
    ];

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/profile")) return Response.json(profile);
          if (reqUrl.endsWith("/memory")) return Response.json([]);
          if (reqUrl.endsWith("/opportunities")) return Response.json(pending);
          if (reqUrl.endsWith("/persona")) return Response.json({ summary: "", communicationStyle: "", strengthsAndTraits: [], prioritiesAndBoundaries: [], turnCountAtLastUpdate: 0, version: 0, updatedAt: "" });
          if (reqUrl.endsWith("/provider-health")) return Response.json({});
          if (reqUrl.endsWith("/usage/reserve")) return Response.json({ allowed: true, usage: {} });
          if (reqUrl.endsWith("/applications") && (!init?.method || init.method === "GET")) return Response.json(apps);
          if (reqUrl.endsWith("/applications") && init?.method === "POST") {
            const rec = JSON.parse(String(init.body)) as ApplicationRecord;
            apps.push(rec);
            return Response.json(rec, { status: 201 });
          }
          if (reqUrl.endsWith("/applications") && init?.method === "PATCH") {
            const patch = JSON.parse(String(init.body)) as Partial<ApplicationRecord> & { id: string };
            const found = apps.find((a) => a.id === patch.id)!;
            Object.assign(found, patch);
            return Response.json(found);
          }
          if (reqUrl.endsWith("/communications") && init?.method === "POST") {
            const rec = JSON.parse(String(init.body)) as CommunicationRecord;
            comms.push(rec);
            return Response.json(rec, { status: 201 });
          }
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const sentPayloads: Array<{ text: string; reply_markup?: { inline_keyboard: unknown[][] } }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (target === "https://llm.example.com/v1/chat/completions") {
        return Response.json({
          choices: [{
            message: {
              content: JSON.stringify({
                whyItFits: "Matches core automation track.",
                rateAndRiskCheck: "Above floor.",
                recommendedAction: "Approve draft.",
                subject: "Automation Proposal",
                draftBody: "Hi, I can deliver this workflow on Cloudflare Workers."
              })
            }
          }]
        });
      }
      if (target === "https://api.telegram.org/bottest-token/sendMessage") {
        sentPayloads.push(JSON.parse(String(init?.body)) as { text: string; reply_markup?: { inline_keyboard: unknown[][] } });
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    const briefEnv = {
      AGENT_STATE: mockState,
      TELEGRAM_BOT_TOKEN: "test-token",
      TELEGRAM_CHAT_ID: "999001",
      REASONING_PREFER_EXTERNAL: "true",
      FREE_FALLBACK_A_ENABLED: "true",
      FREE_FALLBACK_A_BASE_URL: "https://llm.example.com/v1",
      FREE_FALLBACK_A_MODEL: "gemini-2.5-flash",
      FREE_FALLBACK_A_API_KEY: "test-ai-key"
    } as Env;

    try {
      const result = await processHighFitBriefs(briefEnv, pending, "outsourcing");
      expect(result.draftedOpportunityIds).toEqual(["opp-hi-1", "opp-hi-2", "opp-hi-3"]);
      expect(result.cardsSent).toBe(3);
      expect(comms).toHaveLength(1);
      expect(comms[0].recipient).toBe("founder@clientone.io");
      expect(sentPayloads[0].text).toContain("High-Fit Lead (Score: 88/100)");
      expect(JSON.stringify(sentPayloads[0].reply_markup?.inline_keyboard)).toContain(`comm:send:${comms[0].id}`);
      expect(JSON.stringify(sentPayloads[1].reply_markup?.inline_keyboard)).toContain("app:keep:");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("routes authenticated Telegram callback_query actions safely, enforces owner chat & dedup, and guards disabled email send", async () => {
    const comms: CommunicationRecord[] = [
      { id: "comm-1111", channel: "email", recipient: "hr@acme.io", subject: "Application", body: "Draft body", relatedOpportunityId: "opp-1", relatedApplicationId: "app-1", status: "draft", createdAt: "2026-12-23T00:00:00Z" }
    ];
    const apps: ApplicationRecord[] = [
      { id: "app-1", opportunityId: "opp-1", stage: "drafted", createdAt: "2026-12-23T00:00:00Z", updatedAt: "2026-12-23T00:00:00Z" }
    ];
    const opps: OpportunityRecord[] = [
      { id: "opp-1", title: "Cloudflare Role", source: "manual", remote: true, kind: "contract", score: 85, status: "new", discoveredAt: "2026-12-23T00:00:00Z" }
    ];
    const updateClaims = new Map<number, string>();

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/communications") && (!init?.method || init.method === "GET")) return Response.json(comms);
          if (reqUrl.endsWith("/communications") && init?.method === "PATCH") {
            const patch = JSON.parse(String(init.body)) as Partial<CommunicationRecord> & { id: string };
            const found = comms.find((c) => c.id === patch.id)!;
            Object.assign(found, patch);
            return Response.json(found);
          }
          if (reqUrl.endsWith("/applications") && (!init?.method || init.method === "GET")) return Response.json(apps);
          if (reqUrl.endsWith("/applications") && init?.method === "PATCH") {
            const patch = JSON.parse(String(init.body)) as Partial<ApplicationRecord> & { id: string };
            const found = apps.find((a) => a.id === patch.id)!;
            Object.assign(found, patch);
            return Response.json(found);
          }
          if (reqUrl.endsWith("/opportunities") && (!init?.method || init.method === "GET")) return Response.json(opps);
          if (reqUrl.endsWith("/opportunities") && init?.method === "PATCH") {
            const patch = JSON.parse(String(init.body)) as Partial<OpportunityRecord> & { id: string };
            const found = opps.find((o) => o.id === patch.id)!;
            Object.assign(found, patch);
            return Response.json(found);
          }
          if (reqUrl.endsWith("/telegram/update/claim")) {
            const { updateId } = JSON.parse(String(init?.body)) as { updateId: number };
            if (updateClaims.has(updateId)) return Response.json({ claimed: false }, { status: 409 });
            updateClaims.set(updateId, "processing");
            return Response.json({ claimed: true });
          }
          if (reqUrl.endsWith("/telegram/update/complete")) {
            const { updateId } = JSON.parse(String(init?.body)) as { updateId: number };
            updateClaims.set(updateId, "done");
            return Response.json({ ok: true });
          }
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const tgEnv = {
      AGENT_STATE: mockState,
      TELEGRAM_BOT_TOKEN: "tg-bot-token",
      TELEGRAM_CHAT_ID: "123456",
      TELEGRAM_WEBHOOK_SECRET: "secret_token_123"
    } as Env;

    // 1. Disabled email send must NOT flip draft to "failed"
    const blockedSend = await handleCallbackAction(tgEnv, "comm:send:comm-1111");
    expect(blockedSend.toast).toBe("Channel not enabled");
    expect(comms[0].status).toBe("draft");

    // 2. Reject communication marks "rejected" and repeat tap returns idempotent state
    const rejComm = await handleCallbackAction(tgEnv, "comm:rej:comm-1111");
    expect(rejComm.toast).toBe("Draft rejected");
    expect(comms[0].status).toBe("rejected");
    const repeatRej = await handleCallbackAction(tgEnv, "comm:rej:comm-1111");
    expect(repeatRej.toast).toBe("Already rejected");

    // 3. Shortlist & Reject application syncs both Application and Opportunity
    expect((await handleCallbackAction(tgEnv, "app:keep:app-1")).toast).toBe("Shortlisted!");
    expect(apps[0].stage).toBe("shortlisted");
    expect(opps[0].status).toBe("shortlisted");
    expect((await handleCallbackAction(tgEnv, "app:rej:app-1")).toast).toBe("Lead rejected");
    expect(apps[0].stage).toBe("rejected");
    expect(opps[0].status).toBe("rejected");

    // 4. Full webhook handles wrong owner chat rejection + callback ack + duplicate suppression
    const originalFetch = globalThis.fetch;
    const tgApiCalls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      tgApiCalls.push(target);
      return Response.json({ ok: true });
    }) as typeof fetch;

    try {
      const makeWebhookReq = (payload: unknown) =>
        new Request("https://worker.example/api/telegram/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Telegram-Bot-Api-Secret-Token": "secret_token_123"
          },
          body: JSON.stringify(payload)
        });

      const wrongChatRes = await handleTelegramWebhook(
        makeWebhookReq({ update_id: 501, callback_query: { id: "cb-1", from: { id: 999999 }, message: { chat: { id: 999999 } }, data: "app:keep:app-1" } }),
        tgEnv
      );
      expect(await wrongChatRes.json()).toEqual({ ok: true, ignored: true });

      const validCbPayload = { update_id: 502, callback_query: { id: "cb-2", from: { id: 123456 }, message: { chat: { id: 123456 } }, data: "app:keep:app-1" } };
      const okRes = await handleTelegramWebhook(makeWebhookReq(validCbPayload), tgEnv);
      expect(await okRes.json()).toEqual({ ok: true });
      expect(tgApiCalls.some((c) => c.endsWith("/answerCallbackQuery"))).toBe(true);
      expect(tgApiCalls.some((c) => c.endsWith("/sendMessage"))).toBe(true);

      const dupRes = await handleTelegramWebhook(makeWebhookReq(validCbPayload), tgEnv);
      expect(await dupRes.json()).toEqual({ ok: true, duplicate: true });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Priority Bundle 3: Two-way Gmail loop, MIME threading, and trusted job-alert watcher", () => {
  it("builds sanitized MIME threading headers and trusted job-alert queries", async () => {
    const query = buildTrustedJobAlertQuery();
    expect(query).toContain("in:inbox is:unread newer_than:3d -from:me");
    expect(TRUSTED_JOB_ALERT_DOMAINS).toContain("remoteok.com");
    expect(TRUSTED_JOB_ALERT_DOMAINS).toContain("bdjobs.com");
    expect(query).toContain("from:linkedin.com");
    expect(buildTrustedJobAlertQuery("label:Job-Alerts")).toBe("label:Job-Alerts");

    const mime = buildGmailMimeMessage({
      to: "client@acme.io",
      subject: "Re: CCTV SOW",
      body: "Sounds good.",
      inReplyTo: "<msg-123@mail.acme.io>\r\nBcc: leak@evil.com"
    });
    expect(mime).toContain("In-Reply-To: <msg-123@mail.acme.io> Bcc: leak@evil.com\r\n");
    expect(mime).toContain("References: <msg-123@mail.acme.io> Bcc: leak@evil.com\r\n");
    expect(mime).not.toContain("\r\nBcc:");

    const originalFetch = globalThis.fetch;
    let capturedBody = "";
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (target === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "ya29.thread-token", expires_in: 3600 });
      }
      if (target === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send" && init?.method === "POST") {
        capturedBody = String(init.body);
        return Response.json({ id: "msg-threaded-2", threadId: "thr-existing-1" });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    try {
      const sent = await sendGmailMessage({
        GMAIL_ENABLED: "true",
        GOOGLE_CLIENT_ID: "cid",
        GOOGLE_CLIENT_SECRET: "csec",
        GMAIL_REFRESH_TOKEN: "rtok-thread"
      } as Env, {
        to: "client@acme.io",
        subject: "Re: CCTV SOW",
        body: "Reply text",
        threadId: "thr-existing-1",
        inReplyTo: "<orig-1@acme.io>"
      });
      expect(sent).toEqual({ messageId: "msg-threaded-2", threadId: "thr-existing-1" });
      expect(JSON.parse(capturedBody).threadId).toBe("thr-existing-1");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("extracts inbound BDT offers accurately across salary and fixed project formats", () => {
    expect(extractInboundOfferBDT("We can offer BDT 40,000/month")).toEqual({ amountBDT: 40000, valueKind: "monthly_salary" });
    expect(extractInboundOfferBDT("Our fixed project budget is 65k BDT total")).toEqual({ amountBDT: 65000, valueKind: "project_value" });
  });

  it("correlates tracked Gmail replies into threaded counter-drafts + Telegram alerts and filters trusted job alerts", async () => {
    let watcherState: GmailWatcherState = { processedMessageIds: [] };
    const comms: CommunicationRecord[] = [
      {
        id: "comm-sent-0",
        channel: "email",
        recipient: "buyer@clientfirm.com",
        subject: "Enterprise CCTV Proposal",
        body: "Initial pitch",
        relatedOpportunityId: "opp-cctv-1",
        relatedApplicationId: "app-cctv-1",
        externalMessageId: "msg-own-0",
        externalThreadId: "thr-client-1",
        status: "sent",
        createdAt: "2026-12-23T00:00:00Z"
      }
    ];
    const apps: ApplicationRecord[] = [
      { id: "app-cctv-1", opportunityId: "opp-cctv-1", stage: "contacted", createdAt: "2026-12-23T00:00:00Z", updatedAt: "2026-12-23T00:00:00Z" }
    ];
    const opps: OpportunityRecord[] = [
      { id: "opp-cctv-1", title: "Enterprise CCTV Upgrade", source: "manual", remote: false, kind: "contract", score: 85, status: "contacted", discoveredAt: "2026-12-23T00:00:00Z" }
    ];
    const policy: NegotiationPolicy = {
      minimumMonthlySalaryBDT: 50000,
      minimumProjectValueBDT: 50000,
      minimumProjectDurationDays: 14,
      allowedTopics: ["salary", "project scope"],
      requireApprovalFor: ["contract"]
    };
    const profile: PersonalProfile = {
      name: "Sakib", location: "Dhaka", languages: ["English"], primaryTracks: ["CCTV"],
      skills: ["IP CCTV", "Cloudflare Workers"], minimumMonthlySalaryBDT: 50000, maximumMonthlySalaryBDT: 150000,
      minimumProjectValueBDT: 50000, preferredChannels: ["telegram", "email"], targetMarkets: ["Global"], portfolioProjects: []
    };

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/gmail/watcher") && (!init?.method || init.method === "GET")) return Response.json(watcherState);
          if (reqUrl.endsWith("/gmail/watcher") && init?.method === "PUT") {
            watcherState = JSON.parse(String(init.body)) as GmailWatcherState;
            return Response.json(watcherState);
          }
          if (reqUrl.endsWith("/communications") && (!init?.method || init.method === "GET")) return Response.json(comms);
          if (reqUrl.endsWith("/communications") && init?.method === "POST") {
            const rec = JSON.parse(String(init.body)) as CommunicationRecord;
            comms.push(rec);
            return Response.json(rec, { status: 201 });
          }
          if (reqUrl.endsWith("/applications") && (!init?.method || init.method === "GET")) return Response.json(apps);
          if (reqUrl.endsWith("/applications") && init?.method === "PATCH") {
            const patch = JSON.parse(String(init.body)) as Partial<ApplicationRecord> & { id: string };
            const found = apps.find((a) => a.id === patch.id)!;
            Object.assign(found, patch);
            return Response.json(found);
          }
          if (reqUrl.endsWith("/opportunities") && (!init?.method || init.method === "GET")) return Response.json(opps);
          if (reqUrl.endsWith("/opportunities") && init?.method === "POST") {
            const rec = JSON.parse(String(init.body)) as OpportunityRecord;
            opps.push(rec);
            return Response.json(rec, { status: 201 });
          }
          if (reqUrl.endsWith("/policy")) return Response.json(policy);
          if (reqUrl.endsWith("/profile")) return Response.json(profile);
          if (reqUrl.endsWith("/memory")) return Response.json([]);
          if (reqUrl.endsWith("/persona")) return Response.json({ summary: "", communicationStyle: "", strengthsAndTraits: [], prioritiesAndBoundaries: [], turnCountAtLastUpdate: 0, version: 0, updatedAt: "" });
          if (reqUrl.endsWith("/provider-health")) return Response.json({});
          if (reqUrl.endsWith("/usage/reserve")) return Response.json({ allowed: true, usage: {} });
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const toB64Url = (s: string) => bytesToBase64Url(new TextEncoder().encode(s));
    const telegramSent: Array<{ text: string; reply_markup?: { inline_keyboard: unknown[][] } }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (target === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "ya29.watch-token", expires_in: 3600 });
      }
      if (target === "https://gmail.googleapis.com/gmail/v1/users/me/threads/thr-client-1?format=full") {
        return Response.json({
          id: "thr-client-1",
          messages: [
            { id: "msg-own-0", threadId: "thr-client-1", payload: { headers: [{ name: "From", value: "me@example.com" }] } },
            {
              id: "msg-client-reply-1",
              threadId: "thr-client-1",
              snippet: "Can we do fixed project budget 40,000 BDT?",
              payload: {
                mimeType: "text/plain",
                headers: [
                  { name: "From", value: "Buyer <buyer@clientfirm.com>" },
                  { name: "Subject", value: "Re: Enterprise CCTV Proposal" },
                  { name: "Message-ID", value: "<reply-001@clientfirm.com>" }
                ],
                body: { data: toB64Url("Thanks! Our fixed project budget is BDT 40,000 right now.") }
              }
            }
          ]
        });
      }
      if (target.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages?q=")) {
        return Response.json({ messages: [{ id: "alert-good-1" }, { id: "alert-low-2" }] });
      }
      if (target === "https://gmail.googleapis.com/gmail/v1/users/me/messages/alert-good-1?format=full") {
        return Response.json({
          id: "alert-good-1",
          threadId: "thr-alert-1",
          payload: {
            mimeType: "text/plain",
            headers: [
              { name: "From", value: "Remotive <jobs@remotive.com>" },
              { name: "Subject", value: "New Remote Cloudflare Workers Lead" }
            ],
            body: { data: toB64Url("Apply here: https://remotive.com/jobs/cf-101 Salary BDT 90,000/month") }
          }
        });
      }
      if (target === "https://gmail.googleapis.com/gmail/v1/users/me/messages/alert-low-2?format=full") {
        return Response.json({
          id: "alert-low-2",
          threadId: "thr-alert-2",
          payload: {
            mimeType: "text/plain",
            headers: [
              { name: "From", value: "Alerts <alerts@bdjobs.com>" },
              { name: "Subject", value: "Junior Technician" }
            ],
            body: { data: toB64Url("Salary: BDT 25,000/month https://bdjobs.com/job/25k") }
          }
        });
      }
      if (target === "https://llm.example.com/v1/chat/completions") {
        return Response.json({ choices: [{ message: { content: "Thank you for the update. Our minimum for this scope starts at 50,000 BDT." } }] });
      }
      if (target === "https://api.telegram.org/bottest-watch-tg/sendMessage") {
        telegramSent.push(JSON.parse(String(init?.body)) as { text: string; reply_markup?: { inline_keyboard: unknown[][] } });
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    const watchEnv = {
      AGENT_STATE: mockState,
      GMAIL_ENABLED: "true",
      GOOGLE_CLIENT_ID: "cid-w",
      GOOGLE_CLIENT_SECRET: "csec-w",
      GMAIL_REFRESH_TOKEN: "rtok-watch-unique",
      EMAIL_FROM: "me@example.com",
      TELEGRAM_BOT_TOKEN: "test-watch-tg",
      TELEGRAM_CHAT_ID: "777001",
      REASONING_PREFER_EXTERNAL: "true",
      FREE_FALLBACK_A_ENABLED: "true",
      FREE_FALLBACK_A_BASE_URL: "https://llm.example.com/v1",
      FREE_FALLBACK_A_MODEL: "gemini-2.5-flash",
      FREE_FALLBACK_A_API_KEY: "test-ai-key"
    } as Env;

    try {
      const firstRun = await processGmailInboxWatch(watchEnv);
      expect(firstRun).toEqual({ trackedReplies: 1, alertsIngested: 1, counterDrafts: 1 });
      expect(apps[0].stage).toBe("negotiation");
      expect(apps[0].notes).toContain("BDT 40,000");

      // Threaded counter-draft created with parent threadId + In-Reply-To
      expect(comms).toHaveLength(2);
      expect(comms[1].status).toBe("draft");
      expect(comms[1].externalThreadId).toBe("thr-client-1");
      expect(comms[1].inReplyToMessageId).toBe("<reply-001@clientfirm.com>");

      // Telegram approval card includes below-floor warning & 1-tap comm buttons
      expect(telegramSent).toHaveLength(1);
      expect(telegramSent[0].text).toContain("Below Floor (40000 BDT < 50000 BDT min)");
      expect(JSON.stringify(telegramSent[0].reply_markup?.inline_keyboard)).toContain(`comm:send:${comms[1].id}`);

      // Good Remotive alert saved; 25,000 BDT alert (< -15% floor) discarded pre-storage
      expect(opps.some((o) => o.id === "gmail:alert-good-1")).toBe(true);
      expect(opps.some((o) => o.id === "gmail:alert-low-2")).toBe(false);

      // Re-running watcher skips all previously seen message IDs
      const secondRun = await processGmailInboxWatch(watchEnv);
      expect(secondRun).toEqual({ trackedReplies: 0, alertsIngested: 0, counterDrafts: 0 });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Priority Bundle 4: Companion heartbeat API & 24h dead-man's switch", () => {
  it("records companion heartbeats, fires immediate Telegram alerts on expired portal cookies, and enforces 24h silence alerts with anti-spam cooldown", async () => {
    const runners: Record<string, CompanionHeartbeat> = {};
    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/rate-limit")) return Response.json({ allowed: true });
          if (reqUrl.endsWith("/companion/heartbeat") && (!init?.method || init.method === "GET")) {
            return Response.json({ runners: Object.values(runners) });
          }
          if (reqUrl.endsWith("/companion/heartbeat") && init?.method === "POST") {
            const raw = JSON.parse(String(init.body)) as Partial<CompanionHeartbeat>;
            const id = String(raw.runnerId);
            const authHealthy = typeof raw.authHealthy === "boolean" ? raw.authHealthy : raw.status !== "auth_expired";
            const status = (raw.status || "ok") as CompanionHeartbeat["status"];
            const rec: CompanionHeartbeat = {
              runnerId: id,
              status,
              portals: raw.portals || [],
              discoveredCount: raw.discoveredCount || 0,
              savedCount: raw.savedCount || 0,
              discardedCount: raw.discardedCount || 0,
              authHealthy,
              note: raw.note,
              reportedAt: new Date().toISOString(),
              lastAlertedAt: status === "ok" && authHealthy ? undefined : runners[id]?.lastAlertedAt
            };
            runners[id] = rec;
            return Response.json(rec, { status: 201 });
          }
          if (reqUrl.endsWith("/companion/alerted") && init?.method === "POST") {
            const { runnerId, alertedAt } = JSON.parse(String(init.body)) as { runnerId: string; alertedAt: string };
            if (runners[runnerId]) runners[runnerId].lastAlertedAt = alertedAt;
            return Response.json(runners[runnerId]);
          }
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const tgAlerts: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      if (target === "https://api.telegram.org/bottest-comp-tg/sendMessage") {
        const body = JSON.parse(String(init?.body)) as { text: string };
        tgAlerts.push(body.text);
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    const compEnv = {
      AGENT_STATE: mockState,
      REQUIRE_AUTH: "true",
      ADMIN_TOKEN: "test-admin-secret",
      TELEGRAM_BOT_TOKEN: "test-comp-tg",
      TELEGRAM_CHAT_ID: "888001",
      COMPANION_MAX_SILENCE_HOURS: "24"
    } as Env;

    try {
      // 1. Healthy heartbeat records without firing alert
      const okReq = new Request("https://worker.example/api/companion/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer test-admin-secret" },
        body: JSON.stringify({ runnerId: "antigravity-remote", status: "ok", portals: ["linkedin", "bdjobs"], discoveredCount: 6, savedCount: 4, discardedCount: 2 })
      });
      const okRes = await worker.fetch(okReq, compEnv);
      expect(okRes.status).toBe(201);
      expect(tgAlerts).toHaveLength(0);

      // 2. Dead-man's switch does NOT fire within 24h window
      const nowMs = Date.now();
      expect(await checkCompanionHealth(compEnv, nowMs + 23 * 3600 * 1000)).toEqual({ checked: 1, alerted: [] });
      expect(tgAlerts).toHaveLength(0);

      // 3. Dead-man's switch fires at > 24h silence, and suppresses repeat spam within 12h cooldown
      const staleAlert = await checkCompanionHealth(compEnv, nowMs + 26 * 3600 * 1000);
      expect(staleAlert).toEqual({ checked: 1, alerted: ["antigravity-remote"] });
      expect(tgAlerts[0]).toContain("No heartbeat for 26h (limit: 24h)");
      expect(await checkCompanionHealth(compEnv, nowMs + 30 * 3600 * 1000)).toEqual({ checked: 1, alerted: [] });

      // 4. Expired portal cookie heartbeat fires immediate alert through Worker endpoint
      const expiredReq = new Request("https://worker.example/api/companion/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer test-admin-secret" },
        body: JSON.stringify({ runnerId: "antigravity-remote", status: "auth_expired", authHealthy: false, portals: ["linkedin"], note: "Session cookie invalidated" })
      });
      const expiredRes = await worker.fetch(expiredReq, compEnv);
      expect(expiredRes.status).toBe(201);
      expect(tgAlerts.some((t) => t.includes("portal cookies/auth expired"))).toBe(true);

      // 5. GET /api/companion/heartbeat reports runner telemetry & configured silence limit
      const listRes = await worker.fetch(new Request("https://worker.example/api/companion/heartbeat", {
        headers: { Authorization: "Bearer test-admin-secret" }
      }), compEnv);
      const listJson = await listRes.json() as { runners: CompanionHeartbeat[]; maxSilenceHours: number };
      expect(listJson.maxSilenceHours).toBe(24);
      expect(listJson.runners[0].runnerId).toBe("antigravity-remote");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Priority Bundle 6: PDF export, inline persona editor & encrypted backup rehearsal", () => {
  it("generates valid multi-page PDF documents readable by unpdf and enforces bounds", async () => {
    const part1 = Array.from({ length: 35 }, (_, i) => `Line ${i + 1}: Enterprise CCTV & Cloudflare Workers deliverable.`).join("\n");
    const part2 = Array.from({ length: 30 }, (_, i) => `Line ${i + 36}: Milestone acceptance and BDT 75,000 scope item.`).join("\n");
    const pdfBytes = createPdf("Proposal — Client (Phase 1) & Scope", [
      { heading: "Executive Summary", text: "Includes \\escaped\\ (parens), Unicode — dashes, • bullets, and ৳75,000 pricing." },
      { heading: "Detailed Deliverables (Part 1)", text: part1 },
      { heading: "Detailed Deliverables (Part 2)", text: part2 }
    ]);

    const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
    expect(header).toBe("%PDF-1.4");
    const parsed = await getDocumentProxy(pdfBytes);
    expect(parsed.numPages).toBeGreaterThanOrEqual(2);
    const extracted = await extractText(parsed, { mergePages: true });
    expect(extracted.text).toContain("Proposal - Client (Phase 1) & Scope");
    expect(extracted.text).toContain("Executive Summary");
    expect(extracted.text).toContain("BDT 75,000 pricing");
    expect(extracted.text).toContain("Line 65:");

    expect(() => createPdf("   ", [{ text: "ok" }])).toThrow(/title/i);
    expect(() => createPdf("Valid", [{ text: "x".repeat(4001) }])).toThrow(/limits/i);
  });

  it("exposes inline persona editor and PDF export controls only when authenticated and handles export-pdf + backup rehearsal", async () => {
    const loggedOut = dashboardHtml(false);
    expect(loggedOut).not.toContain("savePersonaBtn");
    expect(loggedOut).not.toContain("exportAppPdfBtn");
    expect(loggedOut).not.toContain("exportBackupBtn");
    expect(loggedOut).not.toContain("syncInboxBtn");

    const loggedIn = dashboardHtml(true);
    expect(loggedIn).toContain("personaSummaryText");
    expect(loggedIn).toContain("personaStyle");
    expect(loggedIn).toContain("personaTraits");
    expect(loggedIn).toContain("personaBoundaries");
    expect(loggedIn).toContain("savePersonaBtn");
    expect(loggedIn).toContain("exportAppPdfBtn");
    expect(loggedIn).toContain("exportPropPdfBtn");
    expect(loggedIn).toContain("exportPortPdfBtn");
    expect(loggedIn).toContain("backupPassphrase");
    expect(loggedIn).toContain("exportBackupBtn");
    expect(loggedIn).toContain("backupFile");
    expect(loggedIn).toContain("restoreBackupBtn");
    expect(loggedIn).toContain("checkHealthBtn");
    expect(loggedIn).toContain("syncInboxBtn");
    expect(loggedIn).not.toContain("innerHTML");

    let store: Record<string, unknown> = {
      profile: {
        name: "Sakib", location: "Dhaka", languages: ["English"], primaryTracks: ["CCTV"],
        skills: ["IP CCTV"], minimumMonthlySalaryBDT: 50000, maximumMonthlySalaryBDT: 150000,
        minimumProjectValueBDT: 50000, preferredChannels: ["telegram"], targetMarkets: ["Global"], portfolioProjects: []
      },
      memory: [{ id: "mem-1", category: "technical_skills", content: "IP CCTV & ELV", approved: true, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" }],
      personaSummary: { summary: "Direct technical lead.", communicationStyle: "Concise", strengthsAndTraits: ["ELV"], prioritiesAndBoundaries: ["50k floor"], turnCountAtLastUpdate: 0, version: 1, updatedAt: "2026-01-01T00:00:00Z" },
      opportunities: [],
      applications: [],
      communications: [],
      services: [],
      policy: { minimumMonthlySalaryBDT: 50000, minimumProjectValueBDT: 50000, minimumProjectDurationDays: 14, allowedTopics: ["salary"], requireApprovalFor: ["contract"] },
      retentionPolicy: { runRetentionDays: 30, auditRetentionDays: 90, communicationRetentionDays: 365 }
    };

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/rate-limit")) return Response.json({ allowed: true });
          if (reqUrl.endsWith("/persona") && init?.method === "PUT") {
            const raw = JSON.parse(String(init.body)) as Record<string, unknown>;
            const current = store.personaSummary as Record<string, unknown>;
            store.personaSummary = {
              summary: String(raw.summary || ""),
              communicationStyle: String(raw.communicationStyle || ""),
              strengthsAndTraits: Array.isArray(raw.strengthsAndTraits) ? raw.strengthsAndTraits : [],
              prioritiesAndBoundaries: Array.isArray(raw.prioritiesAndBoundaries) ? raw.prioritiesAndBoundaries : [],
              turnCountAtLastUpdate: 0,
              version: Number(current.version || 0) + 1,
              updatedAt: new Date().toISOString()
            };
            return Response.json(store.personaSummary);
          }
          if (reqUrl.endsWith("/persona")) return Response.json(store.personaSummary);
          if (reqUrl.endsWith("/data/export")) return Response.json(store);
          if (reqUrl.endsWith("/data/reset") && init?.method === "POST") {
            store = {
              profile: { name: "Reset" }, memory: [], personaSummary: { summary: "", version: 0 },
              opportunities: [], applications: [], communications: [], services: [], policy: {}, retentionPolicy: {}
            };
            return Response.json({ ok: true });
          }
          if (reqUrl.endsWith("/backup/restore") && init?.method === "POST") {
            const body = JSON.parse(String(init.body)) as { confirm: string; data: Record<string, unknown> };
            if (body.confirm !== "RESTORE") return Response.json({ error: "Missing confirm" }, { status: 400 });
            Object.assign(store, body.data);
            return Response.json({ restored: Object.keys(body.data) });
          }
          if (reqUrl.endsWith("/documents")) return Response.json([]);
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const env = { AGENT_STATE: mockState, REQUIRE_AUTH: "true", ADMIN_TOKEN: "bundle6-admin-token" } as Env;
    const authHeaders = { "Content-Type": "application/json", Authorization: "Bearer bundle6-admin-token" };

    // 1. Unauthenticated /api/documents/export-pdf is rejected
    const unauthPdf = await worker.fetch(new Request("https://worker.example/api/documents/export-pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Test", sections: [{ text: "Body" }] })
    }), env);
    expect(unauthPdf.status).toBe(401);

    // 2. Authenticated /api/documents/export-pdf returns valid PDF bytes
    const okPdf = await worker.fetch(new Request("https://worker.example/api/documents/export-pdf", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ title: "Case Study", sections: [{ heading: "Overview", text: "Built serverless automation." }] })
    }), env);
    expect(okPdf.status).toBe(200);
    expect(okPdf.headers.get("Content-Type")).toBe("application/pdf");
    const pdfBuf = new Uint8Array(await okPdf.arrayBuffer());
    expect(new TextDecoder().decode(pdfBuf.slice(0, 8))).toBe("%PDF-1.4");

    // 3. Inline persona save increments version via PUT /api/persona
    const savePersonaRes = await worker.fetch(new Request("https://worker.example/api/persona", {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        summary: "Edited inline summary",
        communicationStyle: "Structured and concise",
        strengthsAndTraits: ["CCTV Design", "Workers TS"],
        prioritiesAndBoundaries: ["Min 50k BDT"]
      })
    }), env);
    expect(savePersonaRes.status).toBe(200);
    const savedPersona = await savePersonaRes.json() as { version: number; summary: string };
    expect(savedPersona.version).toBe(2);
    expect(savedPersona.summary).toBe("Edited inline summary");

    // 4. Encrypted backup export -> data reset -> wrong passphrase fails -> valid passphrase restores
    const exportRes = await worker.fetch(new Request("https://worker.example/api/backup/export", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ passphrase: "rehearsal-passphrase-2026" })
    }), env);
    expect(exportRes.status).toBe(200);
    const envelope = await exportRes.json();

    const wipeRes = await worker.fetch(new Request("https://worker.example/api/data", {
      method: "DELETE",
      headers: authHeaders
    }), env);
    expect(wipeRes.status).toBe(200);
    expect((store.memory as unknown[]).length).toBe(0);

    const badRestore = await worker.fetch(new Request("https://worker.example/api/backup/restore", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ envelope, passphrase: "wrong-passphrase-here" })
    }), env);
    expect(badRestore.status).toBe(400);

    const goodRestore = await worker.fetch(new Request("https://worker.example/api/backup/restore", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ envelope, passphrase: "rehearsal-passphrase-2026" })
    }), env);
    expect(goodRestore.status).toBe(200);
    expect((store.memory as Array<{ id: string }>)[0].id).toBe("mem-1");
    expect((store.personaSummary as { summary: string }).summary).toBe("Edited inline summary");
  });
});

describe("Full Audit & Security Boundary Verification", () => {
  it("returns 400 on malformed JSON in PUT /api/persona and malformed URL segments without 500 crashes", async () => {
    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string) => {
          if (reqUrl.endsWith("/rate-limit")) return Response.json({ allowed: true });
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const env = { AGENT_STATE: mockState, REQUIRE_AUTH: "true", ADMIN_TOKEN: "audit-admin-secret" } as Env;
    const headers = { Authorization: "Bearer audit-admin-secret" };

    const badPersonaRes = await worker.fetch(new Request("https://worker.example/api/persona", {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: "{not-valid-json"
    }), env);
    expect(badPersonaRes.status).toBe(400);
    expect(await badPersonaRes.json()).toEqual({ error: "Invalid persona JSON body" });

    const badUrlRes = await worker.fetch(new Request("https://worker.example/api/documents/%ZZ/download", {
      headers
    }), env);
    expect(badUrlRes.status).toBe(400);
    expect(await badUrlRes.json()).toEqual({ error: "Invalid URL encoding" });
  });

  it("checks channel readiness before claiming a draft in approveAndSend so disabled email preserves draft status", async () => {
    let claimCalled = false;
    let patchCalled = false;
    const draftRecord: CommunicationRecord = {
      id: "comm-draft-1",
      channel: "email",
      recipient: "hr@company.example",
      subject: "Follow-up",
      body: "Checking status on the engineering role.",
      status: "draft",
      createdAt: "2026-12-23T00:00:00.000Z"
    };

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/rate-limit")) return Response.json({ allowed: true });
          if (reqUrl.endsWith("/communications/claim")) {
            claimCalled = true;
            return Response.json({ ok: true });
          }
          if (reqUrl.endsWith("/communications") && init?.method === "PATCH") {
            patchCalled = true;
            return Response.json(draftRecord);
          }
          if (reqUrl.endsWith("/communications")) return Response.json([draftRecord]);
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const env = {
      AGENT_STATE: mockState,
      REQUIRE_AUTH: "true",
      ADMIN_TOKEN: "audit-admin-secret",
      EMAIL_ENABLED: "false",
      GMAIL_ENABLED: "false"
    } as Env;

    const sendRes = await worker.fetch(new Request("https://worker.example/api/communications/comm-draft-1/send", {
      method: "POST",
      headers: { Authorization: "Bearer audit-admin-secret" }
    }), env);

    expect(sendRes.status).toBe(400);
    const body = await sendRes.json() as { error: string };
    expect(body.error).toContain("Email sending is disabled");
    expect(claimCalled).toBe(false);
    expect(patchCalled).toBe(false);
  });

  it("restricts owner notify() strictly to Telegram even when WhatsApp credentials are present", async () => {
    const calledUrls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(target);
      return Response.json({ ok: true });
    }) as typeof fetch;

    try {
      const env = {
        TELEGRAM_BOT_TOKEN: "tg-token-123",
        TELEGRAM_CHAT_ID: "999888",
        WHATSAPP_ACCESS_TOKEN: "wa-legacy-token",
        WHATSAPP_PHONE_NUMBER_ID: "wa-phone-id",
        WHATSAPP_RECIPIENT_PHONE: "8801700000000"
      } as Env;

      const delivered = await notify(env, "Owner alert test");
      expect(delivered).toBe(true);
      expect(calledUrls).toHaveLength(1);
      expect(calledUrls[0]).toContain("api.telegram.org/bottg-token-123/sendMessage");
      expect(calledUrls.some((u) => u.includes("graph.facebook.com"))).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Telegram Multimedia & Multimodal AI Hardening", () => {
  it("validates expanded document/media magic bytes and extracts structured text formats", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const oggBytes = new TextEncoder().encode("OggS\x00\x02\x00\x00\x00\x00\x00\x00");
    const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const wavBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]);

    expect(() => validateDocumentBytes("image/png", pngBytes)).not.toThrow();
    expect(() => validateDocumentBytes("audio/ogg", oggBytes)).not.toThrow();
    expect(() => validateDocumentBytes("video/mp4", mp4Bytes)).not.toThrow();
    expect(() => validateDocumentBytes("video/webm", webmBytes)).not.toThrow();
    expect(() => validateDocumentBytes("audio/wav", wavBytes)).not.toThrow();
    expect(() => validateDocumentBytes("image/png", oggBytes)).toThrow(/does not match PNG/);
    expect(() => validateDocumentBytes("video/mp4", pngBytes)).toThrow(/does not match MP4/);
    expect(() => validateDocumentBytes("application/x-msdownload", pngBytes)).toThrow(/unsupported file type/);

    const csv = await extractDocumentTextFromBytes("text/csv", new TextEncoder().encode("role,salary\nELV Lead,80000"));
    expect(csv.text).toContain("ELV Lead,80000");
    const jsonText = await extractDocumentTextFromBytes("application/json", new TextEncoder().encode('{"client":"Acme"}'));
    expect(jsonText.text).toContain('"client":"Acme"');
  });

  it("routes images and audio/video/scanned PDFs to Gemini native inline_data when FREE_FALLBACK_A uses Gemini", async () => {
    const calledUrls: string[] = [];
    let capturedMime = "";
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(target);
      if (target.includes("generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent")) {
        const body = JSON.parse(String(init?.body)) as {
          contents: Array<{ parts: Array<{ inline_data?: { mime_type: string } }> }>;
        };
        capturedMime = body.contents[0].parts.find((p) => p.inline_data)?.inline_data?.mime_type || "";
        return Response.json({
          candidates: [{ content: { parts: [{ text: "Voice note: Client offers 90,000 BDT for CCTV layout." }] } }]
        });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string) => {
          if (reqUrl.includes("provider-health")) return Response.json({});
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const env = {
      AGENT_STATE: mockState,
      FREE_FALLBACK_A_ENABLED: "true",
      FREE_FALLBACK_A_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai",
      FREE_FALLBACK_A_MODEL: "gemini-2.5-flash",
      FREE_FALLBACK_A_API_KEY: "gem-test-key"
    } as Env;

    try {
      const oggBytes = new TextEncoder().encode("OggS\x00\x02\x00\x00\x00\x00\x00\x00fake-audio");
      const res = await analyzeMultimodalMedia(env, { bytes: oggBytes, mimeType: "audio/ogg" });
      expect(res.provider).toBe("fallback-a-multimodal");
      expect(capturedMime).toBe("audio/ogg");
      expect(res.text).toContain("90,000 BDT");

      const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      const imgRes = await analyzeImage(env, { bytes: pngBytes, mimeType: "image/png" });
      expect(imgRes.provider).toBe("fallback-a-multimodal");
      expect(capturedMime).toBe("image/png");
      expect(calledUrls).toHaveLength(2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("handles Telegram photo and document uploads end-to-end without crashing when Drive is unconfigured", async () => {
    const sentMessages: string[] = [];
    const originalFetch = globalThis.fetch;
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.includes("/getFile?file_id=tg_file_12345")) {
        return Response.json({ ok: true, result: { file_path: "documents/job.png", file_size: pngBytes.byteLength } });
      }
      if (target.includes("/file/bottg-tok/documents/job.png")) {
        return new Response(pngBytes, { status: 200, headers: { "Content-Type": "image/png" } });
      }
      if (target.includes("generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent")) {
        return Response.json({
          candidates: [{ content: { parts: [{ text: "Remote ELV Designer — BDT 110,000/month" }] } }]
        });
      }
      if (target.includes("generativelanguage.googleapis.com/v1beta/openai/chat/completions")) {
        return Response.json({
          choices: [{ message: { content: "Strong fit: BDT 110,000/mo exceeds your 50,000 BDT floor." } }]
        });
      }
      if (target.includes("/sendMessage")) {
        const payload = JSON.parse(String(init?.body)) as { text: string };
        sentMessages.push(payload.text);
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string) => {
          if (reqUrl.endsWith("/telegram/update/claim")) return Response.json({ claimed: true });
          if (reqUrl.endsWith("/profile")) {
            return Response.json({
              name: "Sakib", location: "Dhaka", languages: ["English"], primaryTracks: ["CCTV"],
              skills: ["ELV"], minimumMonthlySalaryBDT: 50000, maximumMonthlySalaryBDT: 150000,
              minimumProjectValueBDT: 50000, preferredChannels: ["telegram"], targetMarkets: ["Global"], portfolioProjects: []
            });
          }
          if (reqUrl.endsWith("/memory") || reqUrl.endsWith("/opportunities") || reqUrl.endsWith("/applications") || reqUrl.endsWith("/memory/short-term")) {
            return Response.json([]);
          }
          if (reqUrl.endsWith("/persona")) {
            return Response.json({ summary: "", communicationStyle: "", strengthsAndTraits: [], prioritiesAndBoundaries: [], turnCountAtLastUpdate: 0, version: 0, updatedAt: "" });
          }
          if (reqUrl.includes("provider-health")) return Response.json({});
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const env = {
      AGENT_STATE: mockState,
      TELEGRAM_BOT_TOKEN: "tg-tok",
      TELEGRAM_CHAT_ID: "777111",
      TELEGRAM_WEBHOOK_SECRET: "tg-secret-ok",
      FREE_FALLBACK_A_ENABLED: "true",
      FREE_FALLBACK_A_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai",
      FREE_FALLBACK_A_MODEL: "gemini-2.5-flash",
      FREE_FALLBACK_A_API_KEY: "gem-test-key"
    } as Env;

    try {
      const req = new Request("https://worker.example/api/telegram/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": "tg-secret-ok"
        },
        body: JSON.stringify({
          update_id: 900123,
          message: {
            chat: { id: 777111 },
            caption: "Check if this job fits me",
            document: { file_id: "tg_file_12345", file_name: "job.png", mime_type: "image/png", file_size: pngBytes.byteLength }
          }
        })
      });
      const res = await handleTelegramWebhook(req, env);
      expect(res.status).toBe(200);
      expect(sentMessages).toHaveLength(1);
      expect(sentMessages[0]).toContain("Google Drive is not configured yet");
      expect(sentMessages[0]).toContain("Image analyzed via fallback-a-multimodal");
      expect(sentMessages[0]).toContain("110,000");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Provider Health, Budget & Gemini 2.5 Hardening", () => {
  it("skips Workers AI on budget threshold without tripping circuit breaker and disables Gemini 2.5 Flash thinking starvation", async () => {
    const healthEvents: Array<{ provider: string; success: boolean; error?: string }> = [];
    let capturedBody: Record<string, unknown> = {};
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.includes("generativelanguage.googleapis.com/v1beta/openai/chat/completions")) {
        capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json({ choices: [{ message: { content: "Healthy Gemini reply" } }] });
      }
      throw new Error(`Unexpected fetch: ${target}`);
    }) as typeof fetch;

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/provider-health") && init?.method === "POST") {
            healthEvents.push(JSON.parse(String(init.body)) as { provider: string; success: boolean; error?: string });
            return Response.json({ ok: true });
          }
          if (reqUrl.endsWith("/provider-health")) return Response.json({});
          if (reqUrl.endsWith("/usage/reserve")) {
            const body = JSON.parse(String(init?.body)) as { key: string };
            if (body.key === "cloudflareEstimatedNeurons") return Response.json({ allowed: false }, { status: 429 });
            return Response.json({ allowed: true });
          }
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const env = {
      AGENT_STATE: mockState,
      AI: { run: async () => ({ response: "should not run" }) } as unknown as Ai,
      AI_MAX_OUTPUT_TOKENS: "800",
      FREE_FALLBACK_A_ENABLED: "true",
      FREE_FALLBACK_A_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai",
      FREE_FALLBACK_A_MODEL: "gemini-2.5-flash",
      FREE_FALLBACK_A_API_KEY: "gem-secret"
    } as Env;

    try {
      const res = await runAI(env, {
        requestId: "req-budget-1",
        mode: "career",
        taskType: "chat",
        instruction: "Say hello",
        context: "Test context"
      });
      expect(res.provider).toBe("fallback-a");
      expect(res.text).toBe("Healthy Gemini reply");
      expect(capturedBody.reasoning_effort).toBe("none");
      expect(Number(capturedBody.max_tokens)).toBeGreaterThanOrEqual(2048);
      expect(healthEvents.some((e) => e.provider === "cloudflare-workers-ai" && !e.success)).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("records sanitized HTTP error codes in providerHealth when Gemini fails", async () => {
    const healthEvents: Array<{ provider: string; success: boolean; error?: string }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("secret upstream body", { status: 429 })) as typeof fetch;

    const mockState = {
      idFromName: () => ({} as DurableObjectId),
      get: () => ({
        fetch: async (reqUrl: string, init?: RequestInit) => {
          if (reqUrl.endsWith("/provider-health") && init?.method === "POST") {
            healthEvents.push(JSON.parse(String(init.body)) as { provider: string; success: boolean; error?: string });
            return Response.json({ ok: true });
          }
          if (reqUrl.endsWith("/provider-health")) return Response.json({});
          if (reqUrl.endsWith("/usage/reserve")) return Response.json({ allowed: true });
          return Response.json({ ok: true });
        }
      })
    } as unknown as DurableObjectNamespace;

    const env = {
      AGENT_STATE: mockState,
      FREE_FALLBACK_A_ENABLED: "true",
      FREE_FALLBACK_A_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai",
      FREE_FALLBACK_A_MODEL: "gemini-2.5-flash",
      FREE_FALLBACK_A_API_KEY: "gem-secret"
    } as Env;

    try {
      const res = await runAI(env, {
        requestId: "req-err-429",
        mode: "career",
        taskType: "chat",
        instruction: "Say hello",
        context: "Test context"
      });
      expect(res.provider).toBe("deterministic-fallback");
      expect(healthEvents).toEqual([
        { provider: "fallback-a", success: false, error: "http_429" }
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});


