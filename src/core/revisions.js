import { genRowId } from "./config.js";
import { formatTodayDate } from "./date-status.js";

// =======================================================================
// Submittal Revision Chain & Resubmittal Engine (Pure / Unit-Testable)
// =======================================================================
export function getSubmittalBaseKey(row) {
  const num = String((row && row.submittalNo) || "").trim();
  if (!num) return "";
  // Standard CSI-style 099100-001-000 -> 099100-001
  const dashRev = num.match(/^(.+?)-(\d{1,3}|[A-Za-z])$/);
  if (dashRev && dashRev[1].includes("-")) {
    return dashRev[1].toUpperCase();
  }
  // Suffix like "099100-001 R1" or "099100-001 Rev 2"
  const revWord = num.match(/^(.+?)[\s._-]+(?:rev\.?|r)\s*(\d+|[A-Za-z])$/i);
  if (revWord) {
    return revWord[1].trim().toUpperCase();
  }
  return num.toUpperCase();
}

export function incrementRevString(revStr) {
  const clean = String(revStr ?? "").trim();
  if (!clean) return "001";
  if (/^\d+$/.test(clean)) {
    const width = Math.max(clean.length, 1);
    return String(parseInt(clean, 10) + 1).padStart(width, "0");
  }
  if (/^[A-Za-z]$/.test(clean)) {
    const code = clean.toUpperCase().charCodeAt(0);
    return code < 90 ? String.fromCharCode(code + 1) : `${clean.toUpperCase()}1`;
  }
  const tailNum = clean.match(/^(.*?)(\d+)$/);
  if (tailNum) {
    const width = tailNum[2].length;
    return `${tailNum[1]}${String(parseInt(tailNum[2], 10) + 1).padStart(width, "0")}`;
  }
  return `${clean}.1`;
}

export function getRevisionChain(row, allRows) {
  const base = getSubmittalBaseKey(row);
  if (!base || !Array.isArray(allRows)) return [];
  return allRows
    .filter(r => getSubmittalBaseKey(r) === base)
    .sort((a, b) =>
      String(a.rev || "").localeCompare(String(b.rev || ""), undefined, { numeric: true, sensitivity: "base" })
    );
}

export function computeNextRevision(sourceRow, allRows = []) {
  const chain = getRevisionChain(sourceRow, allRows);
  const existingRevs = new Set(chain.map(r => String(r.rev || "").trim().toUpperCase()));
  let seedRev = String(sourceRow.rev || "").trim();

  // If chain has higher revs, advance from the highest numeric rev in chain
  if (chain.length > 0) {
    const lastRev = String(chain[chain.length - 1].rev || "").trim();
    if (lastRev) seedRev = lastRev;
  }

  let nextRev = incrementRevString(seedRev);
  let guard = 0;
  while (existingRevs.has(nextRev.toUpperCase()) && guard < 100) {
    nextRev = incrementRevString(nextRev);
    guard++;
  }

  const rawNum = String(sourceRow.submittalNo || "").trim();
  let nextSubmittalNo = rawNum;
  if (rawNum) {
    const dashRev = rawNum.match(/^(.+?)-(\d{1,3}|[A-Za-z])$/);
    if (dashRev && dashRev[1].includes("-")) {
      nextSubmittalNo = `${dashRev[1]}-${nextRev}`;
    } else {
      const revWord = rawNum.match(/^(.+?)([\s._-]+(?:rev\.?|r)\s*)(\d+|[A-Za-z])$/i);
      if (revWord) {
        nextSubmittalNo = `${revWord[1]}${revWord[2]}${nextRev}`;
      } else {
        nextSubmittalNo = `${rawNum}-${nextRev}`;
      }
    }
  }

  return { nextRev, nextSubmittalNo };
}

export function createResubmissionRow(sourceRow, allRows = [], { closeSuperseded = true, referenceDate = null } = {}) {
  const todayStr = formatTodayDate(referenceDate instanceof Date ? referenceDate : new Date());
  const { nextRev, nextSubmittalNo } = computeNextRevision(sourceRow, allRows);
  const prevRevLabel = sourceRow.rev ? `Rev ${sourceRow.rev}` : "prior revision";

  const newRow = {
    id: genRowId("sub"),
    submittalNo: nextSubmittalNo,
    specSection: sourceRow.specSection || "",
    rev: nextRev,
    description: sourceRow.description || "",
    discipline: sourceRow.discipline || "Architectural",
    workStage: "Not Started",
    ballInCourt: "Architect",
    receivedFromCm: todayStr,
    dueDate: "",
    fwdConsultant: "",
    recdConsultant: "",
    returnedToCm: "",
    disposition: "Pending",
    remarks: `Resubmittal of ${prevRevLabel}`,
    files: [],
  };

  if (closeSuperseded && sourceRow) {
    sourceRow.ballInCourt = "Closed";
    if (!sourceRow.returnedToCm || !String(sourceRow.returnedToCm).trim()) {
      sourceRow.returnedToCm = todayStr;
    }
    const note = `Superseded by Rev ${nextRev}`;
    if (!String(sourceRow.remarks || "").includes(note)) {
      sourceRow.remarks = sourceRow.remarks ? `${sourceRow.remarks} | ${note}` : note;
    }
  }

  return newRow;
}
