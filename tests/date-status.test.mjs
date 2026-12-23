import test from "node:test";
import assert from "node:assert/strict";
import {
  isDatePlaceholder,
  formatTodayDate,
  normalizeDate,
  parseDateObj,
  parseUtcDate,
  computeDaysLeft,
  formatDaysLeft,
  computeRowStatus,
  computeKpis,
} from "../src/core/date-status.js";

test("normalizeDate formats common inputs cleanly, supports quick shortcuts, and clears Date TBD", () => {
  const ref = new Date(2026, 5, 10); // 06/10/2026
  assert.equal(formatTodayDate(ref), "06/10/2026");
  assert.equal(normalizeDate("t", ref), "06/10/2026");
  assert.equal(normalizeDate("today", ref), "06/10/2026");
  assert.equal(normalizeDate("+14", ref), "06/24/2026");
  assert.equal(normalizeDate("-3", ref), "06/07/2026");
  assert.equal(isDatePlaceholder("Date TBD"), true);
  assert.equal(isDatePlaceholder("  date tbd "), true);
  assert.equal(isDatePlaceholder("01/05/2026"), false);
  assert.equal(normalizeDate("Date TBD"), "");
  assert.equal(normalizeDate("1/5/26"), "01/05/2026");
  assert.equal(normalizeDate("12-31-2026"), "12/31/2026");
  assert.equal(normalizeDate("2026-04-09"), "04/09/2026");
  assert.equal(normalizeDate(""), "");
});

test("parseDateObj and parseUtcDate reject invalid calendar rollovers", () => {
  assert.equal(parseDateObj("02/31/2026"), null);
  assert.equal(parseDateObj("02/29/2025"), null);
  assert.equal(parseDateObj("13/01/2026"), null);
  assert.ok(parseDateObj("02/29/2024") instanceof Date);

  assert.equal(parseUtcDate("02/31/2026"), null);
  assert.equal(parseUtcDate("04/31/2026"), null);
  const utc = parseUtcDate("06/15/2026");
  assert.ok(utc instanceof Date);
  assert.equal(utc.getUTCFullYear(), 2026);
  assert.equal(utc.getUTCMonth(), 5);
  assert.equal(utc.getUTCDate(), 15);
});

test("computeDaysLeft and formatDaysLeft match expectations", () => {
  const ref = new Date(2026, 5, 10); // June 10, 2026
  assert.equal(computeDaysLeft({ dueDate: "06/10/2026", returnedToCm: "" }, ref), 0);
  assert.equal(formatDaysLeft(0), "Due Today");
  assert.equal(computeDaysLeft({ dueDate: "06/13/2026", returnedToCm: "" }, ref), 3);
  assert.equal(formatDaysLeft(3), "3 d");
  assert.equal(computeDaysLeft({ dueDate: "06/08/2026", returnedToCm: "" }, ref), -2);
  assert.equal(formatDaysLeft(-2), "-2 d");
  assert.equal(computeDaysLeft({ dueDate: "06/08/2026", returnedToCm: "06/09/2026" }, ref), null);
  assert.equal(computeDaysLeft({ dueDate: "06/08/2026", returnedToCm: "Date TBD" }, ref), -2);
  assert.equal(formatDaysLeft(null), "");
});

test("computeRowStatus enforces 5-tier priority order and ignores Date TBD placeholders", () => {
  const ref = new Date(2026, 5, 10);
  assert.equal(computeRowStatus({ returnedToCm: "06/01/2026", dueDate: "05/01/2026", workStage: "In Progress" }, ref), "complete");
  assert.equal(computeRowStatus({ returnedToCm: "Date TBD", dueDate: "06/09/2026", workStage: "In Progress" }, ref), "overdue");
  assert.equal(computeRowStatus({ returnedToCm: "Date TBD", dueDate: "06/20/2026", workStage: "In Progress" }, ref), "progress");
  assert.equal(computeRowStatus({ returnedToCm: "", dueDate: "06/09/2026", workStage: "In Progress" }, ref), "overdue");
  assert.equal(computeRowStatus({ returnedToCm: "", dueDate: "06/13/2026", workStage: "Not Started" }, ref), "soon");
  assert.equal(computeRowStatus({ returnedToCm: "", dueDate: "06/20/2026", workStage: "With Consultant" }, ref), "progress");
  assert.equal(computeRowStatus({ returnedToCm: "", dueDate: "06/20/2026", workStage: "Not Started" }, ref), "open");
});

test("computeKpis aggregates all status tiers", () => {
  const ref = new Date(2026, 5, 10);
  const rows = [
    { returnedToCm: "06/01/2026", dueDate: "06/05/2026", workStage: "" },
    { returnedToCm: "", dueDate: "06/09/2026", workStage: "In Progress" },
    { returnedToCm: "", dueDate: "06/12/2026", workStage: "Not Started" },
    { returnedToCm: "", dueDate: "06/20/2026", workStage: "Ready to Return" },
    { returnedToCm: "", dueDate: "", workStage: "Not Started" },
  ];
  assert.deepEqual(computeKpis(rows, ref), {
    total: 5,
    complete: 1,
    overdue: 1,
    soon: 1,
    progress: 1,
    open: 1,
  });
});
