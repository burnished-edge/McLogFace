import { computeDaysLeft, formatDaysLeft } from "./date-status.js";

// =======================================================================
// Excel-Style Column Header Checkbox Filter Engine (Pure / Unit-Testable)
// =======================================================================
export const BLANK_FILTER_TOKEN = "__BLANK__";

export function getRowColumnDisplayValue(row, colKey) {
  if (colKey === "daysLeft") {
    return formatDaysLeft(computeDaysLeft(row));
  }
  return String(row[colKey] ?? "").trim();
}

export function getUniqueColumnValues(rows, colKey) {
  const counts = new Map();
  for (const row of rows) {
    const raw = getRowColumnDisplayValue(row, colKey);
    const token = raw === "" ? BLANK_FILTER_TOKEN : raw;
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([value, count]) => ({
      value,
      label: value === BLANK_FILTER_TOKEN ? "(Blanks)" : value,
      count,
    }))
    .sort((a, b) => {
      if (a.value === BLANK_FILTER_TOKEN) return 1;
      if (b.value === BLANK_FILTER_TOKEN) return -1;
      return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" });
    });
}

export function applyColumnFilters(rows, columnFilters) {
  if (!columnFilters || typeof columnFilters !== "object") return rows;
  const activeEntries = Object.entries(columnFilters).filter(
    ([, allowed]) => allowed instanceof Set
  );
  if (!activeEntries.length) return rows;

  return rows.filter(row => {
    for (const [colKey, allowedSet] of activeEntries) {
      const raw = getRowColumnDisplayValue(row, colKey);
      const token = raw === "" ? BLANK_FILTER_TOKEN : raw;
      if (!allowedSet.has(token)) return false;
    }
    return true;
  });
}

export function countActiveColumnFilters(columnFilters) {
  if (!columnFilters || typeof columnFilters !== "object") return 0;
  return Object.values(columnFilters).filter(v => v instanceof Set).length;
}
