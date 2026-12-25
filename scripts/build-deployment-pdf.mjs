import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { marked } from "marked";

const root = process.cwd();
const sourcePath = path.join(root, "DEPLOYMENT.md");
const outputPath = path.join(root, "Personal-Agent-Deployment-Manual.pdf");
const markdown = fs.readFileSync(sourcePath, "utf8");
const doc = new PDFDocument({
  size: "LETTER",
  margins: { top: 54, bottom: 54, left: 54, right: 54 },
  bufferPages: true,
  info: {
    Title: "Personal Agent - Complete Deployment Guide",
    Author: "Personal Agent Project",
    Subject: "Local validation, Cloudflare deployment, live testing, backup, restore, and operations"
  }
});
const stream = fs.createWriteStream(outputPath);
doc.pipe(stream);
let diagram = "";

const HTML_TAG_RE = /<\/?(?:br|p|div|span|b|i|em|strong|code|pre|a|ul|ol|li|h[1-6]|table|thead|tbody|tr|th|td|hr|img)\b[^>]*>/gi;

const plain = (value = "") => value
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
  .replace(/`([^`]+)`/g, "$1")
  .replace(/\*\*([^*]+)\*\*/g, "$1")
  .replace(/\*([^*]+)\*/g, "$1")
  .replace(HTML_TAG_RE, " ")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/[\u2192]/g, "->")
  .replace(/[\u2013\u2014]/g, "-")
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201C\u201D]/g, '"')
  .replace(/\r/g, "")
  .replace(/[ \t]+\n/g, "\n")
  .trim();

const leftMargin = () => doc.page.margins.left;
const contentWidth = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;

function ensure(height = 30) {
  if (doc.y + height > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
    doc.x = leftMargin();
  }
}

function textBlock(text, options = {}) {
  const cleaned = plain(text);
  if (!cleaned) return;
  const x = options.x ?? leftMargin();
  const w = options.width ?? contentWidth();
  ensure(28);
  doc.x = x;
  doc.font(options.font || "Helvetica").fontSize(options.size || 9.2).fillColor(options.color || "#263445")
    .text(cleaned, x, doc.y, { width: w, lineGap: options.lineGap ?? 2, ...options.textOptions });
  doc.x = leftMargin();
  doc.moveDown(options.after ?? 0.45);
}

function card(x, y, width, height, label, fill = "#eaf2fb", color = "#17324d") {
  doc.roundedRect(x, y, width, height, 6).fillAndStroke(fill, "#aac0d4");
  doc.fillColor(color).font("Helvetica-Bold").fontSize(8)
    .text(label, x + 6, y + 9, { width: width - 12, height: height - 14, align: "center", lineGap: 1.5 });
}

function arrow(x1, y1, x2, y2) {
  doc.save().strokeColor("#657b90").fillColor("#657b90").lineWidth(1.2).moveTo(x1, y1).lineTo(x2, y2).stroke();
  const angle = Math.atan2(y2 - y1, x2 - x1), size = 5;
  doc.moveTo(x2, y2)
    .lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6))
    .lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6))
    .closePath().fill();
  doc.restore();
}

function drawDiagram(kind) {
  ensure(220);
  const top = doc.y + 8;
  const x = leftMargin();
  const w = contentWidth();
  if (kind === "architecture") {
    card(x, top + 25, 114, 50, "Owner\nPhone / browser / Telegram", "#e8f5e9");
    card(x + 160, top + 15, 168, 70, "Cloudflare Worker\nDashboard, API, auth, guardrails", "#eaf2fb");
    card(x + w - 126, top, 126, 42, "SQLite Durable Object\nProfile + workflows", "#fff4d6");
    card(x + w - 126, top + 52, 126, 42, "Google Drive\nDocument files", "#f3e8ff");
    card(x + 160, top + 105, 168, 42, "Workers AI -> A/B -> paid", "#f3e8ff");
    card(x, top + 105, 114, 42, "Cron + approved feeds", "#e8f5e9");
    arrow(x + 114, top + 50, x + 160, top + 50);
    arrow(x + 328, top + 35, x + w - 126, top + 20);
    arrow(x + 328, top + 63, x + w - 126, top + 72);
    arrow(x + 244, top + 85, x + 244, top + 105);
    arrow(x + 114, top + 125, x + 160, top + 125);
    doc.y = top + 162;
  } else if (kind === "roadmap") {
    const labels = [
      "1  Prepare\nNode.js 22.19+, files",
      "2  Install\nnpm ci; local secrets",
      "3  Verify\nverify twice; smoke test",
      "4  Cloudflare\nlogin; confirm account",
      "5  Deploy\nreview config; deploy",
      "6  Protect\nset ADMIN_TOKEN",
      "7  Test live\nhealth; dashboard; Drive",
      "8  Optional\nTelegram / Gmail / AI",
      "9  Schedule\nenable cron last"
    ];
    const cw = 152, ch = 48, gapX = 24, gapY = 16;
    labels.forEach((label, i) => {
      const row = Math.floor(i / 3), col = i % 3;
      const px = x + col * (cw + gapX), py = top + row * (ch + gapY);
      card(px, py, cw, ch, label, i < 3 ? "#eaf2fb" : i < 7 ? "#e8f5e9" : "#fff4d6");
      if (col < 2) arrow(px + cw, py + ch / 2, px + cw + gapX, py + ch / 2);
    });
    doc.y = top + 3 * (ch + gapY) + 10;
  } else if (kind === "config-map") {
    card(x, top, 152, 56, ".dev.vars\nLocal only; ignored by Git", "#eaf2fb");
    card(x, top + 70, 152, 56, "wrangler.jsonc\nNon-secret config + defaults", "#e8f5e9");
    card(x, top + 140, 152, 56, "Cloudflare secrets\nTokens and provider keys", "#f3e8ff");
    card(x + 210, top + 62, 178, 70, "Worker\nAuth, routes, validation, limits", "#fff4d6");
    card(x + w - 92, top + 14, 92, 44, "Durable\nObject", "#fff4d6");
    card(x + w - 92, top + 78, 92, 44, "Google Drive\nOAuth Files", "#f3e8ff");
    card(x + w - 92, top + 142, 92, 44, "AI + channels", "#eaf2fb");
    arrow(x + 152, top + 28, x + 210, top + 82);
    arrow(x + 152, top + 98, x + 210, top + 98);
    arrow(x + 152, top + 168, x + 210, top + 118);
    arrow(x + 388, top + 80, x + w - 92, top + 36);
    arrow(x + 388, top + 98, x + w - 92, top + 100);
    arrow(x + 388, top + 116, x + w - 92, top + 164);
    doc.y = top + 210;
  } else if (kind === "backup-lifecycle") {
    const labels = [
      "Durable Object\nselected state",
      "Export endpoint\nPBKDF2 + AES-GCM",
      "Encrypted JSON\nstore separately",
      "Restore endpoint\nvalidate + confirm",
      "Durable Object\nrestored state"
    ];
    const cw = 90, ch = 58, gap = 12;
    labels.forEach((label, i) => {
      const px = x + i * (cw + gap);
      card(px, top + 16, cw, ch, label, i === 2 ? "#f3e8ff" : "#eaf2fb");
      if (i < labels.length - 1) arrow(px + cw, top + 45, px + cw + gap, top + 45);
    });
    doc.y = top + 88;
    textBlock(
      "Not included: Google Drive document files/metadata, secrets, jobs, provider usage/health, run and audit history. Save document files separately; store the passphrase apart from the backup.",
      { size: 8.2, color: "#4a5d70", width: w }
    );
  }
  doc.x = leftMargin();
  doc.moveDown(0.5);
}

function renderTable(token) {
  const rows = [token.header, ...token.rows].map((row) => row.map((cell) => plain(cell.text)));
  const colCount = Math.max(...rows.map((row) => row.length));
  const totalW = contentWidth();
  const widths = Array.from({ length: colCount }, () => totalW / colCount);
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const isHeader = rowIndex === 0;
    const fontName = isHeader ? "Helvetica-Bold" : "Helvetica";
    const cellHeights = row.map((cell, col) =>
      doc.font(fontName).fontSize(7.4).heightOfString(cell, { width: widths[col] - 10, lineGap: 1 }) + 10
    );
    const rowHeight = Math.max(22, ...cellHeights);
    ensure(rowHeight + 2);
    const rowY = doc.y;
    let colX = leftMargin();
    row.forEach((cell, col) => {
      doc.rect(colX, rowY, widths[col], rowHeight)
        .fillAndStroke(isHeader ? "#e8eff6" : (rowIndex % 2 ? "#ffffff" : "#f7f9fb"), "#d2dce5");
      doc.fillColor("#243746").font(fontName).fontSize(7.4)
        .text(cell, colX + 5, rowY + 5, { width: widths[col] - 10, height: rowHeight - 6, lineGap: 1 });
      colX += widths[col];
    });
    doc.x = leftMargin();
    doc.y = rowY + rowHeight;
  }
  doc.x = leftMargin();
  doc.moveDown(0.75);
}

// Cover page
doc.rect(0, 0, doc.page.width, doc.page.height).fill("#f4f7fa");
doc.fillColor("#17324d").font("Helvetica-Bold").fontSize(27).text("Personal Agent", 58, 78);
doc.fontSize(19).text("Cloudflare Deployment Manual", 58, 116);
doc.fillColor("#52677a").font("Helvetica").fontSize(11)
  .text("Owner guide - local validation - deployment - live tests - backup and recovery", 58, 151, { width: 490 });
doc.y = 215;
drawDiagram("roadmap");
doc.fillColor("#17324d").font("Helvetica-Bold").fontSize(11).text("Read this before deploying", 58, 415);
doc.fillColor("#31475a").font("Helvetica").fontSize(9.5).text(
  "This guide deploys only the standalone Personal Agent, not FUGLU. Keep scheduled automation, email, and paid model failover disabled until the live checks pass. Local tests cannot prove your Cloudflare account bindings, provider credentials, channel delivery, or restore behavior.",
  58, 435, { width: 490, lineGap: 3 }
);
doc.fillColor("#52677a").fontSize(8).text(
  "Generated from DEPLOYMENT.md. Check the Markdown guide for the latest updates and expanded troubleshooting notes.",
  58, 535, { width: 490 }
);
doc.addPage();
doc.x = leftMargin();

const tokens = marked.lexer(markdown);
for (const token of tokens) {
  if (token.type === "html") {
    const match = token.text.match(/pdf-diagram:\s*([a-z-]+)/);
    if (match) diagram = match[1];
    continue;
  }
  if (token.type === "heading") {
    if (token.depth === 1 && doc.y > 90) { doc.addPage(); doc.x = leftMargin(); }
    ensure(token.depth === 1 ? 52 : 34);
    doc.moveDown(token.depth === 1 ? 0.45 : 0.25);
    const sizes = { 1: 18, 2: 13.5, 3: 10.8 };
    doc.x = leftMargin();
    doc.fillColor(token.depth === 1 ? "#17324d" : "#215b82")
      .font("Helvetica-Bold")
      .fontSize(sizes[token.depth] || 10)
      .text(plain(token.text), leftMargin(), doc.y, { width: contentWidth(), lineGap: 1 });
    doc.x = leftMargin();
    doc.moveDown(0.32);
  } else if (token.type === "code") {
    if (token.lang === "mermaid") {
      if (diagram) { drawDiagram(diagram); diagram = ""; }
      else textBlock("Diagram: " + plain(token.text.split("\n").filter(Boolean).slice(0, 4).join(" -> ")), { size: 8.4 });
      continue;
    }
    const blockText = token.text.replace(/\t/g, "  ").replace(/[\u2192]/g, "->");
    const height = Math.min(430, doc.font("Courier").fontSize(7.2).heightOfString(blockText, { width: contentWidth() - 18, lineGap: 1 }) + 16);
    ensure(Math.min(height, 140));
    const boxY = doc.y;
    doc.roundedRect(leftMargin(), boxY, contentWidth(), height, 4).fill("#f0f3f6");
    doc.fillColor("#182a3a").font("Courier").fontSize(7.2)
      .text(blockText, leftMargin() + 9, boxY + 8, { width: contentWidth() - 18, height: height - 10, lineGap: 1, ellipsis: true });
    doc.x = leftMargin();
    doc.y = boxY + height + 8;
  } else if (token.type === "paragraph") {
    textBlock(token.text);
  } else if (token.type === "blockquote") {
    const quoteText = plain(token.text);
    const quoteH = Math.max(28, doc.font("Helvetica").fontSize(8.9).heightOfString(quoteText, { width: contentWidth() - 16, lineGap: 2 }) + 6);
    ensure(quoteH + 6);
    const qY = doc.y;
    doc.rect(leftMargin(), qY, 3, quoteH).fill("#e3a13b");
    doc.fillColor("#5b4b2c").font("Helvetica").fontSize(8.9)
      .text(quoteText, leftMargin() + 11, qY + 2, { width: contentWidth() - 16, lineGap: 2 });
    doc.x = leftMargin();
    doc.y = qY + quoteH + 8;
  } else if (token.type === "list") {
    for (const item of token.items) {
      textBlock(`${item.task ? (item.checked ? "[x] " : "[ ] ") : "- "}${plain(item.text)}`, {
        size: 8.9,
        x: leftMargin() + 10,
        width: contentWidth() - 10,
        after: 0.25
      });
    }
    doc.moveDown(0.3);
  } else if (token.type === "table") {
    renderTable(token);
  } else if (token.type === "hr") {
    ensure(12);
    doc.moveTo(leftMargin(), doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).strokeColor("#c7d2dc").stroke();
    doc.x = leftMargin();
    doc.moveDown(0.75);
  }
}

const range = doc.bufferedPageRange();
for (let index = 0; index < range.count; index += 1) {
  doc.switchToPage(index);
  if (index > 0) {
    // Draw footer inside bottom margin (page.height - 34 < page.height - 54? No: 34pt from bottom edge, safely below 54pt margin)
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.save()
      .fillColor("#718293")
      .font("Helvetica")
      .fontSize(7.5)
      .text("Personal Agent - deployment guide", 54, doc.page.height - 32, { lineBreak: false })
      .text(`${index + 1} / ${range.count}`, doc.page.width - 114, doc.page.height - 32, { width: 60, align: "right", lineBreak: false })
      .restore();
    doc.page.margins.bottom = savedBottom;
  }
}

doc.end();
await new Promise((resolve, reject) => stream.on("finish", resolve).on("error", reject));
console.log(`Wrote ${outputPath} (${range.count} pages)`);
