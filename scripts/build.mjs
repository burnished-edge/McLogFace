import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const version = pkg.version;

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
  // Remove single-line and multi-line ESM import statements
  let out = source.replace(
    /^\s*import\s+(?:[\s\S]*?\s+from\s+)?["'][^"']+["'];?\s*$/gm,
    ""
  );
  // Remove leading `export ` before declarations (keep declaration itself)
  out = out.replace(
    /^(\s*)export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm,
    "$1"
  );
  // Remove standalone `export { ... };` statements
  out = out.replace(/^\s*export\s+\{[\s\S]*?\};?\s*$/gm, "");
  return out.trim();
}

function build() {
  const template = readRel("src/template.html");

  const combinedCss = CSS_FILES.map(rel => {
    const content = readRel(rel).trim();
    return `    /* --- ${rel} --- */\n${content}`;
  }).join("\n\n");

  const combinedJs = JS_FILES.map(rel => {
    const content = stripEsmSyntax(readRel(rel));
    return `      // --- ${rel} ---\n${content}`;
  }).join("\n\n");

  const wrappedJs = `(() => {\n  "use strict";\n  const APP_VERSION = ${JSON.stringify(version)};\n\n${combinedJs}\n})();`;

  // Validate JS syntax and check for duplicate top-level identifiers inside IIFE
  try {
    new vm.Script(wrappedJs, { filename: "McLogFace.bundle.js" });
  } catch (err) {
    console.error("Build failed: JavaScript syntax error in bundled output.");
    console.error(err);
    process.exit(1);
  }

  let output = template
    .replace("/* {{STYLES}} */", () => combinedCss)
    .replace("/* {{SCRIPTS}} */", () => wrappedJs)
    .replace("<!-- {{DEMO_BANNER}} -->\n", "")
    .replace("<!-- {{DEMO_BANNER}} -->", "")
    .replaceAll("{{APP_VERSION}}", () => version);

  // Verify no unresolved placeholders remain
  const leftoverPlaceholder = output.match(/\{\{[A-Z0-9_]+\}\}/);
  if (leftoverPlaceholder) {
    console.error(`Build failed: Unresolved placeholder found: ${leftoverPlaceholder[0]}`);
    process.exit(1);
  }

  // Verify zero proprietary references in final artifact
  const forbiddenMatch = output.match(FORBIDDEN_TERMS);
  if (forbiddenMatch) {
    console.error(`Build failed: Forbidden proprietary term found in output: "${forbiddenMatch[0]}"`);
    process.exit(1);
  }

  const distDir = path.join(ROOT, "dist");
  fs.mkdirSync(distDir, { recursive: true });
  const outPath = path.join(distDir, "Submittal_RFI_Log_Template.html");
  fs.writeFileSync(outPath, output, "utf8");

  const sizeKb = (Buffer.byteLength(output, "utf8") / 1024).toFixed(1);
  const lineCount = output.split(/\r?\n/).length;
  console.log(`Built dist/Submittal_RFI_Log_Template.html (v${version}, ${sizeKb} KB, ${lineCount} lines)`);
}

build();
