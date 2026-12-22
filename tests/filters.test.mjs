import test from "node:test";
import assert from "node:assert/strict";
import {
  BLANK_FILTER_TOKEN,
  ALL_STATUS_KEYS,
  getUniqueColumnValues,
  applyColumnFilters,
  countActiveColumnFilters,
  isAllStatusesSelected,
  toggleStatusSelection,
  applyStatusFilter,
} from "../src/core/filters.js";

const SAMPLE_ROWS = [
  { id: "1", discipline: "Architectural", ballInCourt: "Architect", remarks: "Urgent", status: "overdue" },
  { id: "2", discipline: "MEP",           ballInCourt: "Consultant", remarks: "",      status: "soon" },
  { id: "3", discipline: "MEP",           ballInCourt: "Closed",     remarks: "Done",  status: "complete" },
  { id: "4", discipline: "Structural",    ballInCourt: "Architect",  remarks: "",      status: "open" },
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

test("positive multi-select status filter supports All toggle and arbitrary status combinations", () => {
  let active = new Set(ALL_STATUS_KEYS);
  assert.equal(isAllStatusesSelected(active), true);

  // Clicking Complete while All is active hides only Complete items
  active = toggleStatusSelection(active, "complete");
  assert.equal(isAllStatusesSelected(active), false);
  assert.equal(active.has("complete"), false);
  assert.deepEqual(applyStatusFilter(SAMPLE_ROWS, active, r => r.status).map(r => r.id), ["1", "2", "4"]);

  // Clicking All when partially selected restores all 5 statuses
  active = toggleStatusSelection(active, "total");
  assert.equal(isAllStatusesSelected(active), true);
  assert.equal(applyStatusFilter(SAMPLE_ROWS, active, r => r.status).length, 4);

  // Clicking All when all 5 are active clears selection so user can positively pick statuses
  active = toggleStatusSelection(active, "total");
  assert.equal(active.size, 0);
  assert.deepEqual(applyStatusFilter(SAMPLE_ROWS, active, r => r.status), []);

  // Positively toggle Overdue + Due Soon
  active = toggleStatusSelection(active, "overdue");
  active = toggleStatusSelection(active, "soon");
  assert.deepEqual(applyStatusFilter(SAMPLE_ROWS, active, r => r.status).map(r => r.id), ["1", "2"]);
});
