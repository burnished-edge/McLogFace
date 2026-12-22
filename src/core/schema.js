import {
  DISCIPLINES,
  WORK_STAGES,
  BALL_IN_COURT,
  DISPOSITIONS,
  COLOR_SCHEMES,
  DEFAULT_PROJECT_PATHS,
  genRowId,
} from "./config.js";
import { normalizeProjectPalette } from "./palette.js";

// =======================================================================
// 3. JSON Schema Normalization
// =======================================================================
export function normalizeFileEntry(f) {
  if (!f || typeof f !== "object") return { path: "", name: "", folder: "", stage: "", stageCls: "stage-received", order: 0 };
  const filePath = String(f.path ?? f.name ?? "");
  const fallbackName = filePath.split(/[\\/]/).pop() || "";
  return {
    path: filePath,
    name: String(f.name ?? fallbackName),
    folder: String(f.folder ?? ""),
    stage: String(f.stage ?? "Linked File"),
    stageCls: String(f.stageCls ?? "stage-received"),
    order: Number.isFinite(f.order) ? f.order : 0,
  };
}

export function normalizeSubmittalRow(r) {
  return {
    id: r.id || genRowId("sub"),
    submittalNo: String(r.submittalNo ?? ""),
    specSection: String(r.specSection ?? ""),
    rev: String(r.rev ?? ""),
    description: String(r.description ?? ""),
    discipline: DISCIPLINES.includes(r.discipline) ? r.discipline : "Architectural",
    workStage: WORK_STAGES.includes(r.workStage) ? r.workStage : "",
    ballInCourt: BALL_IN_COURT.includes(r.ballInCourt) ? r.ballInCourt : "Architect",
    receivedFromCm: String(r.receivedFromCm ?? ""),
    dueDate: String(r.dueDate ?? ""),
    fwdConsultant: String(r.fwdConsultant ?? ""),
    recdConsultant: String(r.recdConsultant ?? ""),
    returnedToCm: String(r.returnedToCm ?? ""),
    disposition: DISPOSITIONS.includes(r.disposition) ? r.disposition : "",
    remarks: String(r.remarks ?? ""),
    files: Array.isArray(r.files) ? r.files.map(normalizeFileEntry).filter(f => f.path || f.name) : [],
  };
}

export function normalizeRfiRow(r) {
  return {
    id: r.id || genRowId("rfi"),
    rfiNo: String(r.rfiNo ?? ""),
    subject: String(r.subject ?? ""),
    discipline: DISCIPLINES.includes(r.discipline) ? r.discipline : "Architectural",
    workStage: WORK_STAGES.includes(r.workStage) ? r.workStage : "",
    ballInCourt: BALL_IN_COURT.includes(r.ballInCourt) ? r.ballInCourt : "Architect",
    receivedFromCm: String(r.receivedFromCm ?? ""),
    dueDate: String(r.dueDate ?? ""),
    fwdConsultant: String(r.fwdConsultant ?? ""),
    recdConsultant: String(r.recdConsultant ?? ""),
    returnedToCm: String(r.returnedToCm ?? ""),
    remarks: String(r.remarks ?? ""),
    files: Array.isArray(r.files) ? r.files.map(normalizeFileEntry).filter(f => f.path || f.name) : [],
  };
}

export function normalizeLoadedJson(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  const validSchemeIds = COLOR_SCHEMES.map(s => s.id);
  const rawScheme = d.project && typeof d.project.colorScheme === "string" ? d.project.colorScheme : "";
  const resolvedScheme = validSchemeIds.includes(rawScheme) ? rawScheme : "blueprint";
  const rawPaths = d.project && d.project.paths && typeof d.project.paths === "object" ? d.project.paths : {};
  const rawPalette = d.project && d.project.palette ? d.project.palette : null;
  const rawCardMode = d.project && d.project.cardColorMode;
  const rawProfile = d.project && typeof d.project.parserProfile === "string" ? d.project.parserProfile : "auto";
  const validProfiles = ["auto", "procore", "acc", "newforma", "generic"];
  const rawCustomRules = d.project && d.project.customParserRules && typeof d.project.customParserRules === "object"
    ? d.project.customParserRules
    : {};
  const customParserRules = {};
  for (const k of ["submittalNo", "specSection", "rev", "description", "rfiNo", "subject", "receivedFromCm", "dueDate"]) {
    if (typeof rawCustomRules[k] === "string" && rawCustomRules[k].trim()) {
      customParserRules[k] = rawCustomRules[k].trim();
    }
  }

  return {
    _WARNING: "DO NOT DELETE OR MOVE THIS FILE. Shared database for the Submittal & RFI Log HTML application.",
    schemaVersion: 1,
    project: {
      name: (d.project && typeof d.project.name === "string") ? d.project.name : "",
      number: (d.project && typeof d.project.number === "string") ? d.project.number : "",
      colorScheme: resolvedScheme,
      cardColorMode: rawCardMode === "full" ? "full" : "header",
      parserProfile: validProfiles.includes(rawProfile) ? rawProfile : "auto",
      customParserRules,
      palette: normalizeProjectPalette(rawPalette, rawPalette ? "" : rawScheme),
      paths: {
        submittalsRoot: typeof rawPaths.submittalsRoot === "string" && rawPaths.submittalsRoot.trim()
          ? rawPaths.submittalsRoot
          : DEFAULT_PROJECT_PATHS.submittalsRoot,
        rfisRoot: typeof rawPaths.rfisRoot === "string" && rawPaths.rfisRoot.trim()
          ? rawPaths.rfisRoot
          : DEFAULT_PROJECT_PATHS.rfisRoot,
      },
    },
    meta: {
      revision: (d.meta && Number.isFinite(d.meta.revision)) ? d.meta.revision : 1,
      lastSavedAt: (d.meta && d.meta.lastSavedAt) || "",
      lastSavedBy: (d.meta && d.meta.lastSavedBy) || "",
      lock: (d.meta && d.meta.lock) || null,
    },
    submittals: Array.isArray(d.submittals) ? d.submittals.map(normalizeSubmittalRow) : [],
    rfis: Array.isArray(d.rfis) ? d.rfis.map(normalizeRfiRow) : [],
  };
}
