import test from "node:test";
import assert from "node:assert/strict";
import {
  detectDelimiter,
  parseDelimitedText,
  autoMapHeaders,
  buildRowsFromDelimited,
} from "../src/core/csv-import.js";

test("detectDelimiter distinguishes Excel TSV paste from standard CSV", () => {
  assert.equal(detectDelimiter("Submittal #\tDescription\tDue Date\n095100-001\tACT Ceiling\t05/20/2026"), "\t");
  assert.equal(detectDelimiter("Submittal #,Description,Due Date\n095100-001,ACT Ceiling,05/20/2026"), ",");
});

test("parseDelimitedText handles RFC-4180 quotes, embedded commas, escaped quotes, and multiline cells", () => {
  const csv = [
    'Submittal #,Description,Discipline,Due Date,Remarks',
    '095100-001-000,"Ceiling Tile, 2x4 ""Acoustic""",Architectural,2026-05-20,"Line 1\nLine 2"',
    '230500-002-000,HVAC Ductwork,Mechanical,May 25, 2026,Check fan coil',
  ].join("\n");

  const parsed = parseDelimitedText(csv);
  assert.equal(parsed.delimiter, ",");
  assert.deepEqual(parsed.headers, ["Submittal #", "Description", "Discipline", "Due Date", "Remarks"]);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0][1], 'Ceiling Tile, 2x4 "Acoustic"');
  assert.equal(parsed.rows[0][4], "Line 1\nLine 2");
});

test("autoMapHeaders and buildRowsFromDelimited map Excel TSV paste into normalized rows", () => {
  const tsv = [
    "Submittal No.\tSpec Section\tRev\tTitle\tDue Date\tReturned Date",
    "081113-001-000\t08 11 13\t000\tHollow Metal Doors\tMay 18, 2026\t",
    "260500-003-001\t26 05 00\t001\tElectrical Panelboard\t2026-05-10\t2026-05-09",
  ].join("\n");

  const parsed = parseDelimitedText(tsv);
  assert.equal(parsed.delimiter, "\t");

  const mapping = autoMapHeaders(parsed.headers, "submittals");
  assert.equal(mapping[0], "submittalNo");
  assert.equal(mapping[1], "specSection");
  assert.equal(mapping[2], "rev");
  assert.equal(mapping[3], "description");
  assert.equal(mapping[4], "dueDate");
  assert.equal(mapping[5], "returnedToCm");

  const rows = buildRowsFromDelimited(parsed.rows, mapping, "submittals");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].submittalNo, "081113-001-000");
  assert.equal(rows[0].dueDate, "05/18/2026");
  assert.equal(rows[0].discipline, "Architectural");
  assert.equal(rows[0].ballInCourt, "Architect");
  assert.equal(rows[0].workStage, "Not Started");
  assert.equal(rows[0].disposition, "Pending");

  assert.equal(rows[1].dueDate, "05/10/2026");
  assert.equal(rows[1].returnedToCm, "05/09/2026");
  assert.equal(rows[1].discipline, "MEP");
  assert.equal(rows[1].ballInCourt, "Closed");
});

test("autoMapHeaders maps RFI columns cleanly", () => {
  const mapping = autoMapHeaders(["RFI #", "Subject", "Trade", "Assignee", "Required By"], "rfis");
  assert.equal(mapping[0], "rfiNo");
  assert.equal(mapping[1], "subject");
  assert.equal(mapping[2], "discipline");
  assert.equal(mapping[3], "ballInCourt");
  assert.equal(mapping[4], "dueDate");
});
