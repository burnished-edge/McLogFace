import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_DATABASE_FILENAME,
  normalizeProjectConfig,
  readProjectConfigFromDocument,
  deriveLocalDirectoryFromHref,
  resolveTargetDatabasePath,
  checkDatabaseMismatch,
  buildPickerId,
  buildConfiguredHtmlFilename,
  applyProjectConfigToHtml,
  generateProjectId,
} from "../src/core/project-config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_PATH = path.resolve(__dirname, "../dist/Submittal_RFI_Log_Template.html");

test("deriveLocalDirectoryFromHref decodes Windows drive, UNC share, POSIX, and ignores http(s)", () => {
  assert.deepEqual(
    deriveLocalDirectoryFromHref("file:///T:/Projects/Job%20123/04_Logs/Submittal_RFI_Log.html"),
    { dirPath: "T:\\Projects\\Job 123\\04_Logs", fileName: "Submittal_RFI_Log.html", separator: "\\", isFileUrl: true }
  );

  assert.deepEqual(
    deriveLocalDirectoryFromHref("file://Server01/Projects/2401%20Library/04_Logs/Log.html"),
    { dirPath: "\\\\server01\\Projects\\2401 Library\\04_Logs", fileName: "Log.html", separator: "\\", isFileUrl: true }
  );

  assert.deepEqual(
    deriveLocalDirectoryFromHref("file://localhost/C:/Temp/Log.html"),
    { dirPath: "C:\\Temp", fileName: "Log.html", separator: "\\", isFileUrl: true }
  );

  assert.deepEqual(
    deriveLocalDirectoryFromHref("file:///Users/alex/Projects/Job%201/Log.html"),
    { dirPath: "/Users/alex/Projects/Job 1", fileName: "Log.html", separator: "/", isFileUrl: true }
  );

  assert.equal(deriveLocalDirectoryFromHref("https://burnished-edge.github.io/McLogFace/").isFileUrl, false);
});

test("resolveTargetDatabasePath auto-derives sibling file on file:// and honors explicit UNC/drive/relative overrides", () => {
  // Auto-derive sibling file from file:// URL
  const derived = resolveTargetDatabasePath(
    {},
    "file:///T:/Projects/2401_Library/04_Logs/Submittal_RFI_Log_Template.html"
  );
  assert.equal(derived.source, "derived");
  assert.equal(derived.fileName, DEFAULT_DATABASE_FILENAME);
  assert.equal(derived.fullPath, "T:\\Projects\\2401_Library\\04_Logs\\DO_NOT_DELETE_Log_Data.json");
  assert.equal(derived.isConfigured, false);

  // Explicit full UNC path to a custom JSON file
  const unc = resolveTargetDatabasePath(
    { databasePath: "\\\\Server\\Projects\\2401\\04_Logs\\Custom_DB.json" },
    "file:///T:/Other/Log.html"
  );
  assert.equal(unc.source, "configured");
  assert.equal(unc.fileName, "Custom_DB.json");
  assert.equal(unc.fullPath, "\\\\Server\\Projects\\2401\\04_Logs\\Custom_DB.json");

  // Explicit folder path (joins databaseFileName)
  const folderOnly = resolveTargetDatabasePath(
    { databasePath: "\\\\Server\\Projects\\2401\\04_Logs\\", databaseFileName: "Project_2401.json" },
    ""
  );
  assert.equal(folderOnly.fullPath, "\\\\Server\\Projects\\2401\\04_Logs\\Project_2401.json");
  assert.equal(folderOnly.fileName, "Project_2401.json");

  // Relative databasePath resolved against file:// HTML location
  const rel = resolveTargetDatabasePath(
    { databasePath: "../Shared_Data/Project_DB.json" },
    "file://Server/Projects/2401/04_Logs/Log.html"
  );
  assert.equal(rel.source, "configured");
  assert.equal(rel.fullPath, "\\\\server\\Projects\\2401\\Shared_Data\\Project_DB.json");
  assert.equal(rel.fileName, "Project_DB.json");
});

test("checkDatabaseMismatch flags wrong projectId, projectName, or custom filename and passes matching DBs", () => {
  const cfg = normalizeProjectConfig({
    projectName: "Riverside Library",
    projectId: "proj-abc123",
    databaseFileName: "DO_NOT_DELETE_Log_Data.json",
    lockToConfiguredProject: true,
  });

  // Matching DB passes cleanly
  const okRes = checkDatabaseMismatch(
    cfg,
    { project: { projectId: "proj-abc123", name: "Riverside Library" } },
    "DO_NOT_DELETE_Log_Data.json"
  );
  assert.equal(okRes.mismatched, false);

  // Different projectId triggers warning
  const wrongId = checkDatabaseMismatch(
    cfg,
    { project: { projectId: "proj-other999", name: "Hillside Clinic" } },
    "DO_NOT_DELETE_Log_Data.json"
  );
  assert.equal(wrongId.mismatched, true);
  assert.ok(wrongId.reasons[0].includes("different project"));

  // Different filename triggers warning when locked
  const wrongFile = checkDatabaseMismatch(
    cfg,
    { project: { projectId: "proj-abc123", name: "Riverside Library" } },
    "Backup_Old.json"
  );
  assert.equal(wrongFile.mismatched, true);
  assert.ok(wrongFile.reasons.some(r => r.includes("Backup_Old.json")));

  // Unconfigured template never warns
  const unconfigured = checkDatabaseMismatch(
    {},
    { project: { projectId: "proj-any", name: "Anything" } },
    "Other_Log.json"
  );
  assert.equal(unconfigured.mismatched, false);
});

test("buildPickerId and buildConfiguredHtmlFilename produce valid identifiers and clean filenames", () => {
  const idA = buildPickerId("blank-project-template::/T:/Projects/JobA/Log.html");
  const idB = buildPickerId("blank-project-template::/T:/Projects/JobB/Log.html");
  assert.match(idA, /^[A-Za-z0-9_-]{1,32}$/);
  assert.notEqual(idA, idB);

  assert.equal(
    buildConfiguredHtmlFilename("Riverside Library", "2401", "file:///T:/Projects/Submittal_RFI_Log_Template.html"),
    "2401_Riverside_Library_Submittal_RFI_Log.html"
  );
  assert.equal(
    buildConfiguredHtmlFilename("Riverside Library", "2401", "file:///T:/Projects/My_Custom_Log.html"),
    "My_Custom_Log.html"
  );
  assert.match(generateProjectId(), /^proj-[a-z0-9]+-[a-z0-9]+$/);
});

test("applyProjectConfigToHtml patches meta tags and title cleanly without corrupting Windows backslashes or scripts", () => {
  const sampleHtml = [
    "<!DOCTYPE html>",
    '<html lang="en"><head>',
    "  <title>Project Submittal &amp; RFI Log</title>",
    '  <meta name="mclogface:project-name" content="" />',
    '  <meta name="mclogface:project-number" content="" />',
    '  <meta name="mclogface:database-path" content="" />',
    '  <meta name="mclogface:database-filename" content="DO_NOT_DELETE_Log_Data.json" />',
    '  <meta name="mclogface:project-id" content="" />',
    '  <meta name="mclogface:lock-to-project" content="false" />',
    "</head><body><script>const ok = true;</script></body></html>",
  ].join("\n");

  const uncPath = "\\\\Server\\Projects\\2401\\new_logs\\temp\\DO_NOT_DELETE_Log_Data.json";
  const patched = applyProjectConfigToHtml(sampleHtml, {
    projectName: 'Riverside "North" & East',
    projectNumber: "2401",
    databasePath: uncPath,
    databaseFileName: "DO_NOT_DELETE_Log_Data.json",
    projectId: "proj-12345",
    lockToConfiguredProject: true,
  });

  assert.ok(patched.includes('<title>Riverside "North" &amp; East (2401) — Submittal &amp; RFI Log</title>'));
  assert.ok(patched.includes(`<meta name="mclogface:database-path" content="${uncPath}" />`));
  assert.ok(patched.includes('<meta name="mclogface:project-name" content="Riverside &quot;North&quot; &amp; East" />'));
  assert.ok(patched.includes('<meta name="mclogface:lock-to-project" content="true" />'));

  // Mock DOM querySelector to verify readProjectConfigFromDocument round-trip
  const metaMatches = [...patched.matchAll(/<meta\s+name="([^"]+)"\s+content="([^"]*)"\s*\/>/g)];
  const map = new Map(metaMatches.map(m => [m[1], m[2].replace(/&quot;/g, '"').replace(/&amp;/g, "&")]));
  const fakeDoc = {
    querySelector(sel) {
      const m = sel.match(/meta\[name="([^"]+)"\]/);
      if (!m || !map.has(m[1])) return null;
      return { getAttribute: () => map.get(m[1]) };
    },
  };
  const roundTripped = readProjectConfigFromDocument(fakeDoc);
  assert.equal(roundTripped.projectName, 'Riverside "North" & East');
  assert.equal(roundTripped.projectNumber, "2401");
  assert.equal(roundTripped.databasePath, uncPath);
  assert.equal(roundTripped.projectId, "proj-12345");
  assert.equal(roundTripped.lockToConfiguredProject, true);

  // Also test patching the real built dist HTML if present
  if (fs.existsSync(DIST_PATH)) {
    const distHtml = fs.readFileSync(DIST_PATH, "utf8");
    const configuredDist = applyProjectConfigToHtml(distHtml, {
      projectName: "City Hall Annex",
      projectNumber: "2509",
      databasePath: "\\\\Server\\Jobs\\2509\\04_Logs\\DO_NOT_DELETE_Log_Data.json",
      projectId: "proj-cityhall",
      lockToConfiguredProject: true,
    });
    const scriptMatches = [...configuredDist.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.equal(scriptMatches.length, 1, "Configured dist HTML must still contain exactly one inline <script>");
    assert.doesNotThrow(() => new vm.Script(scriptMatches[0][1], { filename: "configured-dist.js" }));
  }
});
