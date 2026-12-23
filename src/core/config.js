// =======================================================================
// 1. Instance Seed, Constants & General Helpers
// =======================================================================
export const APP_CONFIG = {
  instanceId: "blank-project-template",
  isPrefilled: false,
  isDemo: false,
  demoDataUrl: "",
};

export const COLOR_SCHEMES = [
  { id: "graphite",   label: "Studio Graphite",     swatch: "#18181B", desc: "Warm stone paper with monochrome charcoal accents" },
  { id: "blueprint",  label: "Architectural Steel", swatch: "#1E3A5F", desc: "Cool neutral canvas with drafting steel-blue accents" },
  { id: "terracotta", label: "Studio Terracotta",   swatch: "#9A3412", desc: "Warm sand paper with architectural terracotta accents" },
  { id: "forest",     label: "Sage & Pine",         swatch: "#1B4332", desc: "Crisp alabaster paper with deep pine accents" },
  { id: "slate",      label: "Drafting Indigo",     swatch: "#312E81", desc: "Cool drafting vellum with restrained slate-indigo accents" },
];

export const DEFAULT_PROJECT_PATHS = {
  submittalsRoot: "./Submittals/",
  rfisRoot: "./RFIs/",
};

export const SEED_DATA = {
  _WARNING: "DO NOT DELETE OR MOVE THIS FILE. Shared database for the Submittal & RFI Log HTML application.",
  schemaVersion: 1,
  project: {
    name: "",
    number: "",
    colorScheme: "blueprint",
    paths: { ...DEFAULT_PROJECT_PATHS },
  },
  meta: {
    revision: 1,
    lastSavedAt: "",
    lastSavedBy: "",
    lock: null,
  },
  submittals: [],
  rfis: [],
};

export const DISCIPLINES = ["ARCH", "STRUCT", "MEP", "LTG", "CIV", "LAND", "FA", "FP", "OTHER"];
export const WORK_STAGES = ["", "Not Started", "In Progress", "Ready to Return", "On Hold"];
export const BALL_IN_COURT = ["Architect", "Consultant", "CM", "Owner", "Closed"];
export const DISPOSITIONS = ["", "Pending", "No Exceptions Taken", "Make Corrections Noted", "Revise & Resubmit", "Rejected", "For Record Only"];

export const DEFAULT_PROJECT_LISTS = {
  disciplines: [...DISCIPLINES],
  workStages: WORK_STAGES.filter(Boolean),
  ballInCourt: [...BALL_IN_COURT],
  dispositions: DISPOSITIONS.filter(Boolean),
};

export const LOCK_STALE_SECONDS = 60;
export const HEARTBEAT_MS = 15000;
export const READONLY_POLL_MS = 10000;

export const DATE_KEYS = ["receivedFromCm", "dueDate", "fwdConsultant", "recdConsultant", "returnedToCm"];

export const SUBMITTAL_COLUMNS = [
  { key: "submittalNo",    label: "Submittal #",       width: "148px", type: "text",     mono: true },
  { key: "specSection",    label: "Spec Section",      width: "90px",  type: "text",     mono: true },
  { key: "rev",            label: "Rev",               width: "56px",  type: "text",     mono: true },
  { key: "description",    label: "Description",       width: "250px", type: "textarea", alignLeft: true },
  { key: "discipline",     label: "Disc.",             width: "82px",  type: "select",   options: DISCIPLINES },
  { key: "workStage",      label: "Work Stage",        width: "118px", type: "select",   options: WORK_STAGES },
  { key: "ballInCourt",    label: "Ball in Court",     width: "110px", type: "select",   options: BALL_IN_COURT },
  { key: "receivedFromCm", label: "Rec'd from CM",     width: "98px",  type: "date",     mono: true },
  { key: "dueDate",        label: "Due Date",          width: "98px",  type: "date",     mono: true },
  { key: "daysLeft",       label: "Days Left",         width: "98px",  type: "computed" },
  { key: "fwdConsultant",  label: "Fwd to Consultant", width: "98px",  type: "date",     mono: true },
  { key: "recdConsultant", label: "Rec'd Consultant",  width: "98px",  type: "date",     mono: true },
  { key: "returnedToCm",   label: "Returned to CM",    width: "98px",  type: "date",     mono: true },
  { key: "disposition",    label: "Disposition",       width: "154px", type: "select",   options: DISPOSITIONS },
  { key: "remarks",        label: "Remarks",           width: "260px", type: "textarea", alignLeft: true, flex: true },
];

export const RFI_COLUMNS = [
  { key: "rfiNo",          label: "RFI #",                 width: "108px", type: "text",     mono: true },
  { key: "subject",        label: "Subject / Description", width: "270px", type: "textarea", alignLeft: true },
  { key: "discipline",     label: "Disc.",                 width: "82px",  type: "select",   options: DISCIPLINES },
  { key: "workStage",      label: "Work Stage",            width: "118px", type: "select",   options: WORK_STAGES },
  { key: "ballInCourt",    label: "Ball in Court",         width: "110px", type: "select",   options: BALL_IN_COURT },
  { key: "receivedFromCm", label: "Rec'd from CM",         width: "98px",  type: "date",     mono: true },
  { key: "dueDate",        label: "Due Date",              width: "98px",  type: "date",     mono: true },
  { key: "daysLeft",       label: "Days Left",             width: "98px",  type: "computed" },
  { key: "fwdConsultant",  label: "Fwd to Consultant",     width: "98px",  type: "date",     mono: true },
  { key: "recdConsultant", label: "Rec'd Consultant",      width: "98px",  type: "date",     mono: true },
  { key: "returnedToCm",   label: "Returned to CM",        width: "98px",  type: "date",     mono: true },
  { key: "remarks",        label: "Remarks",               width: "300px", type: "textarea", alignLeft: true, flex: true },
];

export const STATUS_COLORS = {
  complete: { bg: [220, 252, 231], text: [20, 83, 45],  hexBg: "FFDCFCE7", hexText: "FF14532D" },
  overdue:  { bg: [254, 226, 226], text: [127, 29, 29], hexBg: "FFFEE2E2", hexText: "FF7F1D1D" },
  soon:     { bg: [254, 243, 199], text: [120, 53, 15], hexBg: "FFFEF3C7", hexText: "FF78350F" },
  progress: { bg: [219, 234, 254], text: [30, 58, 138], hexBg: "FFDBEAFE", hexText: "FF1E3A8A" },
  open:     { bg: [241, 245, 249], text: [30, 41, 59],  hexBg: "FFF1F5F9", hexText: "FF1E293B" },
};

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function genRowId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function slugify(str) {
  return (str || "Project_Log").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "Project_Log";
}

export function timestampForFile(d = new Date()) {
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export function formatAgo(iso) {
  const ts = Date.parse(iso || "");
  if (Number.isNaN(ts)) return "unknown time";
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  return `${hr}h ago`;
}

export function formatClock(date = new Date()) {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
