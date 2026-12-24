#!/usr/bin/env node
import { readFile } from "node:fs/promises";

function usage() {
  console.log(`Usage:
  WORKER_URL="https://cloudflare-agent.agentkx.workers.dev" ADMIN_TOKEN="..." node scripts/feed-opportunity.mjs <file.json> [--runner laptop-agent] [--portals "linkedin,bdjobs"]
  WORKER_URL="..." ADMIN_TOKEN="..." node scripts/feed-opportunity.mjs --title "Role" --url "https://..." [--org "Company"] [--kind employment|contract|client|outsourcing] [--location "Remote"] [--value 60000] [--days 14] [--source laptop-agent] [--description "..."]
  WORKER_URL="..." ADMIN_TOKEN="..." node scripts/feed-opportunity.mjs --sync-context
  WORKER_URL="..." ADMIN_TOKEN="..." node scripts/feed-opportunity.mjs --heartbeat-only --runner laptop-agent --status ok|warning|auth_expired|error [--auth-expired] [--portals "linkedin,bdjobs"] [--note "..."]

Options:
  --sync-context       Fetch live approved /api/profile + /api/persona JSON for companion runs
  --heartbeat-only     Report companion health/auth status without uploading opportunities
  --runner <id>        Companion runner identifier (default: env COMPANION_RUNNER_ID or "laptop-companion")
  --portals <csv>      Comma-separated portal names scanned (e.g. "linkedin,bdjobs,upwork")
  --status <status>    ok | warning | auth_expired | error (default: "ok")
  --auth-expired       Shortcut for status="auth_expired", authHealthy=false
  --note <text>        Optional status or error summary (max 500 chars)
  --json               Emit structured JSON output`);
}

export function parseCliArgs(args) {
  const out = { positional: [] };
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith("--")) {
      out.positional.push(token);
      continue;
    }
    const key = token.slice(2);
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) {
      out[key] = true;
    } else {
      out[key] = value;
      i += 1;
    }
  }
  return out;
}

async function apiJson(workerUrl, adminToken, path, init = {}) {
  const res = await fetch(`${workerUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${adminToken}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {})
    }
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export async function postHeartbeat(workerUrl, adminToken, payload) {
  return await apiJson(workerUrl, adminToken, "/api/companion/heartbeat", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes("--help") || args.includes("-h")) {
    usage();
    process.exit(args.length ? 0 : 1);
  }

  const flags = parseCliArgs(args);
  const workerUrl = (process.env.WORKER_URL || "").trim().replace(/\/+$/, "");
  const adminToken = (process.env.ADMIN_TOKEN || "").trim();
  if (!workerUrl || !adminToken) {
    console.error("Missing WORKER_URL or ADMIN_TOKEN environment variable.");
    usage();
    process.exit(1);
  }

  const runnerId = (typeof flags.runner === "string" && flags.runner.trim()) || process.env.COMPANION_RUNNER_ID || "laptop-companion";
  const portals = typeof flags.portals === "string"
    ? flags.portals.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const asJson = Boolean(flags.json);

  if (flags["sync-context"]) {
    const [profileRes, personaRes] = await Promise.all([
      apiJson(workerUrl, adminToken, "/api/profile"),
      apiJson(workerUrl, adminToken, "/api/persona")
    ]);
    if (!profileRes.ok || !personaRes.ok) {
      const err = { ok: false, error: "Failed to sync profile/persona context", profileStatus: profileRes.status, personaStatus: personaRes.status };
      console.error(JSON.stringify(err));
      process.exit(1);
    }
    console.log(JSON.stringify({ ok: true, runnerId, profile: profileRes.data, persona: personaRes.data }, null, 2));
    return;
  }

  if (flags["heartbeat-only"]) {
    const authExpired = Boolean(flags["auth-expired"]) || flags.status === "auth_expired";
    const status = authExpired ? "auth_expired" : (typeof flags.status === "string" ? flags.status : "ok");
    const hb = await postHeartbeat(workerUrl, adminToken, {
      runnerId,
      status,
      portals,
      authHealthy: !authExpired && status !== "error",
      note: typeof flags.note === "string" ? flags.note : undefined
    });
    if (!hb.ok) {
      console.error(JSON.stringify({ ok: false, status: hb.status, error: hb.data?.error || "Heartbeat failed" }));
      process.exit(1);
    }
    console.log(asJson ? JSON.stringify(hb.data) : `Heartbeat recorded: ${hb.data.runnerId} (${hb.data.status})`);
    return;
  }

  let items;
  if (flags.positional.length > 0) {
    const raw = JSON.parse(await readFile(flags.positional[0], "utf8"));
    items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [raw];
  } else {
    if (typeof flags.title !== "string" || !flags.title.trim()) {
      console.error("--title is required when not passing a JSON file.");
      usage();
      process.exit(1);
    }
    const location = typeof flags.location === "string" ? flags.location : "Remote";
    const value = flags.value ? Number(flags.value) : undefined;
    const days = flags.days ? Number(flags.days) : undefined;
    items = [{
      id: `companion:${Date.now()}`,
      title: flags.title.trim(),
      organization: typeof flags.org === "string" ? flags.org.trim() : undefined,
      url: typeof flags.url === "string" ? flags.url.trim() : undefined,
      source: typeof flags.source === "string" ? flags.source.trim() : runnerId,
      kind: typeof flags.kind === "string" ? flags.kind.trim() : "employment",
      location,
      remote: /remote/i.test(location),
      description: typeof flags.description === "string" ? flags.description.trim() : undefined,
      projectValueBDT: Number.isFinite(value) ? value : undefined,
      durationDays: Number.isInteger(days) && days > 0 ? days : undefined,
      status: "new",
      discoveredAt: new Date().toISOString()
    }];
  }

  if (!items.length || items.length > 20) {
    console.error("Batch size must be between 1 and 20 opportunities.");
    process.exit(1);
  }

  const upload = await apiJson(workerUrl, adminToken, "/api/opportunities/batch", {
    method: "POST",
    body: JSON.stringify({ items })
  });

  if (!upload.ok) {
    await postHeartbeat(workerUrl, adminToken, {
      runnerId,
      status: "error",
      portals,
      discoveredCount: items.length,
      authHealthy: true,
      note: `Batch upload HTTP ${upload.status}: ${upload.data?.error || "Unknown error"}`
    }).catch(() => undefined);
    console.error(JSON.stringify({ ok: false, status: upload.status, error: upload.data?.error || "Upload failed" }));
    process.exit(1);
  }

  const authExpired = Boolean(flags["auth-expired"]) || flags.status === "auth_expired";
  const hbStatus = authExpired ? "auth_expired" : (typeof flags.status === "string" ? flags.status : "ok");
  await postHeartbeat(workerUrl, adminToken, {
    runnerId,
    status: hbStatus,
    portals,
    discoveredCount: items.length,
    savedCount: upload.data.saved || 0,
    discardedCount: upload.data.discarded || 0,
    authHealthy: !authExpired && hbStatus !== "error",
    note: typeof flags.note === "string" ? flags.note : undefined
  }).catch(() => undefined);

  if (asJson) {
    console.log(JSON.stringify({ ok: true, runnerId, ...upload.data }));
  } else {
    console.log(`Done: ${upload.data.saved} saved, ${upload.data.skipped} duplicate(s) skipped${upload.data.discarded ? `, ${upload.data.discarded} filtered out` : ""} (heartbeat sent for ${runnerId}).`);
  }
}

const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/^.*[\\/]/, ""));
if (isDirectRun) {
  main().catch((error) => {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    process.exit(1);
  });
}
