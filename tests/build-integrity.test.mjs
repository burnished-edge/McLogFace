import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_PATH = path.resolve(__dirname, "../dist/Submittal_RFI_Log_Template.html");

test("dist/Submittal_RFI_Log_Template.html exists and passes v3.0.0 integrity checks", () => {
  assert.ok(fs.existsSync(DIST_PATH), "Built HTML artifact must exist");
  const html = fs.readFileSync(DIST_PATH, "utf8");

  // No unresolved template placeholders
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(html), false, "No unresolved template placeholders allowed");

  // Zero proprietary or sample-project references
  assert.equal(/\b(ucla|capnet|sgi|sproul)\b/i.test(html), false, "No proprietary or sample project terms allowed in built HTML");

  // Core v3.0.0 architecture & UI elements
  assert.ok(html.includes('id="settingsModal"'), "Overall Settings modal must exist");
  assert.ok(html.includes('id="reconnectBar"'), "Returning-user slim reconnect bar must exist");
  assert.ok(html.includes('id="dragOverlay"'), "Global window PDF drag overlay must exist");
  assert.ok(html.includes('id="viewModeToggle"'), "Table/Cards view switcher must exist");
  assert.ok(html.includes('id="cardsContainer"'), "Data Cards container must exist");
  assert.ok(html.includes('id="refreshLinksBtn"'), "Manual Refresh Links button must exist");
  assert.ok(html.includes('id="colorSchemeGrid"'), "Project color scheme selector must exist");
  assert.ok(html.includes('id="themeModeGroup"'), "Light/Dark theme toggle must exist");
  assert.ok(html.includes('id="editItemModal"'), "Quick-Edit modal for Cards view must exist");
  assert.ok(html.includes("data-tooltip="), "Guided hover tooltips must exist");
  assert.ok(html.includes("prefers-reduced-motion"), "Reduced-motion accessibility rule must exist");
  assert.ok(html.includes(":focus-visible"), "Accessible focus-visible ring must exist");
  assert.ok(html.includes("LOCK_STALE_SECONDS = 60"), "60-second stale timeout constant must exist");
  assert.ok(html.includes("HEARTBEAT_MS = 15000"), "15-second heartbeat constant must exist");
  assert.ok(html.includes("pagehide"), "pagehide lock release listener must exist");
  assert.ok(html.includes("BroadcastChannel"), "Multi-tab presence guard must exist");

  // Extract inline script block and verify JS syntax
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(matches.length, 1, "Expected exactly one inline bundled <script> block");
  assert.doesNotThrow(() => new vm.Script(matches[0][1], { filename: "dist-bundle.js" }));
});
