import test from "node:test";
import assert from "node:assert/strict";
import {
  BLANK_FILTER_TOKEN,
  getUniqueColumnValues,
  applyColumnFilters,
  countActiveColumnFilters,
} from "../src/core/filters.js";

const SAMPLE_ROWS = [
  { id: "1", discipline: "Architectural", ballInCourt: "Architect", remarks: "Urgent" },
  { id: "2", discipline: "MEP",           ballInCourt: "Consultant", remarks: "" },
  { id: "3", discipline: "MEP",           ballInCourt: "Closed",     remarks: "Done" },
  { id: "4", discipline: "Structural",    ballInCourt: "Architect",  remarks: "" },
];

test("getUniqueColumnValues collects counts and sorts blanks last", () => {
  const vals = getUniqueColumnValues(SAMPLE_ROWS, "remarks");
  assert.equal(vals.length, 3);
  assert.equal(vals[vals.length - 1].value, BLANK_FILTER_TOKEN);
  assert.equal(vals[vals.length - 1].label, "(Blanks)");
  assert.equal(vals[vals.length - 1].count, 2);

  const disc = getUniqueColumnValues(SAMPLE_ROWS, "discipline");
  assert.deepEqual(
    disc.map(d => [d.label, d.count]),
    [["Architectural", 1], ["MEP", 2], ["Structural", 1]]
  );
});

test("applyColumnFilters filters across multiple Excel-style column checkbox sets", () => {
  const filters = {
    discipline: new Set(["MEP", "Structural"]),
    ballInCourt: new Set(["Architect", "Consultant"]),
  };
  assert.equal(countActiveColumnFilters(filters), 2);

  const filtered = applyColumnFilters(SAMPLE_ROWS, filters);
  assert.deepEqual(filtered.map(r => r.id), ["2", "4"]);

  const blankOnly = applyColumnFilters(SAMPLE_ROWS, { remarks: new Set([BLANK_FILTER_TOKEN]) });
  assert.deepEqual(blankOnly.map(r => r.id), ["2", "4"]);
});
