import { genRowId, DATE_KEYS } from "./config.js";
import { parseFlexibleDate, inferDiscipline } from "../parsers/pdf-parser.js";

// =======================================================================
// CSV / Excel TSV Paste Importer (Zero-Dependency, RFC-4180 Compliant)
// =======================================================================
export function detectDelimiter(text) {
  const firstLines = String(text || "").split(/\r?\n/).slice(0, 5).filter(l => l.trim());
  let tabCount = 0;
  let commaCount = 0;
  for (const line of firstLines) {
    tabCount += (line.match(/\t/g) || []).length;
    commaCount += (line.match(/,/g) || []).length;
  }
  return tabCount >= commaCount && tabCount > 0 ? "\t" : ",";
}

export function parseDelimitedText(text, forcedDelimiter = null) {
  const src = String(text || "").replace(/^\uFEFF/, "");
  if (!src.trim()) return { headers: [], rows: [], delimiter: "," };
  const delim = forcedDelimiter || detectDelimiter(src);

  const records = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field.trim());
      records.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field.trim());
      records.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    records.push(row);
  }

  const nonEmpty = records.filter(r => r.some(cell => cell !== ""));
  if (!nonEmpty.length) return { headers: [], rows: [], delimiter: delim };

  const headers = nonEmpty[0].map((h, idx) => h || `Column ${idx + 1}`);
  const rows = nonEmpty.slice(1);
  return { headers, rows, delimiter: delim };
}

const HEADER_MATCHERS = {
  submittalNo:    [/submittal\s*(?:#|no\.?|num|id)/i, /^item\s*(?:#|no\.?|id)$/i, /^number$/i, /^#$/i],
  rfiNo:          [/rfi\s*(?:#|no\.?|num|id)/i, /^item\s*(?:#|no\.?|id)$/i, /^number$/i, /^#$/i],
  specSection:    [/spec(?:ification)?(?:\s*section|\s*#)?/i, /^csi/i],
  rev:            [/^rev(?:ision)?\.?$/i, /rev\s*(?:#|no\.?)/i],
  description:    [/description/i, /^title$/i, /submittal\s*(?:name|title)/i, /^name$/i, /^subject$/i],
  subject:        [/subject/i, /description/i, /^title$/i, /question/i],
  discipline:     [/discipline/i, /^trade$/i, /category/i],
  workStage:      [/work\s*stage/i, /^stage$/i, /^status$/i, /review\s*status/i],
  ballInCourt:    [/ball\s*in\s*court/i, /^bic$/i, /assignee/i, /responsible/i, /holder/i],
  receivedFromCm: [/rec(?:eived|'d)(?:\s*from\s*cm)?/i, /date\s*submitted/i, /submitted\s*date/i, /created/i, /date\s*in/i],
  dueDate:        [/due\s*date/i, /required\s*(?:by|date)/i, /response\s*due/i],
  fwdConsultant:  [/fwd/i, /sent\s*to\s*consultant/i, /forwarded/i],
  recdConsultant: [/rec(?:eived|'d)\s*(?:from\s*)?consultant/i, /consultant\s*return/i],
  returnedToCm:   [/return(?:ed)?(?:\s*to\s*cm)?/i, /closed\s*date/i, /date\s*responded/i, /date\s*out/i],
  disposition:    [/disposition/i, /action\s*taken/i, /approval/i],
  remarks:        [/remark/i, /note/i, /comment/i],
};

export function autoMapHeaders(headers, targetTab = "submittals") {
  const allowedKeys = targetTab === "submittals"
    ? ["submittalNo", "specSection", "rev", "description", "discipline", "workStage", "ballInCourt", "receivedFromCm", "dueDate", "fwdConsultant", "recdConsultant", "returnedToCm", "disposition", "remarks"]
    : ["rfiNo", "subject", "discipline", "workStage", "ballInCourt", "receivedFromCm", "dueDate", "fwdConsultant", "recdConsultant", "returnedToCm", "remarks"];

  const mapping = {};
  const usedTargets = new Set();

  headers.forEach((h, idx) => {
    const clean = String(h || "").trim();
    if (!clean) {
      mapping[idx] = "";
      return;
    }
    let matched = "";
    for (const key of allowedKeys) {
      if (usedTargets.has(key)) continue;
      const patterns = HEADER_MATCHERS[key] || [];
      if (patterns.some(rx => rx.test(clean))) {
        matched = key;
        usedTargets.add(key);
        break;
      }
    }
    mapping[idx] = matched;
  });

  return mapping;
}

export function buildRowsFromDelimited(rawRows, mapping, targetTab = "submittals") {
  const isSub = targetTab === "submittals";
  const out = [];

  for (const cells of rawRows) {
    if (!Array.isArray(cells) || !cells.some(c => String(c || "").trim() !== "")) continue;
    const base = isSub
      ? {
          id: genRowId("sub"),
          submittalNo: "",
          specSection: "",
          rev: "",
          description: "",
          discipline: "",
          workStage: "",
          ballInCourt: "",
          receivedFromCm: "",
          dueDate: "",
          fwdConsultant: "",
          recdConsultant: "",
          returnedToCm: "",
          disposition: "",
          remarks: "",
          files: [],
        }
      : {
          id: genRowId("rfi"),
          rfiNo: "",
          subject: "",
          discipline: "",
          workStage: "",
          ballInCourt: "",
          receivedFromCm: "",
          dueDate: "",
          fwdConsultant: "",
          recdConsultant: "",
          returnedToCm: "",
          remarks: "",
          files: [],
        };

    for (const [colIdxStr, targetKey] of Object.entries(mapping || {})) {
      if (!targetKey || !(targetKey in base)) continue;
      const rawVal = String(cells[parseInt(colIdxStr, 10)] ?? "").trim();
      if (!rawVal) continue;
      if (DATE_KEYS.includes(targetKey)) {
        base[targetKey] = parseFlexibleDate(rawVal) || rawVal;
      } else {
        base[targetKey] = rawVal;
      }
    }

    const primaryId = isSub ? base.submittalNo : base.rfiNo;
    const primaryDesc = isSub ? base.description : base.subject;
    if (!primaryId && !primaryDesc) continue;

    if (!base.discipline) {
      base.discipline = inferDiscipline(primaryDesc, isSub ? base.specSection : "");
    }
    if (!base.ballInCourt) {
      base.ballInCourt = base.returnedToCm ? "Closed" : "Architect";
    }
    if (!base.workStage && !base.returnedToCm) {
      base.workStage = "Not Started";
    }
    if (isSub && !base.disposition && !base.returnedToCm) {
      base.disposition = "Pending";
    }
    out.push(base);
  }

  return out;
}
