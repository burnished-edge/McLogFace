import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_PATH = path.resolve(__dirname, "../dist/Submittal_RFI_Log_Template.html");

test("dist/Submittal_RFI_Log_Template.html exists and passes integrity checks", () => {
  assert.ok(fs.existsSync(DIST_PATH), "Built HTML artifact must exist");
  const html = fs.readFileSync(DIST_PATH, "utf8");

  // No unresolved template placeholders
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(html), false, "No unresolved template placeholders allowed");

  // Zero proprietary references
  assert.equal(/\b(ucla|capnet|sgi)\b/i.test(html), false, "No proprietary terms allowed in built HTML");

  // Required UI & Phase 1 features present
  assert.ok(html.includes('id="userIdentityBtn"'), "Topbar user identity badge must exist");
  assert.ok(html.includes('id="rowStyleToggleBtn"'), "Row style toggle must exist");
  assert.ok(html.includes('id="switchUserModal"'), "Switch user modal must exist");
  assert.ok(html.includes("LOCK_STALE_SECONDS = 60"), "60-second stale timeout constant must exist");
  assert.ok(html.includes("HEARTBEAT_MS = 15000"), "15-second heartbeat constant must exist");
  assert.ok(html.includes("pagehide"), "pagehide lock release listener must exist");
  assert.ok(html.includes("BroadcastChannel"), "Multi-tab presence guard must exist");

  // Extract inline script block and verify JS syntax
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(matches.length, 1, "Expected exactly one inline bundled <script> block");
  assert.doesNotThrow(() => new vm.Script(matches[0][1], { filename: "dist-bundle.js" }));
});
