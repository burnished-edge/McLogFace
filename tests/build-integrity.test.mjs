import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_PATH = path.resolve(__dirname, "../dist/Submittal_RFI_Log_Template.html");

test("dist/Submittal_RFI_Log_Template.html exists and passes v4.1.0 integrity checks", () => {
  assert.ok(fs.existsSync(DIST_PATH), "Built HTML artifact must exist");
  const html = fs.readFileSync(DIST_PATH, "utf8");

  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(html), false, "No unresolved template placeholders allowed");
  assert.equal(/\b(ucla|capnet|sgi|sproul)\b/i.test(html), false, "No proprietary or sample project terms allowed in built HTML");

  // v4.1.6 Read-Only fallback, dedicated Open Database (Read-Only) button, and permission diagnostics
  assert.ok(html.includes('id="openReadOnlyBtn"'), "Dedicated Open Database (Read-Only) button must exist");
  assert.ok(html.includes('id="uncPathWarning"'), "UNC network path guidance box must exist");
  assert.ok(html.includes("requestHandlePermissionDetailed") && html.includes("resolveUserNameSync"), "Detailed permission helper and sync name resolver must be bundled");

  // Per-project HTML configuration, zero-navigation Connect modal & launcher exporter
  assert.ok(html.includes('name="mclogface:database-path"'), "Per-project database-path meta tag must exist");
  assert.ok(html.includes('name="mclogface:lock-to-project"'), "Per-project lock-to-project meta tag must exist");
  assert.ok(html.includes('id="connectTargetBox"') && html.includes('id="copyTargetPathBtn"'), "Connect modal target path box and Copy Path button must exist");
  assert.ok(html.includes('id="connectDropZone"'), "Connect modal drag-and-drop database zone must exist");
  assert.ok(html.includes('id="saveConfiguredHtmlBtn"') && html.includes('id="cfgDbPathInput"'), "Settings Per-Project HTML Launcher controls must exist");
  assert.ok(html.includes("resolveTargetDatabasePath") && html.includes("applyProjectConfigToHtml"), "Per-project config engine must be bundled");

  // v4.1.2 polish: favicon in brand mark, Auto-Fit widths, Clean View left band, abbreviated disciplines & labels
  assert.ok(html.includes('id="columnsAutoFitBtn"'), "Auto-Fit column widths button must exist");
  assert.ok(html.includes("td.id-col::before"), "Clean View left status color band must exist");
  assert.ok(html.includes("Rec'd from CM") && html.includes('"Disc."'), "Abbreviated column titles Rec'd from CM and Disc. must exist");
  assert.ok(html.includes('"ARCH"') && html.includes('"STRUCT"') && html.includes('"LTG"') && html.includes('"LAND"') && html.includes('"FP"'), "Abbreviated default disciplines must exist");
  assert.ok(html.includes("autoFitAllColumns") && html.includes("getFlexColKey"), "Flexible Remarks and Auto-Fit engine must be bundled");

  // v4.1.0 onboarding, analytics, history, custom lists & visible-column export elements
  assert.ok(html.includes('id="csvImportModal"') && html.includes('id="openCsvImportBtn"'), "CSV/Excel paste import modal must exist");
  assert.ok(html.includes('id="metricsModal"') && html.includes('id="metricsBtn"'), "Turnaround & Bottleneck Metrics modal must exist");
  assert.ok(html.includes('id="undoBtn"') && html.includes('id="redoBtn"'), "Global Undo/Redo buttons must exist");
  assert.ok(html.includes('id="settingsPane_lists"') && html.includes('id="saveListsBtn"'), "Settings Dropdown Lists tab must exist");
  assert.ok(html.includes('id="exportVisibleColsOnly"'), "Visible-columns-only export checkbox must exist");
  assert.ok(html.includes('id="offlineReadinessMeta"'), "Offline library readiness indicator must exist");
  assert.ok(html.includes("parseDelimitedText"), "CSV/TSV parser must be bundled");
  assert.ok(html.includes("computeLogAnalytics"), "Turnaround analytics engine must be bundled");

  // v4.0.0 workflow & UI/UX elements
  assert.ok(html.includes('id="pdfReviewModal"'), "Interactive PDF Review & Field Mapping modal must exist");
  assert.ok(html.includes('id="openOnlyBtn"'), "1-click Open Only status preset must exist");
  assert.ok(html.includes('id="columnsMenuBtn"') && html.includes('id="columnsPopover"'), "Column show/hide popover must exist");
  assert.ok(html.includes("col-resize-handle"), "Inline column drag-resize handles must exist");
  assert.ok(html.includes("card-quick-grid"), "Inline Card View quick-status controls must exist");
  assert.ok(html.includes("createResubmissionRow"), "Revision chain & Resubmit workflow must be bundled");
  assert.ok(html.includes("parseWithProfile"), "Universal multi-platform PDF parser must be bundled");
  assert.ok(html.includes('rel="icon" type="image/svg+xml"'), "Custom inline SVG favicon must exist");
  assert.ok(html.includes("#settingsModal.modal-backdrop"), "Top-anchored Settings modal rule must exist");
  assert.equal(html.includes('class="legend-inline"'), false, "Redundant bottom legend should be removed");
  assert.ok(html.includes("font-size: 13px;") && html.includes(".status-pill"), "Days Left status-pill must be 13px");
  assert.ok(html.includes('tr[data-status="overdue"] .cell-input'), "Overdue rows in Table View must be bolded");
  assert.ok(html.includes("--card-ink:"), "Full Card Color mode must cascade status ink color to all card text");
  assert.ok(html.includes('id="settingsModal"'), "Overall Settings modal must exist");
  assert.ok(html.includes('id="granularColorList"'), "Granular 20-color palette editor must exist");
  assert.ok(html.includes('id="generatePaletteBtn"'), "Primary-based complementary palette generator must exist");
  assert.ok(html.includes('id="cardColorModeGroup"'), "Card status color mode toggle must exist");
  assert.ok(html.includes('id="colFilterPopover"'), "Excel-style column checkbox filter popover must exist");
  assert.ok(html.includes('id="bulkEditBar"'), "Floating Excel bulk edit action bar must exist");
  assert.ok(html.includes('id="bulkEditModal"'), "Bulk edit rows modal must exist");
  assert.ok(html.includes('id="floatingTooltip"'), "Viewport-clamped floating tooltip must exist");
  assert.ok(html.includes('id="reconnectBar"'), "Returning-user slim reconnect bar must exist");
  assert.ok(html.includes('id="dragOverlay"'), "Global window PDF drag overlay must exist");
  assert.ok(html.includes('id="viewModeToggle"'), "Table/Cards view switcher must exist");
  assert.ok(html.includes('id="cardsContainer"'), "Data Cards container must exist");
  assert.ok(html.includes('id="refreshLinksBtn"'), "Manual Refresh Links button must exist");
  assert.ok(html.includes("Proj. No."), "Compact Project Number label must exist");
  assert.ok(html.includes('class="header-seg-group"'), "Topbar Light/Dark toggle must exist");
  assert.ok(html.indexOf('id="themeModeGroup"') < html.indexOf('id="addRowBtn"'), "Light/Dark toggle must appear immediately left of + Add button");
  assert.ok(html.includes("card-remarks-input"), "Directly editable Card Remarks textarea must exist");
  assert.ok(html.includes('"Helvetica Neue", Helvetica, Arial, sans-serif'), "Clean Helvetica/Arial font stack must be set");
  assert.ok(html.includes("#4A8FE8") && html.includes("#142F52"), "Updated default palette colors must be present");
  assert.equal(html.includes('id="disciplineFilter"'), false, "Standalone Discipline dropdown should be replaced by Excel column filters");
  assert.equal(html.includes('id="bicFilter"'), false, "Standalone Ball in Court dropdown should be replaced by Excel column filters");
  assert.ok(html.includes("prefers-reduced-motion"), "Reduced-motion accessibility rule must exist");
  assert.ok(html.includes(":focus-visible"), "Accessible focus-visible ring must exist");
  assert.ok(html.includes("LOCK_STALE_SECONDS = 60"), "60-second stale timeout constant must exist");

  assert.equal(html.includes('class="demo-banner"'), false, "Production dist HTML must not contain the live demo banner");
  assert.equal(html.includes('"isDemo": true'), false, "Production dist HTML must not have isDemo enabled");

  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(matches.length, 1, "Expected exactly one inline bundled <script> block");
  assert.doesNotThrow(() => new vm.Script(matches[0][1], { filename: "dist-bundle.js" }));
});

test("index.html live demo and demo-data.json exist and pass integrity checks", () => {
  const demoHtmlPath = path.resolve(__dirname, "../index.html");
  const demoDataPath = path.resolve(__dirname, "../demo-data.json");
  assert.ok(fs.existsSync(demoHtmlPath), "Repo-root index.html demo must exist");
  assert.ok(fs.existsSync(demoDataPath), "Repo-root demo-data.json must exist");

  const demoData = JSON.parse(fs.readFileSync(demoDataPath, "utf8"));
  assert.ok(demoData.submittals.length >= 10, "Demo dataset should include realistic submittals");
  assert.ok(demoData.rfis.length >= 6, "Demo dataset should include realistic RFIs");
  assert.equal(/\b(ucla|capnet|sgi|sproul)\b/i.test(JSON.stringify(demoData)), false, "Demo JSON must have zero proprietary terms");

  const html = fs.readFileSync(demoHtmlPath, "utf8");
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(html), false, "No unresolved placeholders in demo index.html");
  assert.equal(/\b(ucla|capnet|sgi|sproul)\b/i.test(html), false, "No proprietary terms in demo index.html");
  assert.ok(html.includes('class="demo-banner"'), "Demo banner must exist in index.html");
  assert.ok(html.includes("https://github.com/burnished-edge/McLogFace"), "Demo banner must link to GitHub repo");
  assert.ok(html.includes('"isDemo": true') && html.includes("./demo-data.json"), "Demo index.html must load ./demo-data.json in Demo Mode");

  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(matches.length, 1, "Expected exactly one inline bundled <script> block in index.html");
  assert.doesNotThrow(() => new vm.Script(matches[0][1], { filename: "demo-bundle.js" }));
});

