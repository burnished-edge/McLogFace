// =======================================================================
// 2. Date Validation, Status & KPI Engine
// =======================================================================
export function isDatePlaceholder(str) {
  return /^date\s*tbd$/i.test(String(str ?? "").trim());
}

export function formatTodayDate(referenceDate = null) {
  const d = referenceDate instanceof Date ? referenceDate : new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}/${dd}/${d.getFullYear()}`;
}

export function normalizeDate(str, referenceDate = null) {
  if (!str) return "";
  const cleaned = String(str).trim();
  if (isDatePlaceholder(cleaned)) return "";
  // Quick shortcuts: "t" / "today" or relative "+14" / "-2"
  if (/^(?:t|today)$/i.test(cleaned)) {
    return formatTodayDate(referenceDate);
  }
  const rel = cleaned.match(/^([+-]\d{1,3})$/);
  if (rel) {
    const base = referenceDate instanceof Date ? new Date(referenceDate.getTime()) : new Date();
    base.setDate(base.getDate() + parseInt(rel[1], 10));
    return formatTodayDate(base);
  }
  // MM/DD/YY or MM-DD-YYYY
  let m = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const mm = String(parseInt(m[1], 10)).padStart(2, "0");
    const dd = String(parseInt(m[2], 10)).padStart(2, "0");
    let yyyy = parseInt(m[3], 10);
    if (yyyy < 100) yyyy += 2000;
    return `${mm}/${dd}/${yyyy}`;
  }
  // YYYY-MM-DD
  m = cleaned.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (m) {
    return `${String(parseInt(m[2], 10)).padStart(2, "0")}/${String(parseInt(m[3], 10)).padStart(2, "0")}/${m[1]}`;
  }
  return cleaned;
}

export function parseDateObj(str) {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const mm = parseInt(m[1], 10);
  const dd = parseInt(m[2], 10);
  const yyyy = parseInt(m[3], 10);
  const d = new Date(yyyy, mm - 1, dd);
  if (Number.isNaN(d.getTime())) return null;
  if (d.getFullYear() !== yyyy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
  return d;
}

export function parseUtcDate(str) {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const mm = parseInt(m[1], 10);
  const dd = parseInt(m[2], 10);
  const yyyy = parseInt(m[3], 10);
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (Number.isNaN(d.getTime())) return null;
  if (d.getUTCFullYear() !== yyyy || d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd) return null;
  return d;
}

export function hasCompletedDate(val) {
  const s = String(val ?? "").trim();
  return s !== "" && !isDatePlaceholder(s);
}

export function computeDaysLeft(row, referenceDate = null) {
  if (hasCompletedDate(row.returnedToCm)) return null;
  const due = parseDateObj(row.dueDate);
  if (!due) return null;
  const now = referenceDate instanceof Date ? referenceDate : new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / 86400000);
}

export function formatDaysLeft(days) {
  if (days === null || days === undefined) return "";
  if (days === 0) return "Due Today";
  return `${days} d`;
}

export function computeRowStatus(row, referenceDate = null) {
  if (hasCompletedDate(row.returnedToCm)) return "complete";
  const days = computeDaysLeft(row, referenceDate);
  if (days !== null) {
    if (days < 0) return "overdue";
    if (days <= 3) return "soon";
  }
  if (["In Progress", "With Consultant", "Ready to Return"].includes(row.workStage)) {
    return "progress";
  }
  return "open";
}

export function computeKpis(rows, referenceDate = null) {
  const counts = { total: rows.length, complete: 0, overdue: 0, soon: 0, progress: 0, open: 0 };
  for (const r of rows) {
    counts[computeRowStatus(r, referenceDate)] += 1;
  }
  return counts;
}
