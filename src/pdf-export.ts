import type { DocxSection } from "./docx-export";

export type PdfSection = DocxSection;

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN_X = 54;
const TOP_Y = PAGE_HEIGHT - 54;
const BOTTOM_Y = 54;

interface PdfLine {
  font: "F1" | "F2";
  size: number;
  leading: number;
  text: string;
  gapBefore?: number;
}

function normalizePdfText(value: string): string {
  return value
    .replace(/\u2014|\u2013/g, "-")
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2022/g, "*")
    .replace(/\u2192/g, "->")
    .replace(/\u09F3/g, "BDT ")
    .replace(/\u00A0/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[^\u0020-\u007E\u00A0-\u00FF\r\n]/g, "?");
}

function escapePdfLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapLine(text: string, maxChars: number): string[] {
  const clean = normalizePdfText(text).trimEnd();
  if (!clean) return [""];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
        current = "";
      }
      continue;
    }
    if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          const slice = word.slice(i, i + maxChars);
          if (i + maxChars >= word.length) current = slice;
          else lines.push(slice);
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

export function createPdf(title: string, sections: PdfSection[]): Uint8Array {
  if (typeof title !== "string" || title.trim().length < 1 || title.length > 300) {
    throw new Error("document title is invalid");
  }
  if (!Array.isArray(sections) || sections.length > 200) {
    throw new Error("document section count is invalid");
  }
  const totalChars = sections.reduce(
    (total, section) => total + (typeof section?.text === "string" ? section.text.length : 0) + (typeof section?.heading === "string" ? section.heading.length : 0),
    0
  );
  if (
    totalChars > 30000 ||
    sections.some(
      (section) =>
        !section ||
        typeof section.text !== "string" ||
        section.text.length > 4000 ||
        (section.heading !== undefined && (typeof section.heading !== "string" || section.heading.length > 300))
    )
  ) {
    throw new Error("document content exceeds export limits");
  }

  const layoutLines: PdfLine[] = [];
  for (const line of wrapLine(title, 56)) {
    layoutLines.push({ font: "F2", size: 16, leading: 22, text: line });
  }
  layoutLines.push({ font: "F1", size: 10, leading: 10, text: "" });

  for (const section of sections) {
    if (section.heading?.trim()) {
      const headingLines = wrapLine(section.heading, 72);
      headingLines.forEach((line, idx) => {
        layoutLines.push({
          font: "F2",
          size: 12,
          leading: 17,
          text: line,
          gapBefore: idx === 0 ? 8 : 0
        });
      });
    }
    for (const rawParagraph of section.text.split(/\r?\n/)) {
      if (!rawParagraph.trim()) {
        layoutLines.push({ font: "F1", size: 10, leading: 8, text: "" });
        continue;
      }
      for (const wrapped of wrapLine(rawParagraph, 88)) {
        layoutLines.push({ font: "F1", size: 10, leading: 14, text: wrapped });
      }
    }
  }

  const pageStreams: string[] = [];
  let commands: string[] = [];
  let y = TOP_Y;

  const flushPage = () => {
    if (commands.length) {
      pageStreams.push(commands.join("\n"));
      commands = [];
    }
    y = TOP_Y;
  };

  for (const item of layoutLines) {
    const gap = item.gapBefore ?? 0;
    if (y - gap - item.leading < BOTTOM_Y) {
      flushPage();
    } else {
      y -= gap;
    }
    if (item.text) {
      commands.push(`BT /${item.font} ${item.size} Tf 1 0 0 1 ${MARGIN_X} ${y} Tm (${escapePdfLiteral(item.text)}) Tj ET`);
    }
    y -= item.leading;
  }
  flushPage();
  if (!pageStreams.length) pageStreams.push("");

  const encoder = new TextEncoder();
  const objects: string[] = [];
  const pageCount = pageStreams.length;
  const firstPageObjId = 5;
  const pageKids = Array.from({ length: pageCount }, (_, i) => `${firstPageObjId + i * 2} 0 R`).join(" ");

  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageKids}] /Count ${pageCount} >>\nendobj\n`);
  objects.push("3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n");
  objects.push("4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n");

  for (let i = 0; i < pageCount; i += 1) {
    const pageObjId = firstPageObjId + i * 2;
    const contentObjId = pageObjId + 1;
    const streamData = pageStreams[i];
    const streamBytes = encoder.encode(streamData).byteLength;
    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
    objects.push(`${contentObjId} 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamData}\nendstream\nendobj\n`);
  }

  const header = "%PDF-1.4\n";
  const parts: Uint8Array[] = [encoder.encode(header)];
  const offsets: number[] = [0];
  let currentOffset = parts[0].byteLength;

  for (const obj of objects) {
    offsets.push(currentOffset);
    const bytes = encoder.encode(obj);
    parts.push(bytes);
    currentOffset += bytes.byteLength;
  }

  const xrefOffset = currentOffset;
  const xrefLines = [
    `xref\n0 ${objects.length + 1}\n`,
    "0000000000 65535 f \n",
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
  ];
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(encoder.encode(xrefLines.join("") + trailer));

  const totalBytes = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const result = new Uint8Array(totalBytes);
  let writeOffset = 0;
  for (const part of parts) {
    result.set(part, writeOffset);
    writeOffset += part.byteLength;
  }
  return result;
}
