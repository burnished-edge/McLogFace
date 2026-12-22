import { parseDateObj, computeRowStatus, computeKpis } from "./date-status.js";

// =======================================================================
// Turnaround & Bottleneck Analytics Engine (Pure / Unit-Testable)
// =======================================================================
function diffCalendarDays(startStr, endStr) {
  const s = parseDateObj(startStr);
  const e = parseDateObj(endStr);
  if (!s || !e) return null;
  const days = Math.round((e - s) / 86400000);
  return days >= 0 ? days : null;
}

export function computeLogAnalytics(rows, referenceDate = null) {
  const list = Array.isArray(rows) ? rows : [];
  const kpis = computeKpis(list, referenceDate);

  let totalTurnaroundSum = 0;
  let totalTurnaroundCount = 0;
  let consultantSum = 0;
  let consultantCount = 0;
  let onTimeCount = 0;
  let onTimeEligible = 0;

  const openByBicMap = new Map();
  const openByDiscMap = new Map();

  for (const row of list) {
    const status = computeRowStatus(row, referenceDate);

    // Total turnaround: Received from CM -> Returned to CM
    const totalDays = diffCalendarDays(row.receivedFromCm, row.returnedToCm);
    if (totalDays !== null) {
      totalTurnaroundSum += totalDays;
      totalTurnaroundCount += 1;
    }

    // Consultant turnaround: Fwd to Consultant -> Rec'd Consultant
    const consDays = diffCalendarDays(row.fwdConsultant, row.recdConsultant);
    if (consDays !== null) {
      consultantSum += consDays;
      consultantCount += 1;
    }

    // On-time rate: completed items with both Returned to CM and Due Date
    if (status === "complete") {
      const due = parseDateObj(row.dueDate);
      const ret = parseDateObj(row.returnedToCm);
      if (due && ret) {
        onTimeEligible += 1;
        if (ret <= due) onTimeCount += 1;
      }
    } else {
      const bic = String(row.ballInCourt || "(Unassigned)").trim() || "(Unassigned)";
      const bicEntry = openByBicMap.get(bic) || { label: bic, count: 0, overdue: 0 };
      bicEntry.count += 1;
      if (status === "overdue") bicEntry.overdue += 1;
      openByBicMap.set(bic, bicEntry);

      const disc = String(row.discipline || "(Unassigned)").trim() || "(Unassigned)";
      const discEntry = openByDiscMap.get(disc) || { label: disc, count: 0, overdue: 0 };
      discEntry.count += 1;
      if (status === "overdue") discEntry.overdue += 1;
      openByDiscMap.set(disc, discEntry);
    }
  }

  const sortBreakdown = map => Array.from(map.values()).sort((a, b) =>
    (b.overdue - a.overdue) || (b.count - a.count) || a.label.localeCompare(b.label)
  );

  return {
    kpis,
    openTotal: kpis.total - kpis.complete,
    avgTotalTurnaround: totalTurnaroundCount > 0 ? +(totalTurnaroundSum / totalTurnaroundCount).toFixed(1) : null,
    totalTurnaroundCount,
    avgConsultantTurnaround: consultantCount > 0 ? +(consultantSum / consultantCount).toFixed(1) : null,
    consultantCount,
    onTimeRate: onTimeEligible > 0 ? Math.round((onTimeCount / onTimeEligible) * 100) : null,
    onTimeCount,
    onTimeEligible,
    openByBallInCourt: sortBreakdown(openByBicMap),
    openByDiscipline: sortBreakdown(openByDiscMap),
  };
}
