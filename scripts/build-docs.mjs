import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const version = pkg.version;

const SRC_MD = path.join(ROOT, "docs", "USER_GUIDE.md");
const DOCS_DIR = path.dirname(SRC_MD);
const OUT_PDF = path.join(ROOT, "dist", "McLogFace_User_Guide.pdf");

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slugifyHeading(text) {
  return String(text || "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[*_~]/g, "")
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function renderInline(raw) {
  // Protect inline code spans first
  const codeSlots = [];
  let s = String(raw || "").replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeSlots.length;
    codeSlots.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  // Protect images ![alt](src)
  const imgSlots = [];
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
    const idx = imgSlots.length;
    const resolved = path.resolve(DOCS_DIR, src);
    let markup;
    if (resolved.toLowerCase().endsWith(".svg") && fs.existsSync(resolved)) {
      const svgRaw = fs.readFileSync(resolved, "utf8").replace(/<\?xml[\s\S]*?\?>\s*/i, "");
      markup = `<figure class="ui-figure"><div class="svg-frame">${svgRaw}</div><figcaption>${escapeHtml(alt)}</figcaption></figure>`;
    } else if (fs.existsSync(resolved)) {
      markup = `<figure class="ui-figure"><img src="${escapeHtml(pathToFileURL(resolved).href)}" alt="${escapeHtml(alt)}" /><figcaption>${escapeHtml(alt)}</figcaption></figure>`;
    } else {
      markup = `<figure class="ui-figure"><figcaption>${escapeHtml(alt)} (missing: ${escapeHtml(src)})</figcaption></figure>`;
    }
    imgSlots.push(markup);
    return `\u0000IMG${idx}\u0000`;
  });

  // Escape HTML before formatting bold/italic/links
  s = escapeHtml(s);

  // Links [label](href)
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const isAnchor = href.startsWith("#");
    const attrs = isAnchor ? "" : ' target="_blank" rel="noopener noreferrer"';
    return `<a href="${href}"${attrs}>${label}</a>`;
  });

  // Bold + Italic, Bold, Italic
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");

  // Restore protected slots
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeSlots[Number(i)]);
  s = s.replace(/\u0000IMG(\d+)\u0000/g, (_, i) => imgSlots[Number(i)]);
  return s;
}

function parseTableCells(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  const cells = [];
  let cur = "";
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "`") {
      inCode = !inCode;
      cur += ch;
    } else if (ch === "\\" && trimmed[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (ch === "|" && !inCode) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isTableSeparator(line) {
  const cells = parseTableCells(line);
  return cells.length > 0 && cells.every(c => /^:?-{3,}:?$/.test(c));
}

function parseAlignments(line) {
  return parseTableCells(line).map(c => {
    if (c.startsWith(":") && c.endsWith(":")) return "center";
    if (c.endsWith(":")) return "right";
    return "left";
  });
}

function markdownToHtml(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let i = 0;
  let pendingPdfDirective = null;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // PDF-only HTML comment directives:
    //   <!-- pdf-svg: ./images/foo.svg -->  (swap following GIF for vector SVG in PDF)
    //   <!-- pdf-omit -->                   (omit following web-only GIF from PDF)
    const pdfSvgDirective = line.trim().match(/^<!--\s*pdf-svg:\s*([^\s>]+)\s*-->$/i);
    if (pdfSvgDirective) {
      pendingPdfDirective = { type: "svg", src: pdfSvgDirective[1].trim() };
      i++;
      continue;
    }
    if (/^<!--\s*pdf-omit\s*-->$/i.test(line.trim())) {
      pendingPdfDirective = { type: "omit" };
      i++;
      continue;
    }
    if (/^<!--[\s\S]*?-->$/.test(line.trim())) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      pendingPdfDirective = null;
      const lang = fence[1] || "";
      const codeLines = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      out.push(`<pre class="code-block" data-lang="${escapeHtml(lang)}"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      pendingPdfDirective = null;
      out.push("<hr />");
      i++;
      continue;
    }

    // Headings
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      pendingPdfDirective = null;
      const level = heading[1].length;
      const text = heading[2].trim();
      const id = slugifyHeading(text);
      out.push(`<h${level} id="${escapeHtml(id)}">${renderInline(text)}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      pendingPdfDirective = null;
      const qLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      out.push(`<blockquote class="callout-box">${renderInline(qLines.join(" "))}</blockquote>`);
      continue;
    }

    // Table
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      pendingPdfDirective = null;
      const headers = parseTableCells(line);
      const aligns = parseAlignments(lines[i + 1]);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        bodyRows.push(parseTableCells(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h, idx) => `<th style="text-align:${aligns[idx] || "left"}">${renderInline(h)}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${bodyRows.map(r =>
        `<tr>${headers.map((_, idx) => `<td style="text-align:${aligns[idx] || "left"}">${renderInline(r[idx] || "")}</td>`).join("")}</tr>`
      ).join("")}</tbody>`;
      out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Standalone image line (supports PDF SVG fallback or omission for web GIFs)
    const imgMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if (imgMatch) {
      const alt = imgMatch[1];
      let src = imgMatch[2].trim();
      const directive = pendingPdfDirective;
      pendingPdfDirective = null;
      if (directive?.type === "omit") {
        i++;
        continue;
      }
      if (directive?.type === "svg") {
        src = directive.src;
      } else if (/\.gif(?:[?#].*)?$/i.test(src)) {
        // Never embed frozen raster GIFs in printable PDF unless explicitly mapped
        i++;
        continue;
      }
      out.push(renderInline(`![${alt}](${src})`));
      i++;
      continue;
    }

    pendingPdfDirective = null;

    // Unordered or ordered lists (supports 1 nested level)
    if (/^(\s*)([*\-]|\d+\.)\s+/.test(line)) {
      const parseList = (startIdx, baseIndent) => {
        const isOrdered = /^\s*\d+\.\s+/.test(lines[startIdx]);
        const tag = isOrdered ? "ol" : "ul";
        const items = [];
        let idx = startIdx;

        while (idx < lines.length) {
          const cur = lines[idx];
          if (!cur.trim()) break;
          const m = cur.match(/^(\s*)([*\-]|\d+\.)\s+(.*)$/);
          if (!m) break;
          const indent = m[1].length;
          const curOrdered = /^\d+\.$/.test(m[2]);

          if (indent < baseIndent) break;
          if (indent > baseIndent) {
            const sub = parseList(idx, indent);
            if (items.length > 0) {
              items[items.length - 1] += sub.html;
            }
            idx = sub.nextIdx;
            continue;
          }
          if (curOrdered !== isOrdered) break;

          items.push(renderInline(m[3].trim()));
          idx++;
        }
        return { html: `<${tag}>${items.map(it => `<li>${it}</li>`).join("")}</${tag}>`, nextIdx: idx };
      };

      const parsedList = parseList(i, line.match(/^(\s*)/)[1].length);
      out.push(parsedList.html);
      i = parsedList.nextIdx;
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^<!--/.test(lines[i].trim()) &&
      !/^!\[[^\]]*\]\([^)]+\)\s*$/.test(lines[i].trim()) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !/^\s*---+\s*$/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^(\s*)([*\-]|\d+\.)\s+/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    out.push(`<p>${renderInline(paraLines.join(" "))}</p>`);
  }

  return out.join("\n");
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "msedge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);

  for (const bin of candidates) {
    try {
      if (bin.includes("/") || bin.includes("\\")) {
        if (fs.existsSync(bin)) return bin;
      } else {
        execFileSync("which", [bin], { stdio: "ignore" });
        return bin;
      }
    } catch (_) {
      // try next candidate
    }
  }
  return null;
}

function buildHtmlDocument(bodyHtml) {
  const dateStr = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  // Extract first H1 + leading bold subtitle (already shown inside the branded cover banner)
  const cleanedBody = bodyHtml
    .replace(/<h1[^>]*>[\s\S]*?<\/h1>\s*/, "")
    .replace(/^<p><strong>Standalone Submittal &amp; RFI Log[^<]*<\/strong><\/p>\s*/, "");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>McLogFace User Guide (v${escapeHtml(version)})</title>
  <style>
    @page {
      size: letter portrait;
      margin: 0.6in 0.58in 0.65in 0.58in;
      @bottom-left {
        content: "McLogFace User Guide · v${escapeHtml(version)}";
        font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
        font-size: 8.5pt;
        color: #64748B;
      }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
        font-size: 8.5pt;
        font-weight: 600;
        color: #475569;
      }
    }
    @page :first {
      margin-top: 0.48in;
    }

    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      color: #0F172A;
      background: #FFFFFF;
      font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
      font-size: 9.7pt;
      line-height: 1.48;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    .cover-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 18px 22px;
      margin-bottom: 16px;
      border-radius: 10px;
      background: #142F52;
      color: #FFFFFF;
    }
    .cover-left {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .cover-title {
      margin: 0;
      font-size: 20pt;
      font-weight: 800;
      letter-spacing: -0.015em;
      color: #FFFFFF;
    }
    .cover-sub {
      margin: 3px 0 0;
      font-size: 9.8pt;
      color: rgba(255, 255, 255, 0.86);
    }
    .cover-meta {
      text-align: right;
      font-size: 8.8pt;
      color: rgba(255, 255, 255, 0.85);
      line-height: 1.5;
      white-space: nowrap;
    }
    .version-pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      background: #4A8FE8;
      color: #FFFFFF;
      font-family: ui-monospace, Consolas, Menlo, monospace;
      font-size: 8.5pt;
      font-weight: 700;
      margin-bottom: 3px;
    }

    h2 {
      margin: 20px 0 8px;
      padding: 5px 0 5px 10px;
      border-left: 4px solid #4A8FE8;
      border-bottom: 1px solid #D4DBE4;
      font-size: 13pt;
      font-weight: 800;
      color: #142F52;
      break-after: avoid;
      page-break-after: avoid;
    }
    h3 {
      margin: 13px 0 6px;
      font-size: 10.8pt;
      font-weight: 700;
      color: #1E3A5F;
      break-after: avoid;
      page-break-after: avoid;
    }
    p {
      margin: 0 0 8px;
    }
    hr {
      border: none;
      border-top: 1px solid #E2E8F0;
      margin: 14px 0;
    }
    a {
      color: #2563EB;
      text-decoration: none;
    }
    ul, ol {
      margin: 0 0 9px;
      padding-left: 20px;
    }
    li {
      margin-bottom: 4px;
    }
    li > ul, li > ol {
      margin-top: 4px;
      margin-bottom: 4px;
    }

    code {
      font-family: ui-monospace, Consolas, "Liberation Mono", Menlo, monospace;
      font-size: 8.6pt;
      padding: 1px 4px;
      border-radius: 3px;
      background: #F1F5F9;
      border: 1px solid #E2E8F0;
      color: #0F172A;
    }
    pre.code-block {
      margin: 8px 0 10px;
      padding: 10px 12px;
      border-radius: 6px;
      background: #F8FAFC;
      border: 1px solid #CBD5E1;
      overflow-x: hidden;
      white-space: pre-wrap;
      word-break: break-word;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    pre.code-block code {
      background: transparent;
      border: none;
      padding: 0;
      font-size: 8.5pt;
      line-height: 1.45;
    }

    blockquote.callout-box {
      margin: 8px 0 11px;
      padding: 9px 12px;
      border-left: 4px solid #4A8FE8;
      border-radius: 0 6px 6px 0;
      background: #EEF6FF;
      color: #1E293B;
      font-size: 9.2pt;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .table-wrap {
      margin: 8px 0 12px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.8pt;
      line-height: 1.38;
    }
    thead {
      display: table-header-group;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th {
      background: #243E61;
      color: #FFFFFF;
      font-weight: 700;
      padding: 6px 8px;
      border: 1px solid #1E3554;
    }
    td {
      padding: 5.5px 8px;
      border: 1px solid #CBD5E1;
      vertical-align: top;
    }
    tbody tr:nth-child(even) {
      background: #F8FAFC;
    }

    figure.ui-figure {
      margin: 10px 0 13px;
      padding: 6px;
      border: 1px solid #D4DBE4;
      border-radius: 8px;
      background: #FFFFFF;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    figure.ui-figure .svg-frame svg {
      display: block;
      width: 100%;
      height: auto;
    }
    figure.ui-figure figcaption {
      margin-top: 6px;
      text-align: center;
      font-size: 8.4pt;
      font-weight: 600;
      color: #475569;
    }
  </style>
</head>
<body>
  <header class="cover-banner">
    <div class="cover-left">
      <svg width="46" height="46" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect width="64" height="64" rx="13" fill="#142F52" stroke="rgba(255,255,255,0.35)" stroke-width="2"/>
        <rect x="11" y="13" width="42" height="42" rx="6" fill="#FFFFFF"/>
        <rect x="22" y="6" width="20" height="11" rx="4" fill="#4A8FE8" stroke="#142F52" stroke-width="2.5"/>
        <circle cx="24" cy="29" r="3.5" fill="#142F52"/>
        <path d="M35 29.5 L38.5 33 L45 25.5" fill="none" stroke="#16A34A" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M23.5 39 Q32 45.5 40.5 39" fill="none" stroke="#142F52" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="23" cy="49.5" r="2.3" fill="#DC2626"/>
        <circle cx="32" cy="49.5" r="2.3" fill="#D97706"/>
        <circle cx="41" cy="49.5" r="2.3" fill="#16A34A"/>
      </svg>
      <div>
        <h1 class="cover-title">McLogFace User Guide</h1>
        <p class="cover-sub">Standalone Submittal &amp; RFI Log for Construction Administration Teams</p>
      </div>
    </div>
    <div class="cover-meta">
      <div class="version-pill">v${escapeHtml(version)}</div><br/>
      Generated ${escapeHtml(dateStr)}<br/>
      github.com/burnished-edge/McLogFace
    </div>
  </header>

  <main>
${cleanedBody}
  </main>
</body>
</html>`;
}

function buildDocsPdf() {
  if (!fs.existsSync(SRC_MD)) {
    console.error(`Missing documentation source: ${SRC_MD}`);
    process.exit(1);
  }

  const chromeBin = findChromeBinary();
  if (!chromeBin) {
    console.error(
      "Could not locate Google Chrome, Chromium, or Microsoft Edge for PDF export.\n" +
      "Set CHROME_PATH=/path/to/chrome (or msedge) and re-run npm run build:docs."
    );
    process.exit(1);
  }

  const md = fs.readFileSync(SRC_MD, "utf8");
  const bodyHtml = markdownToHtml(md);
  const fullHtml = buildHtmlDocument(bodyHtml);

  fs.mkdirSync(path.dirname(OUT_PDF), { recursive: true });
  const tmpHtml = path.join(os.tmpdir(), `mclogface_user_guide_${Date.now()}.html`);
  fs.writeFileSync(tmpHtml, fullHtml, "utf8");

  try {
    execFileSync(
      chromeBin,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--no-pdf-header-footer",
        `--print-to-pdf=${OUT_PDF}`,
        pathToFileURL(tmpHtml).href,
      ],
      { stdio: "pipe" }
    );
  } finally {
    try { fs.unlinkSync(tmpHtml); } catch (_) {}
  }

  const sizeKb = (fs.statSync(OUT_PDF).size / 1024).toFixed(1);
  console.log(`Built dist/McLogFace_User_Guide.pdf (v${version}, ${sizeKb} KB, vector SVGs embedded)`);
}

buildDocsPdf();
