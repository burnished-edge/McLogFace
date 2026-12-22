import test from "node:test";
import assert from "node:assert/strict";
import {
  getSubmittalBaseKey,
  incrementRevString,
  getRevisionChain,
  computeNextRevision,
  createResubmissionRow,
} from "../src/core/revisions.js";

test("getSubmittalBaseKey groups revisions of the same submittal", () => {
  assert.equal(getSubmittalBaseKey({ submittalNo: "099100-001-000" }), "099100-001");
  assert.equal(getSubmittalBaseKey({ submittalNo: "099100-001-001" }), "099100-001");
  assert.equal(getSubmittalBaseKey({ submittalNo: "23-05-00-04 Rev 2" }), "23-05-00-04");
  assert.equal(getSubmittalBaseKey({ submittalNo: "SUB-42" }), "SUB-42");
});

test("incrementRevString preserves padding and handles alpha revisions", () => {
  assert.equal(incrementRevString("000"), "001");
  assert.equal(incrementRevString("009"), "010");
  assert.equal(incrementRevString("0"), "1");
  assert.equal(incrementRevString("A"), "B");
  assert.equal(incrementRevString(""), "001");
});

test("computeNextRevision avoids collisions across an existing revision chain", () => {
  const rows = [
    { id: "s1", submittalNo: "099100-001-000", rev: "000" },
    { id: "s2", submittalNo: "099100-001-001", rev: "001" },
  ];
  assert.equal(getRevisionChain(rows[0], rows).length, 2);
  const next = computeNextRevision(rows[0], rows);
  assert.equal(next.nextRev, "002");
  assert.equal(next.nextSubmittalNo, "099100-001-002");
});

test("createResubmissionRow increments rev, stamps today, and closes superseded source row", () => {
  const ref = new Date(2026, 5, 18); // 06/18/2026
  const source = {
    id: "s1",
    submittalNo: "095100-004-000",
    specSection: "09 51 00",
    rev: "000",
    description: "Acoustic Ceiling Tile",
    discipline: "Architectural",
    workStage: "Ready to Return",
    ballInCourt: "Architect",
    returnedToCm: "",
    disposition: "Revise & Resubmit",
    remarks: "Missing edge detail",
  };
  const nextRow = createResubmissionRow(source, [source], { closeSuperseded: true, referenceDate: ref });

  assert.equal(nextRow.submittalNo, "095100-004-001");
  assert.equal(nextRow.rev, "001");
  assert.equal(nextRow.receivedFromCm, "06/18/2026");
  assert.equal(nextRow.workStage, "Not Started");
  assert.equal(nextRow.ballInCourt, "Architect");
  assert.equal(nextRow.disposition, "Pending");
  assert.match(nextRow.remarks, /Resubmittal of Rev 000/);

  // Superseded row marked closed so it does not linger overdue
  assert.equal(source.ballInCourt, "Closed");
  assert.equal(source.returnedToCm, "06/18/2026");
  assert.match(source.remarks, /Superseded by Rev 001/);
});
