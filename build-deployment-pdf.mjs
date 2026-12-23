import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { marked } from "marked";

const root = process.cwd();
const sourcePath = path.join(root, "DEPLOYMENT.md");
const outputPath = path.join(root, "Personal-Agent-Deployment-Manual.pdf");
const markdown = fs.readFileSync(sourcePath, "utf8");
const doc = new PDFDocument({ size: "LETTER", margins: { top: 56, bottom: 52, left: 54, right: 54 }, bufferPages: true, info: { Title: "Personal Agent - Complete Deployment Guide", Author: "Personal Agent Project", Subject: "Local validation, Cloudflare deployment, live testing, backup, restore, and operations" } });
const stream = fs.createWriteStream(outputPath);
doc.pipe(stream);
let diagram = "";

const plain = (value = "") => value
  .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
  .replace(/`([^`]+)`/g, "$1")
  .replace(/\*\*([^*]+)\*\*/g, "$1")
  .replace(/\*([^*]+)\*/g, "$1")
  .replace(/<[^>]*>/g, "")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/\r/g, "").trim();

function ensure(height = 30) {
  if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
}

function textBlock(text, options = {}) {
  const cleaned = plain(text);
  if (!cleaned) return;
  ensure(30);
  doc.font(options.font || "Helvetica").fontSize(options.size || 9.4).fillColor(options.color || "#263445")
    .text(cleaned, { width: options.width || 504, lineGap: options.lineGap ?? 2, ...options.textOptions });
  doc.moveDown(options.after ?? 0.45);
}

function card(x, y, width, height, label, fill = "#eaf2fb", color = "#17324d") {
  doc.roundedRect(x, y, width, height, 7).fillAndStroke(fill, "#aac0d4");
  doc.fillColor(color).font("Helvetica-Bold").fontSize(8.5)
    .text(label, x + 7, y + 8, { width: width - 14, height: height - 14, align: "center", valign: "center" });
}

function arrow(x1, y1, x2, y2) {
  doc.save().strokeColor("#657b90").fillColor("#657b90").lineWidth(1.2).moveTo(x1, y1).lineTo(x2, y2).stroke();
  const angle = Math.atan2(y2 - y1, x2 - x1), size = 5;
  doc.moveTo(x2, y2).lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6))
    .lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6)).closePath().fill();
  doc.restore();
}

function drawDiagram(kind) {
  ensure(220);
  const top = doc.y + 8;
  const x = doc.page.margins.left;
  const w = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  if (kind === "architecture") {
    card(x, top + 25, 112, 50, "Owner\nPhone / browser / Telegram", "#e8f5e9");
    card(x + 165, top + 15, 160, 70, "Cloudflare Worker\nDashboard, API, auth, guardrails", "#eaf2fb");
    card(x + w - 125, top, 120, 42, "SQLite Durable Object\nProfile + workflows", "#fff4d6");
    card(x + w - 125, top + 52, 120, 42, "Private R2\nDocument bytes", "#f3e8ff");
    card(x + 165, top + 105, 160, 42, "Workers AI → optional A/B → paid", "#f3e8ff");
    card(x, top + 105, 112, 42, "Cron + approved feeds", "#e8f5e9");
    arrow(x + 112, top + 50, x + 165, top + 50); arrow(x + 325, top + 35, x + w - 125, top + 20);
    arrow(x + 325, top + 63, x + w - 125, top + 72); arrow(x + 245, top + 85, x + 245, top + 105);
    arrow(x + 112, top + 125, x + 165, top + 125);
    doc.y = top + 165;
  } else if (kind === "roadmap") {
    const labels = ["1  Prepare\nNode.js, project files", "2  Install\nnpm ci; local secrets", "3  Verify\nverify twice; smoke test", "4  Cloudflare\nlogin; confirm account", "5  Deploy\nR2 bucket; deploy", "6  Protect\nset ADMIN_TOKEN", "7  Test live\nhealth; dashboard; files", "8  Optional\nTelegram / email / AI", "9  Schedule\nenable cron last"];
    const cw = 150, ch = 48, gapX = 18, gapY = 16;
    labels.forEach((label, i) => {
      const row = Math.floor(i / 3), col = i % 3, px = x + col * (cw + gapX), py = top + row * (ch + gapY);
      card(px, py, cw, ch, label, i < 3 ? "#eaf2fb" : i < 7 ? "#e8f5e9" : "#fff4d6");
      if (col < 2) arrow(px + cw, py + ch / 2, px + cw + gapX, py + ch / 2);
    });
    doc.y = top + 3 * (ch + gapY) + 12;
  } else if (kind === "config-map") {
    card(x, top, 150, 58, ".dev.vars\nLocal only; ignored by Git", "#eaf2fb");
    card(x, top + 72, 150, 58, "wrangler.jsonc\nNon-secret config + safe defaults", "#e8f5e9");
    card(x, top + 144, 150, 58, "Cloudflare secrets\nTokens and provider keys", "#f3e8ff");
    card(x + 220, top + 65, 185, 70, "Worker\nAuth, routes, validation, limits", "#fff4d6");
    card(x + w - 95, top + 16, 95, 45, "Durable\nObject", "#fff4d6");
    card(x + w - 95, top + 82, 95, 45, "Private\nR2", "#f3e8ff");
    card(x + w - 95, top + 148, 95, 45, "AI + channels", "#eaf2fb");
    arrow(x + 150, top + 30, x + 220, top + 82); arrow(x + 150, top + 100, x + 220, top + 100);
    arrow(x + 150, top + 172, x + 220, top + 120); arrow(x + 405, top + 82, x + w - 95, top + 40);
    arrow(x + 405, top + 100, x + w - 95, top + 104); arrow(x + 405, top + 120, x + w - 95, top + 170);
    doc.y = top + 218;
  } else if (kind === "backup-lifecycle") {
    const labels = ["Durable Object\nselected state", "Export endpoint\nPBKDF2 + AES-GCM", "Encrypted JSON\nstore separately", "Restore endpoint\nvalidate + confirm", "Durable Object\nrestored categories"];
    const cw = 92, ch = 62, gap = 12;
    labels.forEach((label, i) => {
      const px = x + i * (cw + gap); card(px, top + 32, cw, ch, label, i === 2 ? "#f3e8ff" : "#eaf2fb");
      if (i < labels.length - 1) arrow(px + cw, top + 63, px + cw + gap, top + 63);
    });
    textBlock("Not included: R2 document bytes/metadata, secrets, jobs, provider usage/health, run and audit history. Save document files separately; store the passphrase apart from the backup.", { size: 8.5, textOptions: { width: w } });
    doc.y = top + 120;
  }
  doc.moveDown(0.7);
}

function renderTable(token) {
  const rows = [token.header, ...token.rows].map((row) => row.map((cell) => plain(cell.text)));
  const colCount = Math.max(...rows.map((row) => row.length));
  const widths = Array.from({ length: colCount }, () => (doc.page.width - 108) / colCount);
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const cellHeight = Math.max(24, ...row.map((cell, col) => doc.heightOfString(cell, { width: widths[col] - 12, font: rowIndex === 0 ? "Helvetica-Bold" : "Helvetica", fontSize: 7.5 }) + 10));
    ensure(cellHeight + 2);
    let left = doc.page.margins.left;
    row.forEach((cell, col) => {
      doc.rect(left, doc.y, widths[col], cellHeight).fillAndStroke(rowIndex === 0 ? "#e8eff6" : (rowIndex % 2 ? "#ffffff" : "#f7f9fb"), "#d2dce5");
      doc.fillColor("#243746").font(rowIndex === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(7.5).text(cell, left + 6, doc.y + 5, { width: widths[col] - 12, height: cellHeight - 8 });
      left += widths[col];
    });
    doc.y += cellHeight;
  }
  doc.moveDown(0.8);
}

// Cover page with a concise visual deployment path.
doc.rect(0, 0, doc.page.width, doc.page.height).fill("#f4f7fa");
doc.fillColor("#17324d").font("Helvetica-Bold").fontSize(27).text("Personal Agent", 58, 78);
doc.fontSize(19).text("Cloudflare Deployment Manual", 58, 116);
doc.fillColor("#52677a").font("Helvetica").fontSize(11).text("Owner guide • local validation • deployment • live tests • backup and recovery", 58, 151, { width: 480 });
doc.y = 215;
drawDiagram("roadmap");
doc.fillColor("#17324d").font("Helvetica-Bold").fontSize(11).text("Read this before deploying", 58, 415);
doc.fillColor("#31475a").font("Helvetica").fontSize(9.5).text("This guide deploys only the standalone Personal Agent, not FUGLU. Keep scheduled automation, email, and paid model failover disabled until the live checks pass. Local tests cannot prove your Cloudflare account bindings, provider credentials, channel delivery, or restore behavior.", 58, 435, { width: 490, lineGap: 3 });
doc.fillColor("#52677a").fontSize(8).text("Generated from DEPLOYMENT.md. Check the Markdown guide for the latest correction and expanded troubleshooting notes.", 58, 535, { width: 490 });
doc.addPage();

const tokens = marked.lexer(markdown);
for (const token of tokens) {
  if (token.type === "html") {
    const match = token.text.match(/pdf-diagram:\s*([a-z-]+)/);
    if (match) diagram = match[1];
    continue;
  }
  if (token.type === "heading") {
    if (token.depth === 1 && doc.y > 90) doc.addPage();
    ensure(token.depth === 1 ? 55 : 36);
    doc.moveDown(token.depth === 1 ? 0.5 : 0.25);
    const sizes = { 1: 19, 2: 14, 3: 11 };
    doc.fillColor(token.depth === 1 ? "#17324d" : "#215b82").font("Helvetica-Bold").fontSize(sizes[token.depth] || 10).text(plain(token.text), { lineGap: 1 });
    doc.moveDown(0.35);
  } else if (token.type === "code") {
    if (token.lang === "mermaid") {
      if (diagram) { drawDiagram(diagram); diagram = ""; }
      else textBlock("Diagram: " + token.text.split("\n").filter(Boolean).slice(0, 4).join(" → "), { size: 8.5 });
      continue;
    }
    const lines = token.text.replace(/\t/g, "  ").split("\n");
    const blockText = lines.join("\n");
    const height = Math.min(430, doc.heightOfString(blockText, { width: 480, font: "Courier", fontSize: 7.4, lineGap: 1 }) + 18);
    ensure(Math.min(height, 150));
    doc.roundedRect(doc.page.margins.left, doc.y, 504, height, 4).fill("#f0f3f6");
    doc.fillColor("#182a3a").font("Courier").fontSize(7.4).text(blockText, doc.page.margins.left + 9, doc.y + 8, { width: 486, height: height - 12, lineGap: 1, ellipsis: true });
    doc.y += height + 7;
  } else if (token.type === "paragraph") {
    textBlock(token.text);
  } else if (token.type === "blockquote") {
    ensure(45);
    doc.rect(doc.page.margins.left, doc.y, 3, 36).fill("#e3a13b");
    doc.fillColor("#5b4b2c").font("Helvetica").fontSize(9).text(plain(token.text), doc.page.margins.left + 11, doc.y, { width: 486, lineGap: 2 });
    doc.moveDown(0.8);
  } else if (token.type === "list") {
    for (const item of token.items) textBlock(`${item.task ? (item.checked ? "[x] " : "[ ] ") : "• "}${plain(item.text)}`, { size: 9, textOptions: { indent: 12 } });
  } else if (token.type === "table") {
    renderTable(token);
  } else if (token.type === "hr") {
    ensure(12); doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).strokeColor("#c7d2dc").stroke(); doc.moveDown(0.8);
  }
}

const range = doc.bufferedPageRange();
for (let index = 0; index < range.count; index += 1) {
  doc.switchToPage(index);
  if (index > 0) {
    doc.save().fillColor("#718293").font("Helvetica").fontSize(7.5)
      .text("Personal Agent • deployment guide", 54, doc.page.height - 72, { lineBreak: false })
      .text(`${index + 1} / ${range.count}`, doc.page.width - 115, doc.page.height - 72, { width: 60, align: "right", lineBreak: false }).restore();
  }
}
doc.end();
await new Promise((resolve, reject) => stream.on("finish", resolve).on("error", reject));
console.log(`Wrote ${outputPath} (${range.count} pages)`);
