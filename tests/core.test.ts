import { describe, expect, it } from "vitest";
import { decryptBackup, encryptBackup, validateBackupPayload, validateRetentionPolicy } from "../src/backup";
import { isPublicFeedHostname, parseFeed } from "../src/sources";
import { selectPendingAgentOpportunities } from "../src/agent";
import { constantTimeEqual, createSession, incrementRateWindow, isSameOrigin, verifySession } from "../src/security";
import { createDocx } from "../src/docx-export";
import { evaluateNegotiationPolicy } from "../src/communications";
import { nextDocumentVersion } from "../src/documents";
import { normalizeOpportunityUrl } from "../src/opportunities";
import { buildMultipartUploadBody, deleteDriveFile, getDriveFile, isGoogleDriveConfigured, isValidDriveFileId, uploadDriveFile } from "../src/google-drive";
import { dashboardHtml } from "../src/dashboard";
import type { Env, NegotiationPolicy, OpportunityRecord, PrivateDocument } from "../src/types";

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
  });
});
