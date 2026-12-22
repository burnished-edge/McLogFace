import test from "node:test";
import assert from "node:assert/strict";
import { computeLogAnalytics } from "../src/core/analytics.js";

test("computeLogAnalytics calculates turnaround averages, on-time rate, and bottleneck breakdowns", () => {
  const ref = new Date(2026, 4, 20); // 05/20/2026
  const rows = [
    // Completed on time: total 10d, consultant 4d
    {
      receivedFromCm: "05/01/2026",
      dueDate: "05/15/2026",
      fwdConsultant: "05/03/2026",
      recdConsultant: "05/07/2026",
      returnedToCm: "05/11/2026",
      discipline: "Mechanical",
      ballInCourt: "Closed",
    },
    // Completed late: total 14d, consultant 8d
    {
      receivedFromCm: "05/01/2026",
      dueDate: "05/10/2026",
      fwdConsultant: "05/02/2026",
      recdConsultant: "05/10/2026",
      returnedToCm: "05/15/2026",
      discipline: "Electrical",
      ballInCourt: "Closed",
    },
    // Open overdue with MEP Consultant
    {
      receivedFromCm: "05/05/2026",
      dueDate: "05/18/2026",
      discipline: "Mechanical",
      ballInCourt: "MEP Consultant",
    },
    // Open due soon with MEP Consultant
    {
      receivedFromCm: "05/12/2026",
      dueDate: "05/22/2026",
      discipline: "Plumbing",
      ballInCourt: "MEP Consultant",
    },
    // Open with Architect (not overdue)
    {
      receivedFromCm: "05/14/2026",
      dueDate: "05/29/2026",
      discipline: "Architectural",
      ballInCourt: "Architect",
    },
  ];

  const a = computeLogAnalytics(rows, ref);
  assert.equal(a.kpis.total, 5);
  assert.equal(a.kpis.complete, 2);
  assert.equal(a.openTotal, 3);
  assert.equal(a.kpis.overdue, 1);
  assert.equal(a.kpis.soon, 1);

  assert.equal(a.avgTotalTurnaround, 12);
  assert.equal(a.totalTurnaroundCount, 2);
  assert.equal(a.avgConsultantTurnaround, 6);
  assert.equal(a.consultantCount, 2);
  assert.equal(a.onTimeRate, 50);
  assert.equal(a.onTimeCount, 1);
  assert.equal(a.onTimeEligible, 2);

  // Overdue holder sorts first
  assert.equal(a.openByBallInCourt[0].label, "MEP Consultant");
  assert.equal(a.openByBallInCourt[0].count, 2);
  assert.equal(a.openByBallInCourt[0].overdue, 1);
  assert.equal(a.openByBallInCourt[1].label, "Architect");
  assert.equal(a.openByBallInCourt[1].count, 1);

  assert.equal(a.openByDiscipline[0].label, "Mechanical");
  assert.equal(a.openByDiscipline[0].overdue, 1);
});

test("computeLogAnalytics handles empty lists gracefully", () => {
  const a = computeLogAnalytics([]);
  assert.equal(a.openTotal, 0);
  assert.equal(a.avgTotalTurnaround, null);
  assert.equal(a.avgConsultantTurnaround, null);
  assert.equal(a.onTimeRate, null);
  assert.deepEqual(a.openByBallInCourt, []);
  assert.deepEqual(a.openByDiscipline, []);
});
