import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_PATH = path.resolve(__dirname, "../dist/Submittal_RFI_Log_Template.html");

test("dist/Submittal_RFI_Log_Template.html exists and passes v3.1.0 integrity checks", () => {
  assert.ok(fs.existsSync(DIST_PATH), "Built HTML artifact must exist");
  const html = fs.readFileSync(DIST_PATH, "utf8");

  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(html), false, "No unresolved template placeholders allowed");
  assert.equal(/\b(ucla|capnet|sgi|sproul)\b/i.test(html), false, "No proprietary or sample project terms allowed in built HTML");

  // v3.1.0 architecture & UX elements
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
  assert.equal(html.includes('id="disciplineFilter"'), false, "Standalone Discipline dropdown should be replaced by Excel column filters");
  assert.equal(html.includes('id="bicFilter"'), false, "Standalone Ball in Court dropdown should be replaced by Excel column filters");
  assert.ok(html.includes("prefers-reduced-motion"), "Reduced-motion accessibility rule must exist");
  assert.ok(html.includes(":focus-visible"), "Accessible focus-visible ring must exist");
  assert.ok(html.includes("LOCK_STALE_SECONDS = 60"), "60-second stale timeout constant must exist");

  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(matches.length, 1, "Expected exactly one inline bundled <script> block");
  assert.doesNotThrow(() => new vm.Script(matches[0][1], { filename: "dist-bundle.js" }));
});
