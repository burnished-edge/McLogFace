import { DISCIPLINES, WORK_STAGES, BALL_IN_COURT, DISPOSITIONS, genRowId } from "./config.js";

// =======================================================================
// 3. JSON Schema Normalization
// =======================================================================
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
  };
}

export function normalizeLoadedJson(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  return {
    _WARNING: "DO NOT DELETE OR MOVE THIS FILE. Shared database for the Submittal & RFI Log HTML application.",
    schemaVersion: 1,
    project: {
      name: (d.project && typeof d.project.name === "string") ? d.project.name : "",
      number: (d.project && typeof d.project.number === "string") ? d.project.number : "",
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
