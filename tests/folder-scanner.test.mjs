import test from "node:test";
import assert from "node:assert/strict";
import {
  shouldIgnoreFile,
  inferFileStage,
  mergeScannedFilesIntoRows,
  resolveRootSubfolders,
} from "../src/core/folder-scanner.js";

test("shouldIgnoreFile skips system, temp, and database files", () => {
  assert.equal(shouldIgnoreFile(".DS_Store"), true);
  assert.equal(shouldIgnoreFile("Thumbs.db"), true);
  assert.equal(shouldIgnoreFile("desktop.ini"), true);
  assert.equal(shouldIgnoreFile("~$Budget.xlsx"), true);
  assert.equal(shouldIgnoreFile("DO_NOT_DELETE_Log_Data.json"), true);
  assert.equal(shouldIgnoreFile("RFI 001-Response.pdf"), false);
});

test("inferFileStage classifies standard workflow folders and working subfolders", () => {
  assert.equal(inferFileStage("1-Received from CM/054000-001-000.pdf").stageCls, "stage-received");
  assert.equal(inferFileStage("1-Received from CM/Done/099100-001-000.pdf").stageCls, "stage-received-done");
  assert.equal(inferFileStage("2-Working Folder/099100-001-000-WORK.pdf").stageCls, "stage-working");
  assert.equal(inferFileStage("2-Working Folder/Received from MEP/233113-001-000.pdf").stageCls, "stage-mep");
  const sub = inferFileStage("2-Working/RFI 001-Working Folder/ASK-001.pdf");
  assert.equal(sub.stageCls, "stage-subfolder");
  assert.equal(sub.stage, "RFI 001-Working Folder");
  assert.equal(inferFileStage("3-Returned to CM/099100-001-000-REVIEWED.pdf").stageCls, "stage-returned");
  assert.equal(inferFileStage("3-Response to CM/RFI 001-RESPONSE.pdf").stageCls, "stage-returned");
});

test("mergeScannedFilesIntoRows matches submittal numbers and sorts by workflow stage", () => {
  const rows = [
    { id: "sub-1", submittalNo: "233113-001-000", files: [] },
    { id: "sub-2", submittalNo: "233113-002-000", files: [] },
  ];
  const scanned = [
    "3-Returned to CM/233113-001-000-REVIEWED.pdf",
    "1-Received from CM/Done/233113-001-000.pdf",
    "2-Working Folder/Received from MEP/233113-001-000.pdf",
    "2-Working Folder/233113-001-000-WORK.pdf",
    "Unrelated_Notes.txt",
  ];

  const res = mergeScannedFilesIntoRows(rows, scanned, "submittals");
  assert.equal(res.matchedFiles, 4);
  assert.equal(res.updatedRows, 1);
  assert.equal(res.unmatchedFiles, 1);
  assert.deepEqual(
    rows[0].files.map(f => f.stageCls),
    ["stage-received-done", "stage-working", "stage-mep", "stage-returned"]
  );
  assert.deepEqual(rows[1].files, []);
});

test("mergeScannedFilesIntoRows matches RFIs by filename and parent working subfolder", () => {
  const rows = [
    { id: "rfi-1", rfiNo: "RFI 001", files: [] },
    { id: "rfi-2", rfiNo: "RFI 002", files: [] },
  ];
  const scanned = [
    "1-Received from CM/done/RFI 001-Framing.pdf",
    "2-Working/RFI 001-Working Folder/ASK-001.pdf",
    "2-Working/RFI 001-Working Folder/Sketch.png",
    "3-Response to CM/RFI_002_RESPONSE.pdf",
  ];

  const res = mergeScannedFilesIntoRows(rows, scanned, "rfis");
  assert.equal(res.matchedFiles, 4);
  assert.equal(res.updatedRows, 2);
  assert.equal(rows[0].files.length, 3);
  assert.equal(rows[0].files[1].name, "ASK-001.pdf");
  assert.equal(rows[0].files[1].stageCls, "stage-subfolder");
  assert.equal(rows[1].files.length, 1);
  assert.equal(rows[1].files[0].stageCls, "stage-returned");
});

function makeMockDir(name, children = {}) {
  return {
    kind: "directory",
    name,
    async *entries() {
      for (const [k, v] of Object.entries(children)) {
        yield [k, v];
      }
    },
  };
}

test("resolveRootSubfolders finds nested Submittals/RFIs up to 3 levels deep and falls back on flat folders", async () => {
  const subDir = makeMockDir("02_Submittals");
  const rfiDir = makeMockDir("03_RFIs");
  const nestedRoot = makeMockDir("ProjectRoot", {
    "05_CA": makeMockDir("05_CA", {
      "02_Submittals": subDir,
      "03_RFIs": rfiDir,
    }),
  });
  const found = await resolveRootSubfolders(nestedRoot, 3);
  assert.equal(found.subHandle, subDir);
  assert.equal(found.rfiHandle, rfiDir);
  assert.equal(found.subRelPath, "05_CA/02_Submittals");
  assert.equal(found.rfiRelPath, "05_CA/03_RFIs");
  assert.equal(found.usedRootFallback, false);

  const flatRoot = makeMockDir("CombinedDocs", {
    "RFI_001.pdf": { kind: "file", name: "RFI_001.pdf" },
  });
  const fallback = await resolveRootSubfolders(flatRoot, 3);
  assert.equal(fallback.subHandle, flatRoot);
  assert.equal(fallback.rfiHandle, flatRoot);
  assert.equal(fallback.usedRootFallback, true);
});
