import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const version = pkg.version;

const REPO_URL = "https://github.com/burnished-edge/McLogFace";
const RELEASE_URL = `${REPO_URL}/releases/latest`;

const CSS_FILES = [
  "src/styles/tokens.css",
  "src/styles/layout.css",
];

const JS_FILES = [
  "src/core/config.js",
  "src/core/date-status.js",
  "src/core/palette.js",
  "src/core/filters.js",
  "src/core/revisions.js",
  "src/core/analytics.js",
  "src/core/schema.js",
  "src/core/paths.js",
  "src/core/project-config.js",
  "src/core/folder-scanner.js",
  "src/core/lock-logic.js",
  "src/core/storage.js",
  "src/parsers/pdf-parser.js",
  "src/core/csv-import.js",
  "src/exports/pdf-export.js",
  "src/exports/excel-export.js",
  "src/ui/cards-view.js",
  "src/app.js",
];

const FORBIDDEN_TERMS = /\b(ucla|capnet|sgi|sproul)\b/i;

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function stripEsmSyntax(source) {
  let out = source.replace(
    /^\s*import\s+(?:[\s\S]*?\s+from\s+)?["'][^"']+["'];?\s*$/gm,
    ""
  );
  out = out.replace(
    /^(\s*)export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm,
    "$1"
  );
  out = out.replace(/^\s*export\s+\{[\s\S]*?\};?\s*$/gm, "");
  return out.trim();
}

const DEMO_BANNER_HTML = `    <!-- Live GitHub Pages Demo Notice -->
    <aside class="demo-banner" role="note" aria-label="Interactive demo notice">
      <div class="demo-banner-main">
        <span class="demo-pill">Live Demo</span>
        <span>
          <strong>Sample project data shown.</strong> Everything is interactive in your browser (edits stay local to this tab).
          Visit the <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">McLogFace GitHub repo</a> for the downloadable standalone HTML version.
        </span>
      </div>
      <div class="demo-banner-actions">
        <button id="resetDemoBtn" type="button" class="demo-banner-btn" data-tooltip="Restore the original sample Submittals and RFIs">Reset Demo Data</button>
        <a href="${RELEASE_URL}" target="_blank" rel="noopener noreferrer" class="demo-banner-btn primary">Download Standalone HTML &rarr;</a>
        <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" class="demo-banner-btn">GitHub Repo</a>
      </div>
    </aside>`;

function buildDemo() {
  const demoDataPath = path.join(ROOT, "demo-data.json");
  const demoData = JSON.parse(fs.readFileSync(demoDataPath, "utf8"));
  const template = readRel("src/template.html");

  const combinedCss = CSS_FILES.map(rel => {
    const content = readRel(rel).trim();
    return `    /* --- ${rel} --- */\n${content}`;
  }).join("\n\n");

  const combinedJs = JS_FILES.map(rel => {
    let content = stripEsmSyntax(readRel(rel));
    if (rel === "src/core/config.js") {
      // Configure Demo Mode & embed demo-data.json as fallback when opened offline
      content = content.replace(
        /const APP_CONFIG = \{[\s\S]*?\};/,
        `const APP_CONFIG = ${JSON.stringify({
          instanceId: "mclogface-live-demo",
          isPrefilled: true,
          isDemo: true,
          demoDataUrl: "./demo-data.json",
        }, null, 2)};`
      );
      content = content.replace(
        /const SEED_DATA = \{[\s\S]*?rfis: \[\],\s*\};/,
        `const SEED_DATA = ${JSON.stringify(demoData, null, 2)};`
      );
    }
    return `      // --- ${rel} ---\n${content}`;
  }).join("\n\n");

  const wrappedJs = `(() => {\n  "use strict";\n  const APP_VERSION = ${JSON.stringify(version)};\n\n${combinedJs}\n})();`;

  try {
    new vm.Script(wrappedJs, { filename: "McLogFace.demo.bundle.js" });
  } catch (err) {
    console.error("Demo build failed: JavaScript syntax error in bundled output.");
    console.error(err);
    process.exit(1);
  }

  let output = template
    .replace("<title>Project Submittal &amp; RFI Log</title>", "<title>McLogFace — Live Interactive Demo (Submittal &amp; RFI Log)</title>")
    .replace("/* {{STYLES}} */", () => combinedCss)
    .replace("/* {{SCRIPTS}} */", () => wrappedJs)
    .replace("<!-- {{DEMO_BANNER}} -->", () => DEMO_BANNER_HTML)
    .replaceAll("{{APP_VERSION}}", () => version);

  const leftoverPlaceholder = output.match(/\{\{[A-Z0-9_]+\}\}/);
  if (leftoverPlaceholder) {
    console.error(`Demo build failed: Unresolved placeholder found: ${leftoverPlaceholder[0]}`);
    process.exit(1);
  }

  const forbiddenMatch = output.match(FORBIDDEN_TERMS);
  if (forbiddenMatch) {
    console.error(`Demo build failed: Forbidden term found in demo output: "${forbiddenMatch[0]}"`);
    process.exit(1);
  }

  if (!output.includes('"isDemo": true') || !output.includes("demo-data.json")) {
    console.error("Demo build failed: Demo configuration injection did not apply.");
    process.exit(1);
  }

  const outPath = path.join(ROOT, "index.html");
  fs.writeFileSync(outPath, output, "utf8");

  const sizeKb = (Buffer.byteLength(output, "utf8") / 1024).toFixed(1);
  console.log(`Built index.html live demo (v${version}, ${sizeKb} KB, linked to ./demo-data.json)`);
}

buildDemo();
