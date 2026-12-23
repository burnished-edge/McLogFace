import test from "node:test";
import assert from "node:assert/strict";
import { normalizeLoadedJson } from "../src/core/schema.js";

test("normalizeLoadedJson preserves linked files arrays on submittals and RFIs", () => {
  const input = {
    project: { name: "Test Project", number: "12345" },
    meta: { revision: 2, lastSavedAt: "", lastSavedBy: "Alex", lock: null },
    submittals: [
      {
        id: "sub-1",
        submittalNo: "099100-001-000",
        description: "Paint",
        files: [
          {
            path: "1-Received/paint.pdf",
            name: "paint.pdf",
            folder: "1-Received",
            stage: "Received from CM",
            stageCls: "stage-received",
            order: 0,
          },
        ],
      },
    ],
    rfis: [
      {
        id: "rfi-1",
        rfiNo: "RFI 001",
        subject: "Framing",
        files: [
          {
            path: "2-Working/rfi001.pdf",
            name: "rfi001.pdf",
            folder: "2-Working",
            stage: "Working Folder",
            stageCls: "stage-working",
            order: 2,
          },
        ],
      },
    ],
  };

  const out = normalizeLoadedJson(input);
  assert.equal(out.submittals[0].files.length, 1);
  assert.equal(out.submittals[0].files[0].path, "1-Received/paint.pdf");
  assert.equal(out.submittals[0].files[0].stage, "Received from CM");
  assert.equal(out.rfis[0].files.length, 1);
  assert.equal(out.rfis[0].files[0].name, "rfi001.pdf");
  assert.equal(out.rfis[0].files[0].stageCls, "stage-working");
});

test("normalizeLoadedJson defaults missing files to empty array and drops blank entries", () => {
  const out = normalizeLoadedJson({
    submittals: [{ id: "sub-2", submittalNo: "054000-001-000" }],
    rfis: [{ id: "rfi-2", rfiNo: "RFI 002", files: [null, { path: "", name: "" }] }],
  });
  assert.deepEqual(out.submittals[0].files, []);
  assert.deepEqual(out.rfis[0].files, []);
});

test("normalizeLoadedJson preserves shared project paths, cardColorMode, and granular palette", () => {
  const out = normalizeLoadedJson({
    project: {
      name: "Civic Center",
      number: "2026-04",
      colorScheme: "terracotta",
      cardColorMode: "full",
      palette: {
        light: { headerBg: "#2A1F1D", statusOverdueBg: "#FFD6D6" },
      },
      paths: {
        submittalsRoot: "\\\\Server\\Share\\Submittals\\",
        rfisRoot: "\\\\Server\\Share\\RFIs\\",
      },
    },
  });
  assert.equal(out.project.colorScheme, "terracotta");
  assert.equal(out.project.cardColorMode, "full");
  assert.equal(out.project.palette.light.headerBg, "#2A1F1D");
  assert.equal(out.project.palette.light.statusOverdueBg, "#FFD6D6");
  assert.equal(out.project.paths.submittalsRoot, "\\\\Server\\Share\\Submittals\\");
  assert.equal(out.project.paths.rfisRoot, "\\\\Server\\Share\\RFIs\\");

  const fallback = normalizeLoadedJson({ project: { colorScheme: "unknown-scheme" } });
  assert.equal(fallback.project.colorScheme, "blueprint");
  assert.equal(fallback.project.cardColorMode, "header");
  assert.equal(fallback.project.paths.submittalsRoot, "./Submittals/");
  assert.equal(fallback.project.paths.rfisRoot, "./RFIs/");
});

test("normalizeLoadedJson persists custom project.lists and preserves custom row dropdown values", () => {
  const out = normalizeLoadedJson({
    project: {
      name: "Lab Renovation",
      lists: {
        disciplines: ["Architectural", "Acoustical", "Lab Equipment", "Acoustical"],
        workStages: ["Not Started", "Owner Review"],
        ballInCourt: ["Architect", "Lab Consultant", "Closed"],
        dispositions: ["Pending", "Approved with Comments"],
      },
    },
    submittals: [
      {
        id: "sub-custom",
        submittalNo: "115300-001-000",
        discipline: "Lab Equipment",
        workStage: "Owner Review",
        ballInCourt: "Lab Consultant",
        disposition: "Approved with Comments",
      },
    ],
  });

  assert.deepEqual(out.project.lists.disciplines, ["Architectural", "Acoustical", "Lab Equipment"]);
  assert.deepEqual(out.project.lists.ballInCourt, ["Architect", "Lab Consultant", "Closed"]);
  assert.equal(out.submittals[0].discipline, "Lab Equipment");
  assert.equal(out.submittals[0].workStage, "Owner Review");
  assert.equal(out.submittals[0].ballInCourt, "Lab Consultant");
  assert.equal(out.submittals[0].disposition, "Approved with Comments");
});

test("normalizeLoadedJson strips legacy Date TBD placeholders from submittal and RFI date fields", () => {
  const out = normalizeLoadedJson({
    submittals: [{ id: "sub-tbd", submittalNo: "099100-001", dueDate: "Date TBD", returnedToCm: "  date tbd " }],
    rfis: [{ id: "rfi-tbd", rfiNo: "RFI 001", receivedFromCm: "10/27/2026", returnedToCm: "Date TBD" }],
  });
  assert.equal(out.submittals[0].dueDate, "");
  assert.equal(out.submittals[0].returnedToCm, "");
  assert.equal(out.rfis[0].receivedFromCm, "10/27/2026");
  assert.equal(out.rfis[0].returnedToCm, "");
});


