import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const VENDOR_DIR = path.join(ROOT, "vendor");
const BASE_HTML = path.join(ROOT, "dist", "Submittal_RFI_Log_Template.html");
const OFFLINE_HTML = path.join(ROOT, "dist", "Submittal_RFI_Log_Template_Offline.html");

const VENDOR_LIBS = [
  {
    name: "pdf.min.js",
    tagPattern: /<script\s+src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\/3\.11\.174\/pdf\.min\.js"[\s\S]*?<\/script>/,
    urls: [
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
    ],
  },
  {
    name: "pdf.worker.min.js",
    tagPattern: /<script\s+src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\/3\.11\.174\/pdf\.worker\.min\.js"[\s\S]*?<\/script>/,
    urls: [
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
    ],
  },
  {
    name: "jspdf.umd.min.js",
    tagPattern: /<script\s+src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/jspdf\/2\.5\.1\/jspdf\.umd\.min\.js"[\s\S]*?<\/script>/,
    urls: [
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
      "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js",
    ],
  },
  {
    name: "jspdf.plugin.autotable.min.js",
    tagPattern: /<script\s+src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/jspdf-autotable\/3\.8\.2\/jspdf\.plugin\.autotable\.min\.js"[\s\S]*?<\/script>/,
    urls: [
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",
      "https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js",
    ],
  },
  {
    name: "exceljs.min.js",
    tagPattern: /<script\s+src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/exceljs\/4\.4\.0\/exceljs\.min\.js"[\s\S]*?<\/script>/,
    urls: [
      "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js",
      "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js",
    ],
  },
];

async function ensureVendorFile(lib) {
  fs.mkdirSync(VENDOR_DIR, { recursive: true });
  const localPath = path.join(VENDOR_DIR, lib.name);
  if (fs.existsSync(localPath) && fs.statSync(localPath).size > 0) {
    return fs.readFileSync(localPath, "utf8");
  }

  let lastErr = null;
  for (const url of lib.urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text || text.length < 200) throw new Error("Empty response");
      fs.writeFileSync(localPath, text, "utf8");
      console.log(`Downloaded vendor/${lib.name} (${(text.length / 1024).toFixed(1)} KB)`);
      return text;
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(
    `Could not download ${lib.name} (${lastErr?.message || "network error"}).\n` +
    `Download manually from ${lib.urls[0]} and save to vendor/${lib.name}, then re-run npm run build:offline.`
  );
}

function escapeInlineScript(code) {
  return String(code).replace(/<\/script/gi, "<\\/script");
}

async function buildOffline() {
  execFileSync(process.execPath, [path.join(__dirname, "build.mjs")], { stdio: "inherit" });

  let html = fs.readFileSync(BASE_HTML, "utf8");
  for (const lib of VENDOR_LIBS) {
    if (!lib.tagPattern.test(html)) {
      throw new Error(`Could not locate script tag for ${lib.name} in ${BASE_HTML}`);
    }
    const code = await ensureVendorFile(lib);
    const inlineBlock = `<script>/* vendored: ${lib.name} */\n${escapeInlineScript(code)}\n</script>`;
    html = html.replace(lib.tagPattern, () => inlineBlock);
  }

  fs.writeFileSync(OFFLINE_HTML, html, "utf8");
  const sizeMb = (Buffer.byteLength(html, "utf8") / (1024 * 1024)).toFixed(2);
  console.log(`Built dist/Submittal_RFI_Log_Template_Offline.html (${sizeMb} MB — 100% air-gapped offline ready)`);
}

buildOffline().catch(err => {
  console.error("Offline build failed:", err.message || err);
  process.exit(1);
});
