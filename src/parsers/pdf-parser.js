import { genRowId } from "../core/config.js";
import { normalizeDate } from "../core/date-status.js";

// =======================================================================
// 6. Universal PDF Text Extraction & Multi-Platform Cover-Page Parsers
// =======================================================================
export const PARSER_PROFILES = [
  { id: "auto",     label: "Auto-Detect (Universal)" },
  { id: "procore",  label: "Procore" },
  { id: "acc",      label: "Autodesk Build / ACC" },
  { id: "newforma", label: "Newforma / Info Exchange" },
  { id: "generic",  label: "Generic Transmittal / Cover Sheet" },
];

const MONTH_MAP = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

export function parseFlexibleDate(raw) {
  if (!raw) return "";
  const s = String(raw).trim();
  const numeric = normalizeDate(s);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(numeric)) return numeric;

  // "May 17, 2026" or "May 17 2026"
  let m = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/);
  if (m && MONTH_MAP[m[1].toLowerCase()]) {
    return `${MONTH_MAP[m[1].toLowerCase()]}/${String(parseInt(m[2], 10)).padStart(2, "0")}/${m[3]}`;
  }
  // "17 May 2026" or "17-May-2026"
  m = s.match(/\b(\d{1,2})[\s\-]+([A-Za-z]{3,9})\.?[\s\-]+(\d{4})\b/);
  if (m && MONTH_MAP[m[2].toLowerCase()]) {
    return `${MONTH_MAP[m[2].toLowerCase()]}/${String(parseInt(m[1], 10)).padStart(2, "0")}/${m[3]}`;
  }
  return "";
}

const FLEX_DATE_PATTERN = "([0-9]{1,2}[\\/\\-][0-9]{1,2}[\\/\\-][0-9]{2,4}|[0-9]{4}[\\/\\-][0-9]{1,2}[\\/\\-][0-9]{1,2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?\\s+[0-9]{1,2},?\\s+[0-9]{4}|[0-9]{1,2}[\\s\\-]+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?[\\s\\-]+[0-9]{4})";

export function normalizeText(raw) {
  if (!raw) return "";
  return raw
    .replace(/\u01EA/g, "Q")
    .replace(/\u01EB/g, "q")
    .replace(/\u0391/g, "A")
    .replace(/\u00A0/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

export async function extractPageLines(page) {
  const content = await page.getTextContent();
  const items = content.items.filter(it => typeof it.str === "string" && it.str.length > 0);
  if (!items.length) return "";
  const lines = [];
  for (const it of items) {
    const x = it.transform[4];
    const y = it.transform[5];
    const w = it.width || 0;
    let line = lines.find(l => Math.abs(l.y - y) <= 3.5);
    if (!line) {
      line = { y, chunks: [] };
      lines.push(line);
    }
    line.chunks.push({ x, w, str: it.str });
  }
  lines.sort((a, b) => b.y - a.y);
  return normalizeText(lines.map(line => {
    line.chunks.sort((a, b) => a.x - b.x);
    let out = "";
    let prevEnd = null;
    for (const c of line.chunks) {
      if (prevEnd !== null && (c.x - prevEnd) > 2.5 && !out.endsWith(" ") && !c.str.startsWith(" ")) out += " ";
      out += c.str;
      prevEnd = c.x + c.w;
    }
    return out.trim();
  }).filter(Boolean).join("\n"));
}

export async function readFirstTwoPages(file) {
  if (!window.pdfjsLib) throw new Error("PDF.js not loaded.");
  const buf = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
  const pages = [];
  const maxP = Math.min(2, pdf.numPages);
  for (let p = 1; p <= maxP; p++) {
    pages.push(await extractPageLines(await pdf.getPage(p)));
  }
  await pdf.destroy();
  return { page1: pages[0] || "", page2: pages[1] || "" };
}

export function inferDiscipline(text, specSection) {
  const d = (specSection || "").replace(/\s+/g, "");
  if (d.length >= 2) {
    const div = d.slice(0, 2);
    if (div === "28") return "FA";
    if (div === "21") return "FP";
    if (d.startsWith("265")) return "LTG";
    if (["22", "23", "26", "27"].includes(div)) return "MEP";
    if (div === "03") return "STRUCT";
    if (div === "05") return d.startsWith("0540") ? "ARCH" : "STRUCT";
    if (div === "32") return "LAND";
    if (["31", "33"].includes(div)) return "CIV";
    if (["04", "06", "07", "08", "09", "10", "11", "12", "14"].includes(div)) return "ARCH";
  }
  const hay = (text || "").toLowerCase();
  if (/\bfire\s*alarm\b|\b28\s*31\b/.test(hay)) return "FA";
  if (/\bfire\s*(?:protection|suppression)\b|\bsprinkler\b|\bstandpipe\b/.test(hay)) return "FP";
  if (/\blighting\b|\bluminaire\b|\bphotometric\b/.test(hay)) return "LTG";
  if (/\blandscap|\birrigation\b|\bplanting\b/.test(hay)) return "LAND";
  if (/\bsteel\b|\bstructural\b|\bhss\b|\bcolumn|\bs[1-9]\.\d{2}\b/.test(hay)) return "STRUCT";
  if (/\bhvac\b|\bmep\b|\bduct|\bdamper|\bgrille|\bdiffuser|\belectrical|\bconduit|\bplumbing|\btab\b|\bcircuit/.test(hay)) return "MEP";
  if (/\bcivil\b|\bgrading\b|\bstormwater\b|\bsite\s*utility/.test(hay)) return "CIV";
  return "ARCH";
}

export function detectPlatformProfile(page1 = "", page2 = "") {
  const combined = `${page1}\n${page2}`;
  if (/\bprocore\b/i.test(combined) || (/Ball\s+In\s+Court/i.test(combined) && /Submittal\s+Manager|Received\s+From/i.test(combined))) {
    return "procore";
  }
  if (/autodesk\s+(?:build|construction\s+cloud)|bim\s*360/i.test(combined) || (/Spec\s+section/i.test(combined) && /Submittal\s+manager|Item\s+ID/i.test(combined))) {
    return "acc";
  }
  if (/newforma|info\s+exchange/i.test(combined) || /Submittal\s+Number\s*:/i.test(combined)) {
    return "newforma";
  }
  return "generic";
}

export function detectDocType(filename, page1, page2, intakeMode = "auto") {
  if (intakeMode === "submittal") return "submittals";
  if (intakeMode === "rfi") return "rfis";
  const combined = `${page1}\n${page2}`;
  const fname = filename.toLowerCase();
  let subScore = 0;
  let rfiScore = 0;
  if (/Transmittal\s+(?:No\.?|Date)\s*:/i.test(page1)) subScore += 4;
  if (/SUBMITTAL\s*(?:#|No\.?|Number|ID)\s*:/i.test(combined)) subScore += 5;
  if (/SUBMITTAL\s+(?:NAME|TITLE)\s*:/i.test(combined)) subScore += 3;
  if (/Spec(?:ification)?\s+Section\s*:/i.test(combined)) subScore += 2;
  if (/submittal/i.test(fname) || /^\d{6}-\d{3}-\d{3}/.test(fname)) subScore += 3;
  if (/REQUEST\s+FOR\s+INFORMATION/i.test(page1)) rfiScore += 5;
  if (/RFI\s*(?:#|No\.?|Number|ID)\s*:/i.test(combined)) rfiScore += 4;
  if (/^rfi[\s_-]*\d+/i.test(fname)) rfiScore += 3;
  return subScore >= rfiScore ? "submittals" : "rfis";
}

export function cleanFilenameBase(filename) {
  return filename.replace(/\.pdf$/i, "").replace(/[\s_-]*(WORK|REVIEWED|RESPONSE)\s*$/i, "").trim();
}

export function applyCustomRegex(patternStr, text) {
  if (!patternStr || typeof patternStr !== "string" || !text) return "";
  try {
    const rx = new RegExp(patternStr, "i");
    const m = text.match(rx);
    if (!m) return "";
    return String(m[1] !== undefined ? m[1] : m[0]).trim();
  } catch (_) {
    return "";
  }
}

function matchFirst(text, regexList) {
  for (const rx of regexList) {
    const m = text.match(rx);
    if (m && m[1] && m[1].trim()) return m[1].trim();
  }
  return "";
}

function formatSpecSection(raw) {
  if (!raw) return "";
  const digits = raw.replace(/\s+/g, "");
  if (/^\d{6}/.test(digits)) {
    return `${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4)}`;
  }
  return raw.trim();
}

export function parseRfi(filename, page1, page2, options = {}) {
  const customRules = (options && options.customRules) || {};
  const combined = `${page1}\n${page2 || ""}`;
  const fnameClean = cleanFilenameBase(filename);

  let rfiNo = applyCustomRegex(customRules.rfiNo, combined);
  if (!rfiNo) {
    const rawNum = matchFirst(combined, [
      /RFI\s*(?:#|No\.?|Number|ID)\s*[:#]?\s*([A-Z0-9\-]+)/i,
      /Request\s+for\s+Information\s*#\s*([A-Z0-9\-]+)/i,
    ]);
    if (rawNum) {
      rfiNo = /^\d+$/.test(rawNum) ? `RFI ${rawNum.padStart(3, "0")}` : rawNum;
    } else {
      const fnNo = filename.match(/RFI[\s_-]*0*(\d+)/i);
      if (fnNo) rfiNo = `RFI ${fnNo[1].padStart(3, "0")}`;
    }
  } else if (/^\d+$/.test(rfiNo)) {
    rfiNo = `RFI ${rfiNo.padStart(3, "0")}`;
  }

  let receivedFromCm = parseFlexibleDate(applyCustomRegex(customRules.receivedFromCm, combined));
  if (!receivedFromCm) {
    const rawSubDate = matchFirst(combined, [
      new RegExp(`Date\\s+(?:Submitted|Initiated|Created|Opened)\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
      new RegExp(`Created\\s+(?:On|Date)\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
      new RegExp(`Submitted\\s+Date\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
    ]);
    receivedFromCm = parseFlexibleDate(rawSubDate);
  }

  let dueDate = parseFlexibleDate(applyCustomRegex(customRules.dueDate, combined));
  if (!dueDate) {
    const rawDue = matchFirst(combined, [
      new RegExp(`Response\\s+(?:Required|Needed)(?:\\s+By)?\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
      new RegExp(`Due\\s+Date\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
    ]);
    dueDate = parseFlexibleDate(rawDue);
  }

  let subject = applyCustomRegex(customRules.subject, combined);
  if (!subject) {
    const mSubj = combined.match(/(?:Subject|Title)\s*(?:\([^)]*\))?\s*:?\s*(.*)(?:\n([^\n]+))?/i);
    if (mSubj) {
      const s1 = (mSubj[1] || "").trim();
      const s2 = (mSubj[2] || "").trim();
      if (s1 && !/^Question\s*\//i.test(s1)) subject = s1;
      else if (s2 && !/^Question\s*\//i.test(s2)) subject = s2;
    }
  }
  if (!subject) subject = fnameClean.replace(/^RFI[\s_-]*\d+[\s_-]*/i, "").trim();

  let originatedBy = "";
  const mOrig = combined.match(/(?:Originated\s+By|Created\s+By|Initiated\s+By)\s*(?:\([^)]*\))?\s*:?\s*\n?([^\n]+)/i);
  if (mOrig) {
    originatedBy = mOrig[1]
      .replace(/Spec\s+Section\s*\/\s*Drawing\s+Ref\.?\s*:.*$/i, "")
      .replace(/\bCon\s+tractor\b/gi, "Contractor")
      .trim();
  }
  const mRef = combined.match(/Drawing\s+(?:Ref\.?|Number)\s*:\s*([^\n]+)/i);
  const drawRef = mRef ? mRef[1].trim() : "";

  const isUrgent = /[☒☑✔✓]\s*Urgent/i.test(combined) || /Urgent\s*[☒☑✔✓]/i.test(combined) || /treat\s+this\s+RFI\s+as\s+URGENT/i.test(combined) || /Priority\s*:\s*(?:High|Urgent)/i.test(combined);
  const costImpact = /Cost\s+Impact(?:\s+Anticipated)?\??\s*[: ]*(?:[☒☑✔✓]\s*)?Yes/i.test(combined);
  const schedImpact = /Schedule\s+Impact(?:\s+Anticipated)?\??\s*[: ]*(?:[☒☑✔✓]\s*)?Yes/i.test(combined);
  const isWork = /[\s_-]WORK\b/i.test(filename);
  const isResponse = /[\s_-]RESPONSE\b/i.test(filename);

  const remarkParts = [];
  let returnedToCm = "";
  if (isResponse) {
    const rawResp = matchFirst(page2 || page1, [
      new RegExp(`Date\\s+Responded[^\\dA-Za-z\\n]*${FLEX_DATE_PATTERN}`, "i"),
      new RegExp(`Response\\s+Date\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
      new RegExp(`Answered\\s+(?:On|Date)\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
    ]);
    if (rawResp) {
      returnedToCm = parseFlexibleDate(rawResp);
    }
    if (!returnedToCm) {
      remarkParts.push("Needs Return Date");
    }
  }

  if (isUrgent) remarkParts.push("URGENT");
  if (originatedBy) remarkParts.push(`Sub: ${originatedBy}`);
  if (costImpact && schedImpact) remarkParts.push("Cost & Schedule impact");
  else if (costImpact) remarkParts.push("Cost impact");
  else if (schedImpact) remarkParts.push("Schedule impact");

  return {
    id: genRowId("rfi"),
    rfiNo,
    subject,
    discipline: inferDiscipline(`${originatedBy} ${drawRef} ${subject}`, ""),
    workStage: isResponse ? (returnedToCm ? "" : "Ready to Return") : (isWork ? "In Progress" : "Not Started"),
    ballInCourt: isResponse && returnedToCm ? "Closed" : "Architect",
    receivedFromCm,
    dueDate,
    fwdConsultant: "",
    recdConsultant: "",
    returnedToCm,
    remarks: remarkParts.join(" | "),
    files: [
      {
        path: filename,
        name: filename,
        folder: "",
        stage: isResponse ? "Returned to CM" : (isWork ? "Working Folder" : "Imported PDF"),
        stageCls: isResponse ? "stage-returned" : (isWork ? "stage-working" : "stage-received"),
        order: 0,
      },
    ],
  };
}

export function parseSubmittal(filename, page1, page2, options = {}) {
  const customRules = (options && options.customRules) || {};
  const fnameClean = cleanFilenameBase(filename);
  const hasCmCover = /Transmittal\s+Date\s*:/i.test(page1);
  const contractorText = hasCmCover ? (page2 || page1) : `${page1}\n${page2 || ""}`;
  const combined = `${page1}\n${page2 || ""}`;

  let submittalNo = applyCustomRegex(customRules.submittalNo, combined);
  if (!submittalNo) {
    submittalNo = matchFirst(contractorText, [
      /SUBMITTAL\s*(?:#|No\.?|Number|ID)\s*[:#]?\s*([A-Z0-9\-\.]+)/i,
      /Item\s*(?:#|ID|No\.?)\s*[:#]?\s*([A-Z0-9\-\.]+)/i,
    ]);
    if (!submittalNo) {
      const fnNo = filename.match(/^(\d{6}-\d{3}-\d{3}|\d{2}[\s_-]\d{2}[\s_-]\d{2}[\s_-]\d{1,3}(?:[\s_-]\d{1,3})?)/);
      if (fnNo) submittalNo = fnNo[1].replace(/\s+/g, "-");
    }
  }

  let specSection = formatSpecSection(applyCustomRegex(customRules.specSection, combined));
  if (!specSection) {
    const rawSpec = matchFirst(contractorText, [
      /SPEC(?:IFICATION)?\s+SECTION\s*:\s*(\d{2}\s*\d{2}\s*\d{2}(?:\.\d+)?)/i,
      /SPEC(?:IFICATION)?\s*#?\s*:\s*(\d{2}\s*\d{2}\s*\d{2}(?:\.\d+)?)/i,
    ]);
    if (rawSpec) {
      specSection = formatSpecSection(rawSpec);
    } else if (/^\d{6}/.test(submittalNo)) {
      specSection = `${submittalNo.slice(0, 2)} ${submittalNo.slice(2, 4)} ${submittalNo.slice(4, 6)}`;
    }
  }

  let rev = applyCustomRegex(customRules.rev, combined);
  if (!rev) {
    const explicitRev = matchFirst(contractorText, [
      /(?:Revision|Rev\.?)\s*(?:#|No\.?)?\s*:\s*([A-Z0-9]+)/i,
    ]);
    if (explicitRev) {
      rev = explicitRev;
    } else {
      const mRevId = submittalNo.match(/-(\d{2,3})$/);
      if (mRevId) rev = mRevId[1];
      else {
        const mRevTbl = page1.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\s+(\d{3})\b/);
        if (mRevTbl) rev = mRevTbl[1];
      }
    }
  }

  let description = applyCustomRegex(customRules.description, combined);
  if (!description) {
    description = matchFirst(contractorText, [
      /SUBMITTAL\s+(?:NAME|TITLE)\s*:\s*([^\n]+)/i,
      /(?:Title|Subject|Description)\s*:\s*([^\n]+)/i,
    ]);
    if (!description) {
      const mRef = page1.match(/REF\s*:\s*[\d\-]+\s+([^\n]+)/i);
      description = mRef ? mRef[1].trim() : fnameClean.replace(/^\d{6}-\d{3}-\d{3}-submittal-/i, "").trim();
    }
  }

  let receivedFromCm = parseFlexibleDate(applyCustomRegex(customRules.receivedFromCm, combined));
  let gcDateStr = "";
  if (!receivedFromCm) {
    const rawTransDate = matchFirst(page1, [
      new RegExp(`Transmittal\\s+Date\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
    ]);
    const rawGcDate = matchFirst(contractorText, [
      new RegExp(`DATE\\s+SUBMITTED\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
      new RegExp(`(?:Submitted|Received|Created)\\s+(?:Date|On)\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
    ]);
    gcDateStr = parseFlexibleDate(rawGcDate);
    receivedFromCm = parseFlexibleDate(rawTransDate) || gcDateStr;
  }

  let dueDate = parseFlexibleDate(applyCustomRegex(customRules.dueDate, combined));
  if (!dueDate) {
    const rawDue = matchFirst(combined, [
      new RegExp(`RESPONSE\\s+REQUIRED(?:\\s+BY)?\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
      new RegExp(`(?:Final\\s+)?Due\\s+Date\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
      new RegExp(`Required\\s+On\\s+Site\\s*:\\s*${FLEX_DATE_PATTERN}`, "i"),
    ]);
    dueDate = parseFlexibleDate(rawDue);
  }

  const mTransNo = page1.match(/Transmittal\s+No\.?\s*:\s*(\d+)/i);
  const isWork = /[\s_-]WORK\b/i.test(filename);
  const isReviewed = /[\s_-]REVIEWED\b/i.test(filename);

  const remarkParts = [];
  if (isReviewed) remarkParts.push("Needs Return Date");
  if (mTransNo) remarkParts.push(`CM Transmittal #${mTransNo[1]}`);
  const platform = options.detectedProfile || detectPlatformProfile(page1, page2);
  if (platform === "generic") {
    if (!hasCmCover) remarkParts.push("No CM cover sheet (used GC date)");
    else if (gcDateStr) remarkParts.push(`GC submitted ${gcDateStr}`);
  } else if (platform === "procore") {
    remarkParts.push("Imported from Procore PDF");
  } else if (platform === "acc") {
    remarkParts.push("Imported from Autodesk Build PDF");
  } else if (platform === "newforma") {
    remarkParts.push("Imported from Newforma PDF");
  }

  return {
    id: genRowId("sub"),
    submittalNo,
    specSection,
    rev,
    description,
    discipline: inferDiscipline(`${description} ${contractorText.slice(0, 600)}`, specSection),
    workStage: isReviewed ? "Ready to Return" : (isWork ? "In Progress" : "Not Started"),
    ballInCourt: "Architect",
    receivedFromCm,
    dueDate,
    fwdConsultant: "",
    recdConsultant: "",
    returnedToCm: "",
    disposition: isReviewed ? "" : "Pending",
    remarks: remarkParts.join(" | "),
    files: [
      {
        path: filename,
        name: filename,
        folder: "",
        stage: isReviewed ? "Returned to CM" : (isWork ? "Working Folder" : "Imported PDF"),
        stageCls: isReviewed ? "stage-returned" : (isWork ? "stage-working" : "stage-received"),
        order: 0,
      },
    ],
  };
}

export function parseWithProfile(filename, page1, page2, { intakeMode = "auto", profile = "auto", customRules = {} } = {}) {
  const detectedProfile = profile && profile !== "auto" ? profile : detectPlatformProfile(page1, page2);
  const target = detectDocType(filename, page1, page2, intakeMode);
  const opts = { detectedProfile, customRules };
  const parsed = target === "submittals"
    ? parseSubmittal(filename, page1, page2, opts)
    : parseRfi(filename, page1, page2, opts);
  return { target, detectedProfile, parsed };
}
