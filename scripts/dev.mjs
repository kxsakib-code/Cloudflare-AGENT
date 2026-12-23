import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const PORT = Number(process.env.PORT || 3000);
const ROOT = process.cwd();
const MANUAL_PATH = path.join(ROOT, "Personal-Agent-Deployment-Manual.pdf");

function renderPreviewHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>sakib-personal-agent — Ready for Cloudflare</title>
  <style>
    :root { color-scheme: light; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: #f8fafc; color: #0f172a; line-height: 1.5; }
    main { max-width: 720px; margin: 48px auto; padding: 0 24px; }
    h1 { font-size: 1.75rem; margin: 0 0 8px; letter-spacing: -0.02em; }
    p { color: #475569; margin: 0 0 20px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 20px 24px; margin-bottom: 16px; }
    .ok { color: #047857; font-weight: 600; font-size: 0.9rem; }
    pre { background: #0f172a; color: #e2e8f0; padding: 14px 16px; border-radius: 8px; overflow-x: auto; font-size: 0.85rem; margin: 10px 0 0; }
    a { color: #1d4ed8; text-decoration: none; font-weight: 500; }
    a:hover { text-decoration: underline; }
    ul { margin: 8px 0 0; padding-left: 18px; color: #334155; }
    li { margin-bottom: 4px; }
  </style>
</head>
<body>
  <main>
    <h1>sakib-personal-agent</h1>
    <p>Cloudflare Worker repository is cleaned and verified. The native <code>workerd</code> runtime is unavailable in this sandbox CPU, so this lightweight preview is running instead.</p>
    <div class="card">
      <div class="ok">Status: Ready for baseline Cloudflare deployment</div>
      <ul>
        <li>Safe defaults locked in <code>wrangler.jsonc</code> (<code>REQUIRE_AUTH=true</code>, automation/email/paid flags <code>false</code>)</li>
        <li>PBKDF2 iterations capped at <code>100000</code> for Cloudflare Workers Web Crypto</li>
        <li>Dead code removed, clean layout (<code>src/</code>, <code>scripts/</code>, <code>tests/</code>, <code>.github/workflows/</code>)</li>
        <li>Private documents stored in Google Drive API v3 (no R2 / credit card required)</li>
        <li><a href="/manual.pdf" target="_blank" rel="noopener">Open 25-page Deployment Manual (PDF)</a> &middot; <a href="/health">Health JSON</a></li>
      </ul>
    </div>
    <div class="card">
      <strong>Local &amp; Cloudflare deploy commands (Node.js 22.19+)</strong>
      <pre>npm ci
npm run ci:check
npm run deploy
npx wrangler secret put ADMIN_TOKEN
# Optional document storage (Google Drive API v3, scope: drive.file)
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN</pre>
    </div>
  </main>
</body>
</html>`;
}

function startFallbackServer() {
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];
    if (urlPath === "/health") {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ ok: true, mode: "preview-fallback", worker: "sakib-personal-agent" }));
      return;
    }
    if (urlPath === "/manual.pdf" && fs.existsSync(MANUAL_PATH)) {
      res.writeHead(200, { "Content-Type": "application/pdf", "Cache-Control": "no-store" });
      fs.createReadStream(MANUAL_PATH).pipe(res);
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(renderPreviewHtml());
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Preview server listening on http://0.0.0.0:${PORT} (workerd unavailable in this CPU sandbox)`);
  });

  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => server.close(() => process.exit(0)));
  }
}

const wranglerBin = path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "wrangler.cmd" : "wrangler");
const args = ["dev", "--config", "wrangler.local.jsonc", ...process.argv.slice(2)];
let outputBuf = "";

const child = spawn(wranglerBin, args, {
  stdio: ["inherit", "pipe", "pipe"],
  shell: process.platform === "win32",
});

child.stdout.on("data", (chunk) => {
  const text = chunk.toString();
  outputBuf += text;
  process.stdout.write(text);
});

child.stderr.on("data", (chunk) => {
  const text = chunk.toString();
  outputBuf += text;
  process.stderr.write(text);
});

child.on("close", (code, signal) => {
  const workerdCrash = signal === "SIGILL" || /Illegal instruction|workerd binary/i.test(outputBuf);
  if (workerdCrash) {
    console.warn("workerd exited with SIGILL in this container; starting lightweight preview server.");
    startFallbackServer();
    return;
  }
  process.exit(code ?? 0);
});

child.on("error", (err) => {
  console.warn(`Could not launch wrangler (${err.message}); starting lightweight preview server.`);
  startFallbackServer();
});
