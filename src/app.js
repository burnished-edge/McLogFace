// =======================================================================
// 9. Runtime State, Granular Colors, Excel Filters, Bulk Edit & Startup
// =======================================================================
const sessionId = (crypto.randomUUID
  ? crypto.randomUUID()
  : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
const storageScope = `${APP_CONFIG.instanceId}::${location.pathname || "local"}`;
const hasFsApi = typeof window.showOpenFilePicker === "function" && typeof window.showSaveFilePicker === "function";
const isUncFileOrigin = location.protocol === "file:" && Boolean(location.hostname);
const supportsFieldSizing = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content");

let projectConfig = readProjectConfigFromDocument(document, window.MCLOGFACE_PROJECT_CONFIG);
let targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);
let pristineHtmlSnapshot = "";

function copyTextSilentSync(text) {
  const val = String(text || "");
  if (!val) return false;
  let copied = false;
  try {
    const ta = document.createElement("textarea");
    ta.value = val;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.left = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, val.length);
    copied = Boolean(document.execCommand && document.execCommand("copy"));
    document.body.removeChild(ta);
  } catch (_) {
    copied = false;
  }
  if (!copied && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(val).catch(() => {});
    return true;
  }
  return copied;
}

function safeJsonLocalGet(key, fallback) {
  try {
    const raw = safeLocalGet(key, "");
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function persistLastProjectName(name) {
  const clean = String(name || "").trim();
  state.lastProjectName = clean;
  safeLocalSet(`log_last_project_name::${storageScope}`, clean);
}

function loadSavedActiveStatuses() {
  const saved = safeJsonLocalGet("log_active_statuses", null);
  if (Array.isArray(saved)) {
    const valid = saved.filter(k => ALL_STATUS_KEYS.includes(k));
    return new Set(valid);
  }
  return new Set(ALL_STATUS_KEYS);
}

const state = {
  data: normalizeLoadedJson(deepClone(SEED_DATA)),
  activeTab: "submittals", // "submittals" | "rfis"
  intakeMode: "auto",      // "auto" | "submittal" | "rfi"
  activeStatuses: loadSavedActiveStatuses(), // Persisted positive multi-select status filter
  search: "",
  columnFilters: {},       // { [colKey]: Set<string> }
  sort: { key: null, dir: 1 },

  // Local device preferences (localStorage)
  themeMode: safeLocalGet("log_theme_mode", "light") === "dark" ? "dark" : "light",
  rowStyle: safeLocalGet("log_row_style", "clean") === "classic" ? "classic" : "clean",
  density: safeLocalGet("log_table_density", "comfortable") === "compact" ? "compact" : "comfortable",
  viewMode: safeLocalGet("log_view_mode", "table") === "cards" ? "cards" : "table",
  reviewBeforeImport: safeLocalGet("log_pdf_review_before_import", "1") !== "0",
  hiddenCols: safeJsonLocalGet("log_hidden_cols_v1", { submittals: [], rfis: [] }),
  colWidths: safeJsonLocalGet("log_col_widths_v1", { submittals: {}, rfis: {} }),
  subfoldersExpanded: false,
  editingCardId: null,

  // Excel-style multi-cell & multi-row bulk selection state
  selectedRowIds: new Set(),
  lastRowCheckIndex: null,
  selectedCells: new Map(), // key: `${rowId}::${colKey}` -> { rowId, colKey, rowIndex, colIndex }
  selectionAnchor: null,    // { rowId, colKey, rowIndex, colIndex }
  isDraggingCells: false,
  dragMoved: false,

  // Active Excel column filter popover state
  activeFilterCol: null,
  draftFilterSet: null,

  // Connection & Lock state
  userName: "",
  fileHandle: null,
  storedFileHandle: null,
  fileName: "",
  lastProjectName: safeLocalGet(`log_last_project_name::${storageScope}`, ""),
  mode: "disconnected", // "disconnected" | "reconnect_ready" | "preview" | "editing" | "readonly" | "conflict"
  readOnlyReason: "",   // "" | "locked" | "user_requested" | "write_denied" | "write_failed" | "unc_context"
  lastPermissionError: "",
  lastSyncedRevision: null,
  hasPendingChanges: false,
  dirtySinceBackup: false,
  lastSavedLabel: "",

  // Folder link scanner handles (IndexedDB)
  subDirHandle: null,
  storedSubDirHandle: null,
  rfiDirHandle: null,
  storedRfiDirHandle: null,
  lastScanSummary: "",

  // Backup state
  backupDirHandle: null,
  storedBackupDirHandle: null,
  backupSchedule: safeLocalGet("log_backup_schedule", "15"),
  lastBackupLabel: "",
  backupCount: 0,

  rawTextCache: {},
};

let saveTimer = null;
let heartbeatTimer = null;
let pollTimer = null;
let backupTimer = null;
let writeQueue = Promise.resolve();
let toastTimer = null;
let connectModalEditIdentity = false;
let dragDepth = 0;

// =======================================================================
// Global Multi-Step Undo / Redo Stack (25-Step In-Memory History)
// =======================================================================
const MAX_HISTORY_STEPS = 25;
const undoStack = [];
const redoStack = [];

function clearHistoryStacks() {
  undoStack.length = 0;
  redoStack.length = 0;
  pendingCellSnapshot = null;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  const undoBtn = document.getElementById("undoBtn");
  const redoBtn = document.getElementById("redoBtn");
  const canEdit = state.mode === "editing";
  if (undoBtn) {
    undoBtn.disabled = !canEdit || undoStack.length === 0;
    undoBtn.setAttribute(
      "data-tooltip",
      undoStack.length ? `Undo: ${undoStack[undoStack.length - 1].label} (Ctrl+Z)` : "Nothing to undo (Ctrl+Z)"
    );
  }
  if (redoBtn) {
    redoBtn.disabled = !canEdit || redoStack.length === 0;
    redoBtn.setAttribute(
      "data-tooltip",
      redoStack.length ? `Redo: ${redoStack[redoStack.length - 1].label} (Ctrl+Y)` : "Nothing to redo (Ctrl+Y)"
    );
  }
}

function pushUndoSnapshot(label) {
  if (state.mode !== "editing") return;
  undoStack.push({
    label: label || "Edit",
    submittals: deepClone(state.data.submittals),
    rfis: deepClone(state.data.rfis),
  });
  if (undoStack.length > MAX_HISTORY_STEPS) undoStack.shift();
  redoStack.length = 0;
  updateHistoryButtons();
}

let pendingCellSnapshot = null;

function capturePendingCellSnapshot(el, label) {
  if (state.mode !== "editing" || !el) return;
  pendingCellSnapshot = {
    el,
    label: label || "Edit Cell",
    committed: false,
    submittals: deepClone(state.data.submittals),
    rfis: deepClone(state.data.rfis),
  };
}

function commitPendingCellSnapshot(el, fallbackLabel) {
  if (state.mode !== "editing") return;
  if (pendingCellSnapshot && pendingCellSnapshot.el === el) {
    if (pendingCellSnapshot.committed) return;
    pendingCellSnapshot.committed = true;
    undoStack.push({
      label: pendingCellSnapshot.label,
      submittals: pendingCellSnapshot.submittals,
      rfis: pendingCellSnapshot.rfis,
    });
    if (undoStack.length > MAX_HISTORY_STEPS) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  } else {
    pushUndoSnapshot(fallbackLabel || "Edit Cell");
  }
}

function clearPendingCellSnapshot(el) {
  if (pendingCellSnapshot && (!el || pendingCellSnapshot.el === el)) {
    pendingCellSnapshot = null;
  }
}

function performUndo() {
  if (state.mode !== "editing" || undoStack.length === 0) return;
  const entry = undoStack.pop();
  redoStack.push({
    label: entry.label,
    submittals: deepClone(state.data.submittals),
    rfis: deepClone(state.data.rfis),
  });
  state.data.submittals = entry.submittals;
  state.data.rfis = entry.rfis;
  clearBulkSelection();
  updateHistoryButtons();
  renderTableOnly();
  scheduleAutoSave();
  showToast(`Undid: ${entry.label}`);
}

function performRedo() {
  if (state.mode !== "editing" || redoStack.length === 0) return;
  const entry = redoStack.pop();
  undoStack.push({
    label: entry.label,
    submittals: deepClone(state.data.submittals),
    rfis: deepClone(state.data.rfis),
  });
  state.data.submittals = entry.submittals;
  state.data.rfis = entry.rfis;
  clearBulkSelection();
  updateHistoryButtons();
  renderTableOnly();
  scheduleAutoSave();
  showToast(`Redid: ${entry.label}`);
}

function getProjectLists() {
  if (!state.data.project.lists || typeof state.data.project.lists !== "object") {
    state.data.project.lists = normalizeProjectLists(null);
  }
  return state.data.project.lists;
}

function getColumnOptions(col, currentVal = "") {
  const lists = getProjectLists();
  let opts;
  if (col.key === "discipline") opts = [...lists.disciplines];
  else if (col.key === "workStage") opts = ["", ...lists.workStages];
  else if (col.key === "ballInCourt") opts = [...lists.ballInCourt];
  else if (col.key === "disposition") opts = ["", ...lists.dispositions];
  else opts = Array.isArray(col.options) ? [...col.options] : [];
  if (currentVal && !opts.includes(currentVal)) opts.push(currentVal);
  return opts;
}

// BroadcastChannel multi-tab lock presence guard
let presenceChannel = null;
const pendingPresenceReplies = new Map();

function initPresenceChannel() {
  if (typeof window.BroadcastChannel !== "function") return;
  try {
    presenceChannel = new BroadcastChannel("mclogface_lock_presence");
    presenceChannel.onmessage = event => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "who_has_lock" && msg.requestId) {
        if (
          state.mode === "editing" &&
          state.fileName &&
          state.fileName === msg.fileName &&
          msg.senderSessionId !== sessionId
        ) {
          presenceChannel.postMessage({
            type: "i_have_lock",
            requestId: msg.requestId,
            fileName: state.fileName,
            userName: state.userName,
            senderSessionId: sessionId,
          });
        }
      } else if (msg.type === "i_have_lock" && msg.requestId) {
        const resolver = pendingPresenceReplies.get(msg.requestId);
        if (resolver) resolver(msg);
      }
    };
  } catch (_) {
    presenceChannel = null;
  }
}

function checkSameUserOtherTabActive(fileName, userName) {
  if (!presenceChannel || !fileName || !userName) return Promise.resolve(false);
  const requestId = `${sessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      pendingPresenceReplies.delete(requestId);
      resolve(false);
    }, 180);

    pendingPresenceReplies.set(requestId, reply => {
      if (
        reply.fileName === fileName &&
        String(reply.userName || "").trim().toLowerCase() === String(userName).trim().toLowerCase()
      ) {
        clearTimeout(timer);
        pendingPresenceReplies.delete(requestId);
        resolve(true);
      }
    });

    try {
      presenceChannel.postMessage({
        type: "who_has_lock",
        requestId,
        fileName,
        senderSessionId: sessionId,
      });
    } catch (_) {
      clearTimeout(timer);
      pendingPresenceReplies.delete(requestId);
      resolve(false);
    }
  });
}

// =======================================================================
// Floating Viewport-Clamped Tooltip Engine
// =======================================================================
const floatingTooltipEl = document.getElementById("floatingTooltip");
let tooltipShowTimer = null;
let tooltipTarget = null;

function showFloatingTooltip(el) {
  const text = el && el.getAttribute("data-tooltip");
  if (!text) return;
  tooltipTarget = el;
  floatingTooltipEl.textContent = text;
  floatingTooltipEl.setAttribute("aria-hidden", "false");

  const rect = el.getBoundingClientRect();
  floatingTooltipEl.style.left = "0px";
  floatingTooltipEl.style.top = "0px";
  floatingTooltipEl.classList.add("visible");

  const tipRect = floatingTooltipEl.getBoundingClientRect();
  const margin = 8;
  let left = rect.left + (rect.width - tipRect.width) / 2;
  left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, left));

  let top = rect.top - tipRect.height - 8;
  if (top < margin) {
    top = rect.bottom + 8;
  }
  top = Math.max(margin, Math.min(window.innerHeight - tipRect.height - margin, top));

  floatingTooltipEl.style.left = `${Math.round(left)}px`;
  floatingTooltipEl.style.top = `${Math.round(top)}px`;
}

function hideFloatingTooltip() {
  clearTimeout(tooltipShowTimer);
  tooltipTarget = null;
  floatingTooltipEl.classList.remove("visible");
  floatingTooltipEl.setAttribute("aria-hidden", "true");
}

document.addEventListener("mouseover", e => {
  const el = e.target && e.target.closest ? e.target.closest("[data-tooltip]") : null;
  if (!el) {
    if (tooltipTarget) hideFloatingTooltip();
    return;
  }
  if (el === tooltipTarget) return;
  clearTimeout(tooltipShowTimer);
  tooltipShowTimer = setTimeout(() => showFloatingTooltip(el), 220);
});
document.addEventListener("mouseout", e => {
  if (!tooltipTarget) return;
  const related = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest("[data-tooltip]") : null;
  if (related !== tooltipTarget) hideFloatingTooltip();
});
document.addEventListener("focusin", e => {
  const el = e.target && e.target.closest ? e.target.closest("[data-tooltip]") : null;
  if (el) showFloatingTooltip(el);
});
document.addEventListener("focusout", hideFloatingTooltip);
window.addEventListener("scroll", hideFloatingTooltip, true);

// =======================================================================
// Granular Color Palette, Theme & Project Paths Helpers
// =======================================================================
function getProjectPaths() {
  if (!state.data.project.paths || typeof state.data.project.paths !== "object") {
    state.data.project.paths = { ...DEFAULT_PROJECT_PATHS };
  }
  return state.data.project.paths;
}

function getActiveModePalette() {
  if (!state.data.project.palette) {
    state.data.project.palette = normalizeProjectPalette(null);
  }
  return state.data.project.palette[state.themeMode];
}

function applyThemeAndPalette() {
  const root = document.documentElement;
  root.dataset.theme = state.themeMode;
  const pal = getActiveModePalette();
  const [pr, pg, pb] = hexToRgb(pal.primary);
  const headerIsLight = relativeLuminance(pal.headerBg) > 0.45;

  root.style.setProperty("--accent", pal.primary);
  root.style.setProperty("--accent-ink", pickReadableInk(pal.primary));
  root.style.setProperty("--accent-tint", `rgba(${pr}, ${pg}, ${pb}, ${state.themeMode === "dark" ? 0.22 : 0.12})`);
  root.style.setProperty("--focus-ring", `rgba(${pr}, ${pg}, ${pb}, 0.30)`);

  root.style.setProperty("--header-bg", pal.headerBg);
  root.style.setProperty("--header-text", pal.headerText);
  root.style.setProperty("--header-sub", headerIsLight ? "rgba(15, 23, 42, 0.72)" : "rgba(255, 255, 255, 0.8)");
  root.style.setProperty("--header-control-bg", headerIsLight ? "rgba(15, 23, 42, 0.08)" : "rgba(255, 255, 255, 0.13)");
  root.style.setProperty("--header-control-border", headerIsLight ? "rgba(15, 23, 42, 0.22)" : "rgba(255, 255, 255, 0.28)");

  root.style.setProperty("--table-header-bg", pal.tableHeaderBg);
  root.style.setProperty("--table-header-text", pal.tableHeaderText);

  root.style.setProperty("--bg-canvas", pal.canvasBg);
  root.style.setProperty("--bg-surface", pal.surfaceBg);
  root.style.setProperty("--bg-elevated", pal.surfaceBg);
  root.style.setProperty("--border-strong", pal.borderColor);
  root.style.setProperty("--ink-primary", pal.textPrimary);
  root.style.setProperty("--ink-muted", pal.textMuted);

  root.style.setProperty("--st-complete-bg", pal.statusCompleteBg);
  root.style.setProperty("--st-complete-ink", pal.statusCompleteInk);
  root.style.setProperty("--st-overdue-bg", pal.statusOverdueBg);
  root.style.setProperty("--st-overdue-ink", pal.statusOverdueInk);
  root.style.setProperty("--st-soon-bg", pal.statusSoonBg);
  root.style.setProperty("--st-soon-ink", pal.statusSoonInk);
  root.style.setProperty("--st-progress-bg", pal.statusProgressBg);
  root.style.setProperty("--st-progress-ink", pal.statusProgressInk);
  root.style.setProperty("--st-open-bg", pal.statusOpenBg);
  root.style.setProperty("--st-open-ink", pal.statusOpenInk);

  // Sync segmented controls
  document.querySelectorAll("#themeModeGroup .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.themeChoice === state.themeMode);
  });
  document.querySelectorAll("#rowStyleGroup .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.rowStyle === state.rowStyle);
  });
  document.querySelectorAll("#densityGroup .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.density === state.density);
  });
  const cardMode = state.data.project.cardColorMode || "header";
  document.querySelectorAll("#cardColorModeGroup .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.cardColor === cardMode);
    btn.disabled = state.mode !== "editing";
  });

  const primaryPicker = document.getElementById("primaryGenPicker");
  const primaryHex = document.getElementById("primaryGenHex");
  const genBtn = document.getElementById("generatePaletteBtn");
  const resetBtn = document.getElementById("resetPaletteBtn");
  const canEdit = state.mode === "editing";
  if (primaryPicker) { primaryPicker.value = pal.primary; primaryPicker.disabled = !canEdit; }
  if (primaryHex && document.activeElement !== primaryHex) { primaryHex.value = pal.primary; }
  if (primaryHex) primaryHex.disabled = !canEdit;
  if (genBtn) genBtn.disabled = !canEdit;
  if (resetBtn) resetBtn.disabled = !canEdit;

  renderGranularColorList();
}

function renderGranularColorList() {
  const container = document.getElementById("granularColorList");
  if (!container) return;
  const pal = getActiveModePalette();
  const canEdit = state.mode === "editing";
  const groups = ["Brand & Headers", "Surfaces & Text", "Status Colors"];

  container.innerHTML = groups.map(groupName => {
    const fields = PALETTE_FIELDS.filter(f => f.group === groupName);
    const rowsHtml = fields.map(f => {
      const hexVal = pal[f.key] || "#4A8FE8";
      return `
        <div class="color-row">
          <div class="color-row-meta">
            <div class="color-row-label">${escapeHtml(f.label)}</div>
            <div class="color-row-desc">${escapeHtml(f.desc)}</div>
          </div>
          <div class="color-row-inputs">
            <input class="color-picker-input" type="color" value="${escapeHtml(hexVal)}" data-color-key="${f.key}" aria-label="${escapeHtml(f.label)} color picker"${canEdit ? "" : " disabled"} />
            <input class="color-hex-input" type="text" value="${escapeHtml(hexVal)}" data-hex-key="${f.key}" aria-label="${escapeHtml(f.label)} hex code" autocomplete="off" spellcheck="false"${canEdit ? "" : " disabled"} />
          </div>
        </div>`;
    }).join("");

    return `
      <div class="color-group-title">${escapeHtml(groupName)} (${state.themeMode === "dark" ? "Dark Mode" : "Light Mode"})</div>
      <div class="color-table">${rowsHtml}</div>`;
  }).join("");
}

function updatePathSummary() {
  const paths = getProjectPaths();
  const el = document.getElementById("pathPreviewSummary");
  if (el) {
    el.textContent = `Submittals: ${paths.submittalsRoot || "./"}  ·  RFIs: ${paths.rfisRoot || "./"}`;
  }
  const subInput = document.getElementById("subBaseInput");
  const rfiInput = document.getElementById("rfiBaseInput");
  const canEdit = state.mode === "editing";
  if (subInput && document.activeElement !== subInput) subInput.value = paths.submittalsRoot || "";
  if (rfiInput && document.activeElement !== rfiInput) rfiInput.value = paths.rfisRoot || "";
  if (subInput) subInput.disabled = !canEdit;
  if (rfiInput) rfiInput.disabled = !canEdit;
  document.querySelectorAll("[data-path-preset]").forEach(btn => {
    btn.disabled = !canEdit;
  });
}

function updateScannerStatusUi() {
  const meta = document.getElementById("scannerStatusMeta");
  if (!meta) return;
  const subLabel = state.subDirHandle
    ? `Connected (${state.subDirHandle.name}/)`
    : (state.storedSubDirHandle ? `Remembered (${state.storedSubDirHandle.name}/ — click Refresh Links)` : "Not connected");
  const rfiLabel = state.rfiDirHandle
    ? `Connected (${state.rfiDirHandle.name}/)`
    : (state.storedRfiDirHandle ? `Remembered (${state.storedRfiDirHandle.name}/ — click Refresh Links)` : "Not connected");
  const extra = state.lastScanSummary ? `\n${state.lastScanSummary}` : "";
  meta.textContent = `Submittals: ${subLabel}\nRFIs: ${rfiLabel}${extra}`;
}

// =======================================================================
// File I/O Helpers
// =======================================================================
async function readJsonFromHandle(handle) {
  const file = await handle.getFile();
  const text = await file.text();
  return normalizeLoadedJson(JSON.parse(text));
}

async function writeJsonToHandle(handle, payload) {
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(payload, null, 2));
  await writable.close();
}

function buildLockObject(userName, acquiredAt = null) {
  const nowIso = new Date().toISOString();
  return {
    lockedBy: userName,
    sessionId,
    acquiredAt: acquiredAt || nowIso,
    heartbeatAt: nowIso,
    staleAfterSeconds: LOCK_STALE_SECONDS,
  };
}

function stopBackgroundTimers() {
  clearInterval(heartbeatTimer); heartbeatTimer = null;
  clearInterval(pollTimer); pollTimer = null;
  clearInterval(backupTimer); backupTimer = null;
}

function startModeTimers() {
  stopBackgroundTimers();
  if (state.mode === "editing") {
    heartbeatTimer = setInterval(() => {
      if (state.mode === "editing" && state.fileHandle) {
        enqueueSave({ isHeartbeatOnly: true });
      }
    }, HEARTBEAT_MS);
    setupBackupInterval();
  } else if (state.mode === "readonly") {
    pollTimer = setInterval(() => {
      if (state.mode === "readonly" && state.fileHandle) {
        refreshReadOnlyFromDisk(true);
      }
    }, READONLY_POLL_MS);
  }
}

// =======================================================================
// User Identity Management (Dual Storage: IndexedDB + localStorage)
// =======================================================================
function updateIdentityUi() {
  const settingsUserInput = document.getElementById("settingsUserNameInput");
  if (settingsUserInput && document.activeElement !== settingsUserInput) {
    settingsUserInput.value = state.userName;
  }

  const summaryRow = document.getElementById("identitySummaryRow");
  const summaryName = document.getElementById("identitySummaryName");
  const fieldGroup = document.getElementById("userNameFieldGroup");
  const userNameInput = document.getElementById("userNameInput");

  if (summaryRow && fieldGroup) {
    if (state.userName && !connectModalEditIdentity) {
      summaryRow.style.display = "flex";
      summaryName.textContent = state.userName;
      fieldGroup.style.display = "none";
    } else {
      summaryRow.style.display = "none";
      fieldGroup.style.display = "flex";
      if (userNameInput) userNameInput.value = state.userName;
    }
  }
}

async function setAndPersistUserName(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) return false;
  state.userName = trimmed;
  await savePersistedUserName(trimmed);
  connectModalEditIdentity = false;
  updateIdentityUi();
  updateTopStatus();
  return true;
}

function resolveUserNameSync() {
  const input = document.getElementById("userNameInput");
  const connectOpen = document.getElementById("connectModal").classList.contains("open");
  const inputVisible = connectOpen && document.getElementById("userNameFieldGroup").style.display !== "none";
  const val = (inputVisible ? input.value : state.userName).trim() || state.userName.trim();
  if (!val) {
    connectModalEditIdentity = true;
    openConnectModal();
    input.focus();
    showToast("Enter your name or initials first so teammates know who holds the lock.");
    return null;
  }
  state.userName = val;
  connectModalEditIdentity = false;
  updateIdentityUi();
  updateTopStatus();
  // Persist in background so we never lose browser transient user activation before showOpenFilePicker/requestPermission
  savePersistedUserName(val).catch(() => {});
  return val;
}

async function requireUserName() {
  const val = resolveUserNameSync();
  if (!val) return null;
  await savePersistedUserName(val);
  return val;
}

// =======================================================================
// Folder Link Scanner (Smart Project Root + Separate Folders)
// =======================================================================
async function connectFolderForLinks(target) {
  if (typeof window.showDirectoryPicker !== "function") {
    showToast("Folder scanning requires Desktop Microsoft Edge or Google Chrome.");
    return;
  }
  try {
    const dirHandle = await window.showDirectoryPicker({ mode: "read" });
    const granted = await ensurePermission(dirHandle, "read");
    if (!granted) {
      showToast("Read permission to that folder was denied.");
      return;
    }

    if (target === "root") {
      const { subHandle, rfiHandle, subRelPath, rfiRelPath, usedRootFallback } = await resolveRootSubfolders(dirHandle, 3);
      if (subHandle) {
        state.subDirHandle = subHandle;
        state.storedSubDirHandle = subHandle;
        await saveHandle(storageScope, "submittalsDir", subHandle);
      }
      if (rfiHandle) {
        state.rfiDirHandle = rfiHandle;
        state.storedRfiDirHandle = rfiHandle;
        await saveHandle(storageScope, "rfisDir", rfiHandle);
      }
      updateScannerStatusUi();
      if (usedRootFallback) {
        showToast(`Connected "${dirHandle.name}" directly for both Submittals & RFIs scanning.`);
      } else {
        const found = [];
        if (subRelPath) found.push(`Submittals (${subRelPath})`);
        if (rfiRelPath) found.push(`RFIs (${rfiRelPath})`);
        showToast(`Connected from project root: ${found.join(" · ")}.`);
      }
      await refreshLinkedFiles({ interactive: true, silent: false });
      return;
    }

    if (target === "submittals") {
      state.subDirHandle = dirHandle;
      state.storedSubDirHandle = dirHandle;
      await saveHandle(storageScope, "submittalsDir", dirHandle);
    } else if (target === "rfis") {
      state.rfiDirHandle = dirHandle;
      state.storedRfiDirHandle = dirHandle;
      await saveHandle(storageScope, "rfisDir", dirHandle);
    }
    updateScannerStatusUi();
    await refreshLinkedFiles({ interactive: true, silent: false });
  } catch (err) {
    if (err && err.name === "AbortError") return;
    console.error("Folder connect error:", err);
    showToast("Could not connect to selected folder.");
  }
}

async function resolveReadableDirHandle(activeHandle, storedHandle, interactive) {
  const candidate = activeHandle || storedHandle;
  if (!candidate) return null;
  try {
    const perm = await candidate.queryPermission({ mode: "read" });
    if (perm === "granted") return candidate;
    if (!interactive) return null;
    const req = await candidate.requestPermission({ mode: "read" });
    return req === "granted" ? candidate : null;
  } catch (_) {
    return null;
  }
}

async function refreshLinkedFiles({ interactive = true, silent = false } = {}) {
  const hasAnyHandle = Boolean(
    state.subDirHandle || state.storedSubDirHandle || state.rfiDirHandle || state.storedRfiDirHandle
  );
  if (!hasAnyHandle) {
    if (interactive && !silent) {
      openSettingsModal("folders");
      showToast("Connect Project Root or separate Submittals/RFIs folders first, then click Refresh Links.");
    }
    return false;
  }

  const subHandle = await resolveReadableDirHandle(state.subDirHandle, state.storedSubDirHandle, interactive);
  const rfiHandle = await resolveReadableDirHandle(state.rfiDirHandle, state.storedRfiDirHandle, interactive);
  if (subHandle) state.subDirHandle = subHandle;
  if (rfiHandle) state.rfiDirHandle = rfiHandle;

  if (!subHandle && !rfiHandle) {
    updateScannerStatusUi();
    if (interactive && !silent) showToast("Folder read permission was not granted.");
    return false;
  }

  document.getElementById("parsingBar").classList.add("active");
  let totalMatched = 0;
  let totalUpdated = 0;

  try {
    if (subHandle) {
      const paths = await walkDirectoryHandle(subHandle);
      const res = mergeScannedFilesIntoRows(state.data.submittals, paths, "submittals");
      totalMatched += res.matchedFiles;
      totalUpdated += res.updatedRows;
    }
    if (rfiHandle) {
      const paths = await walkDirectoryHandle(rfiHandle);
      const res = mergeScannedFilesIntoRows(state.data.rfis, paths, "rfis");
      totalMatched += res.matchedFiles;
      totalUpdated += res.updatedRows;
    }
  } catch (err) {
    console.error("Folder scan error:", err);
    document.getElementById("parsingBar").classList.remove("active");
    if (!silent) showToast("Folder scan failed — verify network folder access.");
    return false;
  }

  document.getElementById("parsingBar").classList.remove("active");
  state.lastScanSummary = `Last refreshed ${formatClock()} (${totalMatched} files matched)`;
  updateScannerStatusUi();

  if (totalUpdated > 0) {
    renderTableOnly();
    if (state.mode === "editing") scheduleAutoSave();
  }

  if (!silent) {
    const saveNote = totalUpdated > 0 && state.mode !== "editing" ? " (Read-Only: connect with edit lock to save)" : "";
    showToast(`Refreshed links: ${totalMatched} files matched, ${totalUpdated} item${totalUpdated === 1 ? "" : "s"} updated.${saveNote}`);
  }
  return true;
}

// =======================================================================
// Shared File Connection, Auto-Lock & Conflict Handling
// =======================================================================
async function connectToFileHandle(handle, { forceTakeover = false, silentPrompt = false, readOnly = false } = {}) {
  const userName = readOnly ? (state.userName || "") : resolveUserNameSync();
  if (!readOnly && !userName) return;

  let fallbackReadOnlyReason = "";
  let fallbackPermissionError = "";

  if (readOnly) {
    const readPerm = await requestHandlePermissionDetailed(handle, "read", { silent: silentPrompt });
    if (!readPerm.granted) {
      state.lastPermissionError = readPerm.error;
      if (readPerm.error) console.warn("[McLogFace] Read permission failed:", readPerm);
      if (!silentPrompt) {
        const suffix = readPerm.error ? ` (${readPerm.error})` : "";
        showToast(`Could not open database in Read-Only mode${suffix}.`);
      }
      return;
    }
  } else {
    const rwPerm = await requestHandlePermissionDetailed(handle, "readwrite", { silent: silentPrompt });
    if (!rwPerm.granted) {
      if (silentPrompt) return;
      console.warn("[McLogFace] Write permission not granted; checking Read-Only fallback:", rwPerm);
      const readPerm = await requestHandlePermissionDetailed(handle, "read", { silent: false });
      if (!readPerm.granted) {
        state.lastPermissionError = rwPerm.error || readPerm.error;
        const suffix = state.lastPermissionError ? ` (${state.lastPermissionError})` : "";
        showToast(`Permission denied for that database file${suffix}.`);
        return;
      }
      fallbackReadOnlyReason = isUncFileOrigin ? "unc_context" : "write_denied";
      fallbackPermissionError = rwPerm.error || "";
    }
  }

  let diskData;
  try {
    diskData = await readJsonFromHandle(handle);
  } catch (err) {
    console.error(err);
    showToast("Could not read database file — make sure it is a valid McLogFace database.");
    return;
  }

  if (!silentPrompt) {
    const mismatch = checkDatabaseMismatch(projectConfig, diskData, handle.name, targetDatabaseInfo);
    if (mismatch.mismatched) {
      const ok = window.confirm(
        `Database Mismatch Warning\n\n${mismatch.reasons.join("\n")}\n\nOpen "${handle.name}" anyway?`
      );
      if (!ok) {
        showToast("Cancelled — selected database did not match this project's HTML configuration.");
        return;
      }
    }
  }

  state.fileHandle = handle;
  state.storedFileHandle = handle;
  state.fileName = handle.name;
  await saveHandle(storageScope, "sharedJson", handle);

  const enterReadOnlyMode = (reason, permError, toastMessage) => {
    state.data = diskData;
    state.lastSyncedRevision = diskData.meta.revision;
    persistLastProjectName(diskData.project.name);
    state.mode = "readonly";
    state.readOnlyReason = reason;
    state.lastPermissionError = permError || "";
    state.hasPendingChanges = false;
    clearBulkSelection();
    clearHistoryStacks();
    closeConnectModal();
    startModeTimers();
    renderAll();
    if (toastMessage) showToast(toastMessage);
  };

  if (readOnly) {
    enterReadOnlyMode("user_requested", "", `Opened ${handle.name} in Read-Only mode.`);
    return;
  }

  if (fallbackReadOnlyReason) {
    const msg = fallbackReadOnlyReason === "unc_context"
      ? "Opened Read-Only — Chrome/Edge restrict editing on \\\\Server\\ paths. Use a mapped drive letter or local copy to edit."
      : "Opened in Read-Only mode (write access not granted). Click 'Enable Editing' in the banner to retry.";
    enterReadOnlyMode(fallbackReadOnlyReason, fallbackPermissionError, msg);
    return;
  }

  const existingLock = diskData.meta.lock;
  const sameUserOtherTabActive = isSameUserLock(existingLock, userName)
    ? await checkSameUserOtherTabActive(handle.name, userName)
    : false;

  const decision = evaluateLockOnConnect(existingLock, {
    sessionId,
    userName,
    forceTakeover,
    sameUserOtherTabActive,
  });

  if (decision.action === "readonly") {
    const extra = sameUserOtherTabActive ? " (another tab open under your name)" : "";
    enterReadOnlyMode("locked", "", `Opened Read-Only — locked by ${existingLock.lockedBy}${extra}.`);
    return;
  }

  const writablePayload = deepClone(diskData);
  const nowIso = new Date().toISOString();
  writablePayload.meta.lock = buildLockObject(userName, nowIso);
  writablePayload.meta.revision = (writablePayload.meta.revision || 0) + 1;
  writablePayload.meta.lastSavedAt = nowIso;
  writablePayload.meta.lastSavedBy = userName;

  try {
    await writeJsonToHandle(handle, writablePayload);
  } catch (err) {
    console.error("[McLogFace] Write lock failed; falling back to Read-Only:", err);
    const errText = err ? `${err.name || "Error"}: ${err.message || String(err)}` : "Write failed";
    enterReadOnlyMode(
      "write_failed",
      errText,
      "Opened in Read-Only mode — server folder denied write access."
    );
    return;
  }

  state.data = writablePayload;
  state.lastSyncedRevision = writablePayload.meta.revision;
  persistLastProjectName(writablePayload.project.name);
  state.mode = "editing";
  state.readOnlyReason = "";
  state.lastPermissionError = "";
  state.hasPendingChanges = false;
  state.dirtySinceBackup = false;
  state.lastSavedLabel = `Saved ${formatClock()}`;
  clearBulkSelection();
  clearHistoryStacks();
  closeConnectModal();
  startModeTimers();
  renderAll();

  if (decision.action === "takeover") {
    showToast(`Took over edit lock on ${handle.name}.`);
  } else if (decision.action === "reclaim") {
    showToast(`Reclaimed your previous edit lock on ${handle.name}.`);
  } else {
    showToast(`Connected to ${handle.name} — edit lock acquired.`);
  }

  if (state.backupDirHandle && state.backupSchedule !== "manual") {
    takeBackupSnapshot("connect");
  }
  refreshLinkedFiles({ interactive: false, silent: true });
}

async function createNewSharedJson() {
  const userName = resolveUserNameSync();
  if (!userName) return;

  const suggestedDbName = targetDatabaseInfo.fileName || DEFAULT_DATABASE_FILENAME;
  if (!hasFsApi) {
    const freshFallback = normalizeLoadedJson(deepClone(SEED_DATA));
    freshFallback.project.projectId = generateProjectId();
    if (!freshFallback.project.name && projectConfig.projectName) freshFallback.project.name = projectConfig.projectName;
    if (!freshFallback.project.number && projectConfig.projectNumber) freshFallback.project.number = projectConfig.projectNumber;
    const blob = new Blob([JSON.stringify(freshFallback, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = suggestedDbName;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${suggestedDbName}. Open this HTML in Desktop Edge or Chrome for live shared saving.`);
    return;
  }

  let handle;
  try {
    handle = await window.showSaveFilePicker({
      id: buildPickerId(storageScope),
      suggestedName: suggestedDbName,
      types: [{ description: "Shared Log Database", accept: { "application/json": [".json"] } }],
    });
  } catch (err) {
    if (err && err.name === "AbortError") return;
    console.warn("[McLogFace] Save database picker error:", err);
    showToast("Could not create shared database file.");
    return;
  }

  const fresh = normalizeLoadedJson(deepClone(SEED_DATA));
  fresh.project.projectId = generateProjectId();
  if (!fresh.project.name && projectConfig.projectName) fresh.project.name = projectConfig.projectName;
  if (!fresh.project.number && projectConfig.projectNumber) fresh.project.number = projectConfig.projectNumber;
  const nowIso = new Date().toISOString();
  fresh.meta = {
    revision: 1,
    lastSavedAt: nowIso,
    lastSavedBy: userName,
    lock: buildLockObject(userName, nowIso),
  };

  try {
    await writeJsonToHandle(handle, fresh);
  } catch (err) {
    console.error(err);
    showToast("Failed to write new shared database to that folder.");
    return;
  }

  state.fileHandle = handle;
  state.storedFileHandle = handle;
  state.fileName = handle.name;
  state.data = fresh;
  state.lastSyncedRevision = fresh.meta.revision;
  persistLastProjectName(fresh.project.name);
  state.mode = "editing";
  state.readOnlyReason = "";
  state.lastPermissionError = "";
  state.hasPendingChanges = false;
  state.dirtySinceBackup = false;
  state.lastSavedLabel = `Saved ${formatClock()}`;
  await saveHandle(storageScope, "sharedJson", handle);
  clearBulkSelection();
  clearHistoryStacks();
  closeConnectModal();
  startModeTimers();
  renderAll();
  showToast(`Created ${handle.name} and acquired edit lock.`);
}

function scheduleAutoSave() {
  if (state.mode !== "editing" || !state.fileHandle) return;
  state.hasPendingChanges = true;
  state.dirtySinceBackup = true;
  updateTopStatus();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    enqueueSave({ isHeartbeatOnly: false });
  }, 450);
}

function enqueueSave(opts) {
  writeQueue = writeQueue.then(() => performSafeWrite(opts)).catch(err => {
    console.error("Save queue error:", err);
  });
  return writeQueue;
}

async function performSafeWrite({ isHeartbeatOnly = false } = {}) {
  if (state.mode !== "editing" || !state.fileHandle) return false;

  try {
    const disk = await readJsonFromHandle(state.fileHandle);
    const conflict = detectWriteConflict(disk.meta, {
      sessionId,
      lastSyncedRevision: state.lastSyncedRevision,
    });
    if (conflict.conflict) {
      state.mode = "conflict";
      stopBackgroundTimers();
      clearBulkSelection();
      renderBannerAndStatus();
      renderTableOnly();
      const msg = conflict.reason === "revision_mismatch"
        ? `Save paused: ${conflict.lockedBy} saved newer changes while you were offline.`
        : `Save paused: ${conflict.lockedBy} took over the edit lock.`;
      showToast(msg);
      return false;
    }

    const nowIso = new Date().toISOString();
    const prevAcquired = (state.data.meta.lock && state.data.meta.lock.acquiredAt) || nowIso;
    state.data.meta.lock = buildLockObject(state.userName, prevAcquired);

    if (!isHeartbeatOnly) {
      state.data.meta.revision = Math.max(disk.meta.revision || 0, state.data.meta.revision || 0) + 1;
      state.data.meta.lastSavedAt = nowIso;
      state.data.meta.lastSavedBy = state.userName;
    }

    await writeJsonToHandle(state.fileHandle, state.data);
    state.lastSyncedRevision = state.data.meta.revision;

    if (!isHeartbeatOnly) {
      state.hasPendingChanges = false;
      state.lastSavedLabel = `Saved ${formatClock()}`;
      updateTopStatus();
      if (state.backupDirHandle && state.backupSchedule === "save") {
        takeBackupSnapshot("save");
      }
    }
    return true;
  } catch (err) {
    console.error("Write error:", err);
    showToast("Auto-save failed — check server network connection.");
    return false;
  }
}

async function releaseLock() {
  if (state.mode !== "editing" || !state.fileHandle) return;
  clearTimeout(saveTimer);
  stopBackgroundTimers();

  let released = false;
  writeQueue = writeQueue.then(async () => {
    try {
      const disk = await readJsonFromHandle(state.fileHandle);
      const conflict = detectWriteConflict(disk.meta, {
        sessionId,
        lastSyncedRevision: state.lastSyncedRevision,
      });
      if (conflict.conflict) {
        state.mode = "conflict";
        renderBannerAndStatus();
        renderTableOnly();
        showToast(`Could not release lock: ${conflict.lockedBy} modified the file.`);
        return;
      }

      if (!disk.meta.lock || disk.meta.lock.sessionId === sessionId) {
        const nowIso = new Date().toISOString();
        state.data.meta.lock = null;
        if (state.hasPendingChanges) {
          state.data.meta.revision = Math.max(disk.meta.revision || 0, state.data.meta.revision || 0) + 1;
          state.data.meta.lastSavedAt = nowIso;
          state.data.meta.lastSavedBy = state.userName;
        }
        await writeJsonToHandle(state.fileHandle, state.data);
        state.lastSyncedRevision = state.data.meta.revision;
      }
      released = true;
    } catch (err) {
      console.error(err);
      showToast("Could not release lock — check connection to server.");
    }
  });

  await writeQueue;
  if (released) {
    state.mode = "readonly";
    state.readOnlyReason = "";
    state.lastPermissionError = "";
    state.hasPendingChanges = false;
    clearBulkSelection();
    startModeTimers();
    renderAll();
    showToast("Edit lock released — switched to Read-Only mode.");
  } else if (state.mode === "editing") {
    startModeTimers();
  }
}

function attemptCloseLockRelease() {
  if (state.mode !== "editing" || !state.fileHandle) return;
  clearTimeout(saveTimer);
  stopBackgroundTimers();
  const payload = deepClone(state.data);
  if (state.hasPendingChanges) {
    payload.meta.revision = (payload.meta.revision || 0) + 1;
    payload.meta.lastSavedAt = new Date().toISOString();
    payload.meta.lastSavedBy = state.userName;
  }
  payload.meta.lock = null;
  writeJsonToHandle(state.fileHandle, payload).catch(() => {});
}

async function refreshReadOnlyFromDisk(silent = false) {
  if (!state.fileHandle) return;
  try {
    const disk = await readJsonFromHandle(state.fileHandle);
    const changed = (disk.meta.revision !== state.data.meta.revision) ||
      JSON.stringify(disk.meta.lock) !== JSON.stringify(state.data.meta.lock);
    state.data = disk;
    state.lastSyncedRevision = disk.meta.revision;
    persistLastProjectName(disk.project.name);
    if (changed || !silent) {
      renderAll();
    } else {
      renderBannerAndStatus();
    }
    if (!silent) showToast("Refreshed from shared database.");
  } catch (_) {
    if (!silent) showToast("Could not refresh shared database.");
  }
}

// =======================================================================
// Automatic Backup Snapshots
// =======================================================================
function setupBackupInterval() {
  clearInterval(backupTimer);
  backupTimer = null;
  if (state.mode !== "editing" || !state.backupDirHandle) return;
  const mins = parseInt(state.backupSchedule, 10);
  if (Number.isFinite(mins) && mins > 0) {
    backupTimer = setInterval(() => {
      if (state.mode === "editing" && state.backupDirHandle && state.dirtySinceBackup) {
        takeBackupSnapshot("scheduled");
      }
    }, mins * 60 * 1000);
  }
}

async function chooseBackupFolder() {
  if (typeof window.showDirectoryPicker !== "function") {
    showToast("Folder backups require Desktop Microsoft Edge or Google Chrome.");
    return;
  }
  try {
    const dirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    const granted = await ensurePermission(dirHandle, "readwrite");
    if (!granted) {
      showToast("Write permission to backup folder was denied.");
      return;
    }
    state.backupDirHandle = dirHandle;
    state.storedBackupDirHandle = dirHandle;
    await saveHandle(storageScope, "backupDir", dirHandle);
    updateBackupUi();
    setupBackupInterval();
    await takeBackupSnapshot("setup");
  } catch (err) {
    if (err && err.name === "AbortError") return;
    console.error(err);
    showToast("Could not connect to backup folder.");
  }
}

async function reconnectBackupFolder() {
  if (!state.storedBackupDirHandle) return;
  try {
    const granted = await ensurePermission(state.storedBackupDirHandle, "readwrite");
    if (!granted) {
      showToast("Permission to backup folder was denied.");
      return;
    }
    state.backupDirHandle = state.storedBackupDirHandle;
    updateBackupUi();
    setupBackupInterval();
    showToast(`Reconnected backup folder: ${state.backupDirHandle.name}`);
    if (state.backupSchedule !== "manual") {
      takeBackupSnapshot("reconnect");
    }
  } catch (err) {
    console.error(err);
    showToast("Could not reconnect backup folder — choose it again.");
  }
}

async function takeBackupSnapshot(reason = "manual") {
  if (!state.backupDirHandle) {
    if (reason === "manual") showToast("Choose a backup folder first.");
    return false;
  }
  try {
    const snapshot = deepClone(state.data);
    snapshot.meta.lock = null;
    snapshot.meta.snapshotCreatedAt = new Date().toISOString();
    snapshot.meta.snapshotReason = reason;

    const fname = `BACKUP_${slugify(state.data.project.name)}_${timestampForFile()}.json`;
    const fileHandle = await state.backupDirHandle.getFileHandle(fname, { create: true });
    await writeJsonToHandle(fileHandle, snapshot);

    state.dirtySinceBackup = false;
    state.backupCount += 1;
    state.lastBackupLabel = `${formatClock()} · ${fname}`;
    updateBackupUi();
    if (reason === "manual" || reason === "setup") {
      showToast(`Backup saved: ${fname}`);
    }
    return true;
  } catch (err) {
    console.error("Backup snapshot error:", err);
    if (reason === "manual") showToast("Backup snapshot failed — check folder permissions.");
    return false;
  }
}

async function restoreFromBackup() {
  if (state.mode !== "editing") {
    showToast("You must hold the edit lock to restore a backup.");
    return;
  }
  try {
    if (!hasFsApi) return;
    const [fh] = await window.showOpenFilePicker({
      types: [{ description: "Backup Database", accept: { "application/json": [".json"] } }],
    });
    const file = await fh.getFile();
    const parsed = normalizeLoadedJson(JSON.parse(await file.text()));
    const ok = confirm(
      `Restore "${file.name}"?\n\n` +
      `This will replace the live shared log with:\n` +
      `• Project: ${parsed.project.name || "(Blank)"}\n` +
      `• ${parsed.submittals.length} Submittals, ${parsed.rfis.length} RFIs\n\n` +
      `(If your backup folder is connected, a safety snapshot of the current log will be saved first.)`
    );
    if (!ok) return;

    if (state.backupDirHandle) await takeBackupSnapshot("pre-restore");
    parsed.meta.lock = state.data.meta.lock;
    parsed.meta.revision = state.data.meta.revision;
    state.data = parsed;
    persistLastProjectName(parsed.project.name);
    clearBulkSelection();
    clearHistoryStacks();
    renderAll();
    await enqueueSave({ isHeartbeatOnly: false });
    showToast(`Restored backup from ${file.name}.`);
  } catch (err) {
    if (err && err.name === "AbortError") return;
    console.error(err);
    showToast("Could not read backup database file.");
  }
}

function updateBackupUi() {
  const folderStatus = document.getElementById("backupFolderStatus");
  const reconnectBtn = document.getElementById("reconnectBackupBtn");
  const snapBtn = document.getElementById("snapshotNowBtn");
  const restoreBtn = document.getElementById("restoreBackupBtn");
  const lastMeta = document.getElementById("lastBackupMeta");

  if (state.backupDirHandle) {
    folderStatus.textContent = `Connected: ${state.backupDirHandle.name}/ (${state.backupCount} snapshot${state.backupCount === 1 ? "" : "s"} this session)`;
    reconnectBtn.style.display = "none";
    snapBtn.disabled = false;
  } else if (state.storedBackupDirHandle) {
    folderStatus.textContent = `Remembered folder: ${state.storedBackupDirHandle.name}/ (click Reconnect)`;
    reconnectBtn.style.display = "inline-flex";
    reconnectBtn.textContent = `Reconnect "${state.storedBackupDirHandle.name}"`;
    snapBtn.disabled = true;
  } else {
    folderStatus.textContent = "Not configured — choose a folder to enable automatic timestamped snapshots.";
    reconnectBtn.style.display = "none";
    snapBtn.disabled = true;
  }

  restoreBtn.disabled = (state.mode !== "editing");
  lastMeta.textContent = state.lastBackupLabel || "No snapshots taken this session.";
}

// =======================================================================
// PDF Drop Handler & Duplicate Resolution
// =======================================================================
function askDuplicateChoice(itemLabel, filename) {
  return new Promise(resolve => {
    const modal = document.getElementById("dupModal");
    document.getElementById("dupModalDesc").innerHTML =
      `<strong>${escapeHtml(itemLabel)}</strong> (from <code>${escapeHtml(filename)}</code>) already exists in this log. How would you like to import it?`;
    modal.classList.add("open");

    const done = choice => {
      modal.classList.remove("open");
      document.getElementById("dupMergeBtn").onclick = null;
      document.getElementById("dupAddNewBtn").onclick = null;
      document.getElementById("dupSkipBtn").onclick = null;
      resolve(choice);
    };
    document.getElementById("dupMergeBtn").onclick = () => done("merge");
    document.getElementById("dupAddNewBtn").onclick = () => done("add");
    document.getElementById("dupSkipBtn").onclick = () => done("skip");
  });
}

function reviewImportedPdf({ filename, page1, page2, fileIndex, totalFiles, initialTarget, initialProfile, initialParsed }) {
  return new Promise(resolve => {
    const modal = document.getElementById("pdfReviewModal");
    const fieldsWrap = document.getElementById("pdfReviewFields");
    const rulesGrid = document.getElementById("pdfCustomRulesGrid");
    const rawPre = document.getElementById("pdfReviewRawText");
    const profileSel = document.getElementById("pdfReviewProfileSelect");
    const platformBadge = document.getElementById("pdfReviewPlatformBadge");
    const acceptAllBtn = document.getElementById("pdfReviewAcceptAllBtn");

    let curTarget = initialTarget;
    let curProfile = state.data.project.parserProfile || "auto";
    let curDetected = initialProfile;
    let curParsed = deepClone(initialParsed);

    document.getElementById("pdfReviewTitle").textContent =
      totalFiles > 1 ? `Review Imported PDF (${fileIndex + 1} of ${totalFiles})` : "Review Imported PDF";
    document.getElementById("pdfReviewSub").textContent = filename;
    rawPre.textContent = `--- PAGE 1 ---\n${page1 || "(No text)"}\n\n--- PAGE 2 ---\n${page2 || "(No text)"}`;
    profileSel.value = curProfile;
    acceptAllBtn.style.display = totalFiles - fileIndex > 1 ? "inline-flex" : "none";

    const profileLabels = { procore: "Detected: Procore", acc: "Detected: Autodesk Build", newforma: "Detected: Newforma", generic: "Detected: Generic" };

    const renderReviewFields = () => {
      document.querySelectorAll("#pdfReviewTypeGroup .seg-btn").forEach(b => {
        b.classList.toggle("active", b.dataset.reviewType === curTarget);
      });
      platformBadge.textContent = profileLabels[curDetected] || "Universal";
      const cols = getVisibleColumns(curTarget).filter(c => c.type !== "computed");
      fieldsWrap.innerHTML = cols.map(col => {
        const val = curParsed[col.key] ?? "";
        const spanCls = col.type === "textarea" ? " span-2" : "";
        if (col.type === "select") {
          const opts = getColumnOptions(col, val).map(o =>
            `<option value="${escapeHtml(o)}"${val === o ? " selected" : ""}>${escapeHtml(o || "—")}</option>`
          ).join("");
          return `<div class="field-group${spanCls}"><label for="revField_${col.key}">${escapeHtml(col.label)}</label><select id="revField_${col.key}" class="field-select" data-rev-key="${col.key}">${opts}</select></div>`;
        }
        if (col.type === "textarea") {
          return `<div class="field-group${spanCls}"><label for="revField_${col.key}">${escapeHtml(col.label)}</label><textarea id="revField_${col.key}" class="edit-textarea" data-rev-key="${col.key}">${escapeHtml(val)}</textarea></div>`;
        }
        const ph = col.type === "date" ? "MM/DD/YYYY" : "";
        return `<div class="field-group${spanCls}"><label for="revField_${col.key}">${escapeHtml(col.label)}</label><input id="revField_${col.key}" class="field-input${col.mono ? " mono-input" : ""}" type="text" value="${escapeHtml(val)}" placeholder="${ph}" autocomplete="off" spellcheck="false" data-rev-key="${col.key}" /></div>`;
      }).join("");

      const ruleKeys = curTarget === "submittals"
        ? [["submittalNo", "Submittal # Regex"], ["specSection", "Spec Section Regex"], ["rev", "Revision Regex"], ["description", "Description Regex"], ["receivedFromCm", "Received Date Regex"], ["dueDate", "Due Date Regex"]]
        : [["rfiNo", "RFI # Regex"], ["subject", "Subject Regex"], ["receivedFromCm", "Received Date Regex"], ["dueDate", "Due Date Regex"]];
      const savedRules = state.data.project.customParserRules || {};
      rulesGrid.innerHTML = ruleKeys.map(([rk, lbl]) => `
        <div class="field-group">
          <label for="ruleInput_${rk}">${escapeHtml(lbl)}</label>
          <input id="ruleInput_${rk}" class="field-input mono-input" style="height:31px;font-size:12px;" type="text" value="${escapeHtml(savedRules[rk] || "")}" placeholder="Optional regex…" data-rule-key="${rk}" autocomplete="off" spellcheck="false" />
        </div>`).join("");
    };

    const readFormIntoParsed = () => {
      fieldsWrap.querySelectorAll("[data-rev-key]").forEach(el => {
        const k = el.dataset.revKey;
        curParsed[k] = DATE_KEYS.includes(k) ? normalizeDate(el.value) : el.value;
      });
    };

    const reparseCurrent = (saveRules = false) => {
      const rules = { ...(state.data.project.customParserRules || {}) };
      rulesGrid.querySelectorAll("[data-rule-key]").forEach(el => {
        const val = el.value.trim();
        if (val) rules[el.dataset.ruleKey] = val;
        else delete rules[el.dataset.ruleKey];
      });
      if (saveRules) {
        state.data.project.customParserRules = rules;
        state.data.project.parserProfile = curProfile;
        const popSel = document.getElementById("parserProfileSelect");
        if (popSel) popSel.value = curProfile;
        scheduleAutoSave();
      }
      const res = parseWithProfile(filename, page1, page2, {
        intakeMode: curTarget === "submittals" ? "submittal" : "rfi",
        profile: curProfile,
        customRules: rules,
      });
      curDetected = res.detectedProfile;
      curParsed = res.parsed;
      renderReviewFields();
    };

    renderReviewFields();
    modal.classList.add("open");

    const typeButtons = Array.from(document.querySelectorAll("#pdfReviewTypeGroup .seg-btn"));
    const onTypeClick = e => {
      const next = e.currentTarget.dataset.reviewType;
      if (!next || next === curTarget) return;
      curTarget = next;
      reparseCurrent(false);
    };
    typeButtons.forEach(b => b.addEventListener("click", onTypeClick));

    const onProfileChange = () => {
      curProfile = profileSel.value;
      reparseCurrent(true);
    };
    profileSel.addEventListener("change", onProfileChange);

    const reparseBtn = document.getElementById("pdfReparseRulesBtn");
    const clearRulesBtn = document.getElementById("pdfClearRulesBtn");
    const onReparse = () => { reparseCurrent(true); showToast("Re-parsed PDF & saved custom rules to shared database."); };
    const onClearRules = () => {
      state.data.project.customParserRules = {};
      rulesGrid.querySelectorAll("[data-rule-key]").forEach(el => { el.value = ""; });
      reparseCurrent(true);
      showToast("Cleared custom regex rules.");
    };
    reparseBtn.addEventListener("click", onReparse);
    clearRulesBtn.addEventListener("click", onClearRules);

    const cleanupAndResolve = payload => {
      modal.classList.remove("open");
      typeButtons.forEach(b => b.removeEventListener("click", onTypeClick));
      profileSel.removeEventListener("change", onProfileChange);
      reparseBtn.removeEventListener("click", onReparse);
      clearRulesBtn.removeEventListener("click", onClearRules);
      document.getElementById("pdfReviewAddBtn").onclick = null;
      document.getElementById("pdfReviewSkipBtn").onclick = null;
      document.getElementById("closePdfReviewBtn").onclick = null;
      acceptAllBtn.onclick = null;
      resolve(payload);
    };

    document.getElementById("pdfReviewAddBtn").onclick = () => {
      readFormIntoParsed();
      cleanupAndResolve({ action: "add", target: curTarget, parsed: curParsed });
    };
    acceptAllBtn.onclick = () => {
      readFormIntoParsed();
      cleanupAndResolve({ action: "accept_all", target: curTarget, parsed: curParsed });
    };
    document.getElementById("pdfReviewSkipBtn").onclick = () => cleanupAndResolve({ action: "skip" });
    document.getElementById("closePdfReviewBtn").onclick = () => cleanupAndResolve({ action: "cancel" });
  });
}

async function handlePdfFiles(fileList) {
  if (state.mode !== "editing") {
    const lock = state.data.meta.lock;
    if (state.mode === "readonly" && lock && lock.lockedBy) {
      showToast(`Read-Only Mode: ${lock.lockedBy} currently holds the edit lock.`);
    } else {
      showToast("Connect to a shared database with an edit lock before importing PDFs.");
    }
    return;
  }

  const files = Array.from(fileList).filter(f => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
  if (!files.length) {
    showToast("Select or drop PDF (.pdf) files.");
    return;
  }

  document.getElementById("parsingBar").classList.add("active");
  let addedSub = 0, addedRfi = 0, merged = 0, skipped = 0, failed = 0;
  let reviewRemaining = state.reviewBeforeImport;
  let pushedPdfUndo = false;
  const ensurePdfUndo = () => {
    if (!pushedPdfUndo) {
      pushUndoSnapshot(`Import PDF${files.length > 1 ? "s" : ""}`);
      pushedPdfUndo = true;
    }
  };

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    try {
      const { page1, page2 } = await readFirstTwoPages(file);
      const profile = state.data.project.parserProfile || "auto";
      const customRules = state.data.project.customParserRules || {};
      let { target, detectedProfile, parsed } = parseWithProfile(file.name, page1, page2, {
        intakeMode: state.intakeMode,
        profile,
        customRules,
      });

      if (reviewRemaining) {
        document.getElementById("parsingBar").classList.remove("active");
        const rev = await reviewImportedPdf({
          filename: file.name,
          page1,
          page2,
          fileIndex: i,
          totalFiles: files.length,
          initialTarget: target,
          initialProfile: detectedProfile,
          initialParsed: parsed,
        });
        document.getElementById("parsingBar").classList.add("active");
        if (rev.action === "cancel") break;
        if (rev.action === "skip") {
          skipped++;
          continue;
        }
        if (rev.action === "accept_all") reviewRemaining = false;
        target = rev.target;
        parsed = rev.parsed;
      }

      const idKey = target === "submittals" ? "submittalNo" : "rfiNo";
      const list = state.data[target];
      const incomingId = (parsed[idKey] || "").trim().toLowerCase();
      const existing = incomingId ? list.find(r => (r[idKey] || "").trim().toLowerCase() === incomingId) : null;

      if (existing) {
        const choice = await askDuplicateChoice(parsed[idKey], file.name);
        if (choice === "skip") {
          skipped++;
          continue;
        } else if (choice === "merge") {
          ensurePdfUndo();
          for (const k of Object.keys(parsed)) {
            if (k === "id" || k === "files") continue;
            if ((!existing[k] || String(existing[k]).trim() === "") && parsed[k]) {
              existing[k] = parsed[k];
            }
          }
          if (Array.isArray(parsed.files) && parsed.files.length) {
            existing.files = Array.isArray(existing.files) ? existing.files : [];
            if (!existing.files.some(f => f.name === parsed.files[0].name)) {
              existing.files.push(parsed.files[0]);
            }
          }
          state.rawTextCache[existing.id] = { filename: file.name, page1, page2 };
          merged++;
          continue;
        }
      }

      ensurePdfUndo();
      list.push(parsed);
      state.rawTextCache[parsed.id] = { filename: file.name, page1, page2 };
      if (target === "submittals") addedSub++;
      else addedRfi++;
    } catch (err) {
      console.error("PDF parse error:", file.name, err);
      failed++;
    }
  }

  document.getElementById("parsingBar").classList.remove("active");
  if (addedSub > 0 && addedRfi === 0) state.activeTab = "submittals";
  else if (addedRfi > 0 && addedSub === 0) state.activeTab = "rfis";

  if (addedSub || addedRfi || merged) {
    renderAll();
    scheduleAutoSave();
    refreshLinkedFiles({ interactive: false, silent: true });
  }

  const parts = [];
  if (addedSub) parts.push(`${addedSub} submittal${addedSub > 1 ? "s" : ""} added`);
  if (addedRfi) parts.push(`${addedRfi} RFI${addedRfi > 1 ? "s" : ""} added`);
  if (merged) parts.push(`${merged} updated`);
  if (skipped) parts.push(`${skipped} skipped`);
  if (failed) parts.push(`${failed} failed`);
  showToast(parts.length ? `PDF Import: ${parts.join(", ")}.` : "No changes imported.");
}

// =======================================================================
// Filtering (Excel Column Checkboxes + Status Strip + Search) & Column Prefs
// =======================================================================
function persistActiveStatuses() {
  safeLocalSet("log_active_statuses", JSON.stringify(Array.from(state.activeStatuses)));
}

function isOpenOnlyActive() {
  return state.activeStatuses.size === 4 && !state.activeStatuses.has("complete");
}

function hasActiveFilters() {
  return Boolean(
    !isAllStatusesSelected(state.activeStatuses) ||
    state.search.trim() ||
    countActiveColumnFilters(state.columnFilters) > 0
  );
}

function getVisibleColumns(tab) {
  return tab === "submittals" ? SUBMITTAL_COLUMNS : RFI_COLUMNS;
}

function getHiddenColSet(tab) {
  const arr = (state.hiddenCols && Array.isArray(state.hiddenCols[tab])) ? state.hiddenCols[tab] : [];
  return new Set(arr);
}

function getDisplayColumns(tab) {
  const cols = getVisibleColumns(tab);
  const hidden = getHiddenColSet(tab);
  return cols.filter((c, idx) => idx === 0 || !hidden.has(c.key));
}

function parsePxWidth(w, fallback = 100) {
  const n = parseInt(String(w || ""), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function getColumnWidth(tab, col) {
  const saved = state.colWidths && state.colWidths[tab] && state.colWidths[tab][col.key];
  return saved || col.width;
}

function getFlexColKey(tab, cols) {
  const saved = (state.colWidths && state.colWidths[tab]) || {};
  const preferred = cols.find(c => c.flex && !saved[c.key]);
  if (preferred) return preferred.key;
  const fallback = cols.find(c => (c.key === "description" || c.key === "subject") && !saved[c.key]);
  return fallback ? fallback.key : null;
}

let _measureCanvasCtx = null;
function measureTextPx(text, font) {
  if (!_measureCanvasCtx) {
    const c = document.createElement("canvas");
    _measureCanvasCtx = c.getContext("2d");
  }
  if (!_measureCanvasCtx) return String(text || "").length * 8;
  _measureCanvasCtx.font = font;
  return _measureCanvasCtx.measureText(String(text || "")).width;
}

function computeAutoFitWidthPx(tab, col, rows, colIdx) {
  const headFont = '700 11.5px "Helvetica Neue", Helvetica, Arial, sans-serif';
  const longestHeadWord = String(col.label || "")
    .split(/\s+/)
    .reduce((max, w) => Math.max(max, measureTextPx(w, headFont)), 0);
  const minHeaderPx = Math.ceil(longestHeadWord + 38);

  if (col.type === "textarea") {
    const bodyFont = '400 13.5px "Helvetica Neue", Helvetica, Arial, sans-serif';
    let maxLine = 0;
    for (const r of rows) {
      const lines = String(r[col.key] || "").split(/\r?\n/);
      for (const ln of lines) {
        maxLine = Math.max(maxLine, measureTextPx(ln, bodyFont));
      }
    }
    return Math.max(200, Math.min(420, Math.ceil(maxLine + 26)));
  }

  const bodyFont = (col.mono || col.type === "computed")
    ? '700 13px "JetBrains Mono", Consolas, monospace'
    : '700 13.5px "Helvetica Neue", Helvetica, Arial, sans-serif';

  let maxTextPx = 0;
  if (col.type === "date") {
    maxTextPx = measureTextPx("12/22/2026", bodyFont);
  } else if (col.type === "computed") {
    maxTextPx = measureTextPx("Due Today", bodyFont);
    for (const r of rows) {
      const lbl = formatDaysLeft(computeDaysLeft(r));
      if (lbl) maxTextPx = Math.max(maxTextPx, measureTextPx(lbl, bodyFont));
    }
  } else {
    for (const r of rows) {
      const val = String(r[col.key] || "").trim();
      if (val) maxTextPx = Math.max(maxTextPx, measureTextPx(val, bodyFont));
    }
  }

  let pad = 20;
  if (colIdx === 0) pad = 28;
  else if (col.type === "select") pad = 30;
  else if (col.type === "computed") pad = 26;

  return Math.max(56, Math.min(360, Math.max(minHeaderPx, Math.ceil(maxTextPx + pad))));
}

function autoFitAllColumns(tab = state.activeTab) {
  const cols = getDisplayColumns(tab);
  const rows = getFilteredRows(tab);
  if (!state.colWidths[tab]) state.colWidths[tab] = {};
  cols.forEach((col, idx) => {
    if (col.flex) {
      // Keep Remarks flexible so maximized windows give extra space to Remarks
      delete state.colWidths[tab][col.key];
    } else {
      state.colWidths[tab][col.key] = `${computeAutoFitWidthPx(tab, col, rows, idx)}px`;
    }
  });
  saveColWidths();
  renderTableOnly();
}

function saveHiddenCols() {
  safeLocalSet("log_hidden_cols_v1", JSON.stringify(state.hiddenCols));
}

function saveColWidths() {
  safeLocalSet("log_col_widths_v1", JSON.stringify(state.colWidths));
}

function getFilteredRows(tab) {
  let rows = state.data[tab] || [];
  const cols = getVisibleColumns(tab);
  const searchKeys = cols.filter(c => c.type !== "computed").map(c => c.key);
  const q = state.search.trim().toLowerCase();

  // Apply Excel-style per-column checkbox filters
  rows = applyColumnFilters(rows, state.columnFilters);

  // Apply positive multi-select Status Strip filter
  rows = applyStatusFilter(rows, state.activeStatuses, computeRowStatus);

  // Apply Search
  let out = q ? rows.filter(r => {
    const fileTerms = Array.isArray(r.files) ? r.files.map(f => `${f.path || ""} ${f.name || ""}`) : [];
    const hay = [...searchKeys.map(k => r[k] ?? ""), ...fileTerms].join(" ").toLowerCase();
    return hay.includes(q);
  }) : rows;

  if (state.sort.key) {
    const { key, dir } = state.sort;
    out = [...out].sort((a, b) => {
      if (key === "daysLeft") {
        const da = computeDaysLeft(a);
        const db = computeDaysLeft(b);
        if (da === null && db === null) return 0;
        if (da === null) return 1;
        if (db === null) return -1;
        return (da - db) * dir;
      }
      if (DATE_KEYS.includes(key)) {
        const da = parseDateObj(a[key]);
        const db = parseDateObj(b[key]);
        if (!da && !db) return String(a[key] || "").localeCompare(String(b[key] || "")) * dir;
        if (!da) return 1;
        if (!db) return -1;
        return (da - db) * dir;
      }
      return String(a[key] || "").localeCompare(String(b[key] || ""), undefined, { numeric: true, sensitivity: "base" }) * dir;
    });
  }

  return out;
}

// =======================================================================
// Excel-Style Column Header Filter Popover Logic
// =======================================================================
const colFilterPopover = document.getElementById("colFilterPopover");
const cfSearchInput = document.getElementById("cfSearchInput");
const cfValueList = document.getElementById("cfValueList");

function closeColFilterPopover() {
  colFilterPopover.classList.remove("open");
  state.activeFilterCol = null;
  state.draftFilterSet = null;
}

function renderColFilterList() {
  if (!state.activeFilterCol) return;
  const allRows = state.data[state.activeTab] || [];
  const uniqueItems = getUniqueColumnValues(allRows, state.activeFilterCol);
  const search = cfSearchInput.value.trim().toLowerCase();
  const visible = search
    ? uniqueItems.filter(it => it.label.toLowerCase().includes(search))
    : uniqueItems;

  const allSelected = visible.length > 0 && visible.every(it => state.draftFilterSet.has(it.value));
  const someSelected = visible.some(it => state.draftFilterSet.has(it.value));

  cfValueList.innerHTML = `
    <label class="cf-item select-all">
      <input type="checkbox" id="cfSelectAllCheck"${allSelected ? " checked" : ""} />
      <span class="cf-item-label">(Select All)</span>
      <span class="cf-item-count">${visible.length}</span>
    </label>
    ${visible.map(it => `
      <label class="cf-item">
        <input type="checkbox" data-cf-val="${escapeHtml(it.value)}"${state.draftFilterSet.has(it.value) ? " checked" : ""} />
        <span class="cf-item-label" title="${escapeHtml(it.label)}">${escapeHtml(it.label)}</span>
        <span class="cf-item-count">${it.count}</span>
      </label>`).join("")}`;

  const selectAllEl = document.getElementById("cfSelectAllCheck");
  if (selectAllEl) {
    selectAllEl.indeterminate = !allSelected && someSelected;
    selectAllEl.addEventListener("change", () => {
      if (selectAllEl.checked) {
        visible.forEach(it => state.draftFilterSet.add(it.value));
      } else {
        visible.forEach(it => state.draftFilterSet.delete(it.value));
      }
      renderColFilterList();
    });
  }
}

function openColFilterPopover(colKey, anchorEl) {
  const cols = getVisibleColumns(state.activeTab);
  const col = cols.find(c => c.key === colKey);
  if (!col) return;

  const allRows = state.data[state.activeTab] || [];
  const allValues = getUniqueColumnValues(allRows, colKey).map(it => it.value);
  const existing = state.columnFilters[colKey];

  state.activeFilterCol = colKey;
  state.draftFilterSet = existing instanceof Set ? new Set(existing) : new Set(allValues);

  document.getElementById("cfColTitle").textContent = `Filter: ${col.label}`;
  cfSearchInput.value = "";
  renderColFilterList();

  colFilterPopover.classList.add("open");
  const rect = anchorEl.getBoundingClientRect();
  const popRect = colFilterPopover.getBoundingClientRect();
  const margin = 10;
  let left = Math.min(window.innerWidth - popRect.width - margin, Math.max(margin, rect.left));
  let top = rect.bottom + 4;
  if (top + popRect.height > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - popRect.height - 4);
  }
  colFilterPopover.style.left = `${Math.round(left)}px`;
  colFilterPopover.style.top = `${Math.round(top)}px`;
  cfSearchInput.focus();
}

cfSearchInput.addEventListener("input", renderColFilterList);
cfValueList.addEventListener("change", e => {
  const cb = e.target;
  if (!cb || cb.id === "cfSelectAllCheck" || !cb.hasAttribute("data-cf-val")) return;
  const val = cb.getAttribute("data-cf-val");
  if (cb.checked) state.draftFilterSet.add(val);
  else state.draftFilterSet.delete(val);
  renderColFilterList();
});

document.getElementById("cfCloseBtn").addEventListener("click", closeColFilterPopover);
document.getElementById("cfSortAscBtn").addEventListener("click", () => {
  if (!state.activeFilterCol) return;
  state.sort = { key: state.activeFilterCol, dir: 1 };
  closeColFilterPopover();
  renderTableOnly();
});
document.getElementById("cfSortDescBtn").addEventListener("click", () => {
  if (!state.activeFilterCol) return;
  state.sort = { key: state.activeFilterCol, dir: -1 };
  closeColFilterPopover();
  renderTableOnly();
});
document.getElementById("cfClearBtn").addEventListener("click", () => {
  if (!state.activeFilterCol) return;
  delete state.columnFilters[state.activeFilterCol];
  closeColFilterPopover();
  renderTableOnly();
});
document.getElementById("cfApplyBtn").addEventListener("click", () => {
  if (!state.activeFilterCol) return;
  const allRows = state.data[state.activeTab] || [];
  const allValues = getUniqueColumnValues(allRows, state.activeFilterCol).map(it => it.value);
  const allChecked = allValues.every(v => state.draftFilterSet.has(v));
  if (allChecked) {
    delete state.columnFilters[state.activeFilterCol];
  } else {
    state.columnFilters[state.activeFilterCol] = new Set(state.draftFilterSet);
  }
  closeColFilterPopover();
  renderTableOnly();
});

function renderCardsFilterMenu() {
  const wrap = document.getElementById("cardsFilterButtons");
  if (!wrap) return;
  const cols = getVisibleColumns(state.activeTab);
  wrap.innerHTML = cols.map(c => {
    const active = state.columnFilters[c.key] instanceof Set;
    return `<button type="button" class="btn ${active ? "btn-primary" : "btn-ghost"} btn-sm" data-cards-filter-col="${c.key}">${escapeHtml(c.label)}${active ? " ●" : ""}</button>`;
  }).join("");
}

// =======================================================================
// Excel-Style Multi-Cell & Multi-Row Bulk Selection & Bulk Editing
// =======================================================================
function clearBulkSelection() {
  state.selectedRowIds.clear();
  state.selectedCells.clear();
  state.selectionAnchor = null;
  state.lastRowCheckIndex = null;
  state.isDraggingCells = false;
  state.dragMoved = false;
  updateSelectionVisuals();
}

function selectCellRange(from, to) {
  const rows = getFilteredRows(state.activeTab);
  const cols = getDisplayColumns(state.activeTab);
  const rMin = Math.min(from.rowIndex, to.rowIndex);
  const rMax = Math.max(from.rowIndex, to.rowIndex);
  const cMin = Math.min(from.colIndex, to.colIndex);
  const cMax = Math.max(from.colIndex, to.colIndex);

  state.selectedCells.clear();
  for (let ri = rMin; ri <= rMax; ri++) {
    const row = rows[ri];
    if (!row) continue;
    for (let ci = cMin; ci <= cMax; ci++) {
      const col = cols[ci];
      if (!col || col.type === "computed") continue;
      state.selectedCells.set(`${row.id}::${col.key}`, {
        rowId: row.id,
        colKey: col.key,
        rowIndex: ri,
        colIndex: ci,
      });
    }
  }
}

function updateSelectionVisuals() {
  // Update cell highlights
  document.querySelectorAll("#tableContainer td[data-col-key]").forEach(td => {
    const key = `${td.dataset.rowId}::${td.dataset.colKey}`;
    const isSel = state.selectedCells.has(key);
    const isAnchor = state.selectionAnchor &&
      state.selectionAnchor.rowId === td.dataset.rowId &&
      state.selectionAnchor.colKey === td.dataset.colKey &&
      state.selectedCells.size >= 2;
    td.classList.toggle("cell-selected", isSel && state.selectedCells.size >= 2);
    td.classList.toggle("cell-selection-anchor", Boolean(isAnchor));
  });

  // Update row checkbox highlights
  const rows = getFilteredRows(state.activeTab);
  document.querySelectorAll("#tableContainer tbody tr[data-id]").forEach(tr => {
    const sel = state.selectedRowIds.has(tr.dataset.id);
    tr.classList.toggle("row-selected", sel);
    const cb = tr.querySelector(".row-check");
    if (cb) cb.checked = sel;
  });

  const selectAllCb = document.getElementById("selectAllRowsCheck");
  if (selectAllCb) {
    const selCount = rows.filter(r => state.selectedRowIds.has(r.id)).length;
    selectAllCb.checked = rows.length > 0 && selCount === rows.length;
    selectAllCb.indeterminate = selCount > 0 && selCount < rows.length;
  }

  updateBulkEditBar();
}

function updateBulkEditBar() {
  const bar = document.getElementById("bulkEditBar");
  const countEl = document.getElementById("bulkCountText");
  const inlineWrap = document.getElementById("bulkInlineEditor");
  const fillDownBtn = document.getElementById("bulkFillDownBtn");
  const clearCellsBtn = document.getElementById("bulkClearCellsBtn");
  const editFieldsBtn = document.getElementById("bulkEditFieldsBtn");
  const deleteRowsBtn = document.getElementById("bulkDeleteRowsBtn");

  const canEdit = state.mode === "editing" && state.viewMode === "table";
  const cellCount = state.selectedCells.size >= 2 ? state.selectedCells.size : 0;
  const rowCount = state.selectedRowIds.size;

  if (!canEdit || (cellCount === 0 && rowCount === 0)) {
    bar.classList.remove("visible");
    inlineWrap.innerHTML = "";
    return;
  }

  bar.classList.add("visible");
  inlineWrap.innerHTML = "";

  if (cellCount >= 2) {
    const entries = Array.from(state.selectedCells.values());
    const distinctCols = [...new Set(entries.map(e => e.colKey))];
    const cols = getVisibleColumns(state.activeTab);

    if (distinctCols.length === 1) {
      const col = cols.find(c => c.key === distinctCols[0]);
      countEl.textContent = `${cellCount} cells (${col ? col.label : distinctCols[0]})`;

      if (col && col.type === "select") {
        const opts = getColumnOptions(col).map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o || "— (Blank)")}</option>`).join("");
        inlineWrap.innerHTML = `
          <select id="bulkInlineVal" class="field-select" aria-label="Bulk value">${opts}</select>
          <button id="bulkInlineApplyBtn" type="button" class="btn btn-primary btn-sm">Apply</button>`;
      } else {
        const ph = col && col.type === "date" ? "MM/DD/YYYY" : "Set value…";
        inlineWrap.innerHTML = `
          <input id="bulkInlineVal" class="field-input" type="text" placeholder="${ph}" autocomplete="off" spellcheck="false" />
          <button id="bulkInlineApplyBtn" type="button" class="btn btn-primary btn-sm">Apply</button>`;
      }

      document.getElementById("bulkInlineApplyBtn").onclick = () => {
        const val = document.getElementById("bulkInlineVal").value;
        applyValueToSelectedCells(val);
      };
      document.getElementById("bulkInlineVal").addEventListener("keydown", e => {
        if (e.key === "Enter") document.getElementById("bulkInlineApplyBtn").click();
      });
    } else {
      countEl.textContent = `${cellCount} cells across ${distinctCols.length} columns`;
    }

    fillDownBtn.style.display = "inline-flex";
    clearCellsBtn.style.display = "inline-flex";
    editFieldsBtn.style.display = rowCount > 0 ? "inline-flex" : "none";
    deleteRowsBtn.style.display = rowCount > 0 ? "inline-flex" : "none";
  } else {
    countEl.textContent = `${rowCount} row${rowCount === 1 ? "" : "s"} selected`;
    fillDownBtn.style.display = "none";
    clearCellsBtn.style.display = "none";
    editFieldsBtn.style.display = "inline-flex";
    deleteRowsBtn.style.display = "inline-flex";
  }
}

function applyValueToSelectedCells(rawValue) {
  if (state.mode !== "editing" || state.selectedCells.size === 0) return;
  const tab = state.activeTab;
  const list = state.data[tab];
  pushUndoSnapshot(rawValue === "" ? "Clear Selected Cells" : "Bulk Update Cells");
  let count = 0;

  for (const { rowId, colKey } of state.selectedCells.values()) {
    const row = list.find(r => r.id === rowId);
    if (!row) continue;
    const val = DATE_KEYS.includes(colKey) ? normalizeDate(rawValue) : rawValue;
    row[colKey] = val;
    if (colKey === "returnedToCm" && val.trim() !== "" && row.ballInCourt === "Architect") {
      row.ballInCourt = "Closed";
    }
    count++;
  }

  renderTableOnly();
  scheduleAutoSave();
  showToast(`Updated ${count} cell${count === 1 ? "" : "s"}.`, { undo: performUndo });
}

function fillDownSelectedCells() {
  if (state.mode !== "editing" || state.selectedCells.size < 2) return;
  const tab = state.activeTab;
  const list = state.data[tab];
  pushUndoSnapshot("Fill Down");

  // Group selected cells by colKey and sort by visible rowIndex
  const byCol = new Map();
  for (const entry of state.selectedCells.values()) {
    if (!byCol.has(entry.colKey)) byCol.set(entry.colKey, []);
    byCol.get(entry.colKey).push(entry);
  }

  let updated = 0;
  for (const [colKey, entries] of byCol.entries()) {
    entries.sort((a, b) => a.rowIndex - b.rowIndex);
    const sourceRow = list.find(r => r.id === entries[0].rowId);
    if (!sourceRow) continue;
    const sourceVal = sourceRow[colKey] ?? "";
    for (let i = 1; i < entries.length; i++) {
      const targetRow = list.find(r => r.id === entries[i].rowId);
      if (!targetRow) continue;
      targetRow[colKey] = sourceVal;
      if (colKey === "returnedToCm" && String(sourceVal).trim() !== "" && targetRow.ballInCourt === "Architect") {
        targetRow.ballInCourt = "Closed";
      }
      updated++;
    }
  }

  if (updated > 0) {
    renderTableOnly();
    scheduleAutoSave();
    showToast(`Filled down into ${updated} cell${updated === 1 ? "" : "s"}.`, { undo: performUndo });
  } else {
    undoStack.pop();
    updateHistoryButtons();
  }
}

function openBulkEditModal() {
  if (state.mode !== "editing" || state.selectedRowIds.size === 0) return;
  const cols = getVisibleColumns(state.activeTab).filter(c => c.type !== "computed");
  const select = document.getElementById("bulkFieldSelect");
  select.innerHTML = cols.map(c => `<option value="${escapeHtml(c.key)}">${escapeHtml(c.label)}</option>`).join("");
  document.getElementById("bulkEditModalTitle").textContent =
    `Bulk Edit ${state.selectedRowIds.size} Selected Row${state.selectedRowIds.size === 1 ? "" : "s"}`;
  renderBulkModalFieldInput();
  document.getElementById("bulkEditModal").classList.add("open");
}

function renderBulkModalFieldInput() {
  const key = document.getElementById("bulkFieldSelect").value;
  const col = getVisibleColumns(state.activeTab).find(c => c.key === key);
  const wrap = document.getElementById("bulkFieldValueWrap");
  if (!col) return;
  if (col.type === "select") {
    const opts = getColumnOptions(col).map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o || "— (Blank)")}</option>`).join("");
    wrap.innerHTML = `<select id="bulkModalValInput" class="field-select" style="width:100%;">${opts}</select>`;
  } else if (col.type === "textarea") {
    wrap.innerHTML = `<textarea id="bulkModalValInput" class="edit-textarea" placeholder="Enter value…"></textarea>`;
  } else {
    const ph = col.type === "date" ? "MM/DD/YYYY" : "Enter value…";
    wrap.innerHTML = `<input id="bulkModalValInput" class="field-input${col.mono ? " mono-input" : ""}" style="width:100%;" type="text" placeholder="${ph}" autocomplete="off" spellcheck="false" />`;
  }
}

function closeBulkEditModal() {
  document.getElementById("bulkEditModal").classList.remove("open");
}

document.getElementById("bulkFieldSelect").addEventListener("change", renderBulkModalFieldInput);
document.getElementById("closeBulkEditModalBtn").addEventListener("click", closeBulkEditModal);
document.getElementById("cancelBulkEditBtn").addEventListener("click", closeBulkEditModal);
document.getElementById("applyBulkEditBtn").addEventListener("click", () => {
  if (state.mode !== "editing" || state.selectedRowIds.size === 0) return;
  const key = document.getElementById("bulkFieldSelect").value;
  const rawVal = document.getElementById("bulkModalValInput").value;
  const tab = state.activeTab;
  const list = state.data[tab];
  pushUndoSnapshot(`Bulk Edit ${key}`);
  let count = 0;

  for (const row of list) {
    if (!state.selectedRowIds.has(row.id)) continue;
    const val = DATE_KEYS.includes(key) ? normalizeDate(rawVal) : rawVal;
    row[key] = val;
    if (key === "returnedToCm" && val.trim() !== "" && row.ballInCourt === "Architect") {
      row.ballInCourt = "Closed";
    }
    count++;
  }

  closeBulkEditModal();
  renderTableOnly();
  scheduleAutoSave();
  showToast(`Bulk updated ${count} row${count === 1 ? "" : "s"}.`, { undo: performUndo });
});

document.getElementById("bulkFillDownBtn").addEventListener("click", fillDownSelectedCells);
document.getElementById("bulkClearCellsBtn").addEventListener("click", () => applyValueToSelectedCells(""));
document.getElementById("bulkEditFieldsBtn").addEventListener("click", openBulkEditModal);
document.getElementById("bulkClearSelBtn").addEventListener("click", clearBulkSelection);
document.getElementById("bulkDeleteRowsBtn").addEventListener("click", () => {
  if (state.mode !== "editing" || state.selectedRowIds.size === 0) return;
  const tab = state.activeTab;
  const delCount = state.selectedRowIds.size;
  pushUndoSnapshot(`Delete ${delCount} Row${delCount === 1 ? "" : "s"}`);
  state.data[tab] = state.data[tab].filter(r => !state.selectedRowIds.has(r.id));
  clearBulkSelection();
  renderTableOnly();
  scheduleAutoSave();
  showToast(`Deleted ${delCount} selected row${delCount === 1 ? "" : "s"}.`, { undo: performUndo });
});

// =======================================================================
// Rendering (Table + Cards + KPIs + Status)
// =======================================================================
function autoSizeAllTextareas() {
  if (supportsFieldSizing) return;
  const minH = state.density === "compact" ? 34 : 40;
  const nodes = Array.from(document.querySelectorAll("#tableContainer textarea.cell-textarea"));
  for (const ta of nodes) ta.style.height = "auto";
  const heights = nodes.map(ta => Math.max(minH, ta.scrollHeight));
  nodes.forEach((ta, i) => { ta.style.height = `${heights[i]}px`; });

  const cardNodes = Array.from(document.querySelectorAll("#cardsContainer textarea.card-remarks-input"));
  for (const ta of cardNodes) ta.style.height = "auto";
  const cardHeights = cardNodes.map(ta => Math.max(22, ta.scrollHeight));
  cardNodes.forEach((ta, i) => { ta.style.height = `${cardHeights[i]}px`; });
}

function updateKpiDisplay() {
  const allRows = state.data[state.activeTab] || [];
  const kpis = computeKpis(allRows);
  document.getElementById("kpiTotal").textContent = kpis.total;
  const openOnlyEl = document.getElementById("kpiOpenOnly");
  if (openOnlyEl) openOnlyEl.textContent = Math.max(0, kpis.total - kpis.complete);
  document.getElementById("kpiComplete").textContent = kpis.complete;
  document.getElementById("kpiOverdue").textContent = kpis.overdue;
  document.getElementById("kpiSoon").textContent = kpis.soon;
  document.getElementById("kpiProgress").textContent = kpis.progress;
  document.getElementById("kpiOpen").textContent = kpis.open;
}

function updateRowInPlace(row) {
  const tr = document.querySelector(`tr[data-id="${row.id}"]`);
  if (!tr) return;
  const status = computeRowStatus(row);
  const days = computeDaysLeft(row);
  const daysLabel = formatDaysLeft(days);

  tr.setAttribute("data-status", status);
  const daysCell = tr.querySelector(".cell-computed");
  if (daysCell) {
    daysCell.innerHTML = daysLabel
      ? `<span class="status-pill">${escapeHtml(daysLabel)}</span>`
      : "";
  }
  const bicSelect = tr.querySelector('select[data-key="ballInCourt"]');
  if (bicSelect && bicSelect.value !== row.ballInCourt) {
    bicSelect.value = row.ballInCourt;
  }
  updateKpiDisplay();
}

function updateTopStatus() {
  const pill = document.getElementById("lockPill");
  const text = document.getElementById("lockPillText");
  const meta = document.getElementById("saveMetaText");
  const relBtn = document.getElementById("releaseLockBtn");
  const settingsRelBtn = document.getElementById("settingsReleaseLockBtn");
  const sessionMeta = document.getElementById("sessionPopoverMeta");
  const settingsFileStatus = document.getElementById("settingsFileStatus");
  const lock = state.data.meta.lock;

  pill.className = "lock-pill";
  relBtn.style.display = "none";
  if (settingsRelBtn) settingsRelBtn.style.display = "none";

  let detail = "Not connected to a shared database file.";

  if (APP_CONFIG.isDemo && !state.fileHandle && state.mode === "editing") {
    pill.classList.add("editing");
    text.textContent = "Interactive Demo";
    meta.textContent = "· Edits stay in browser";
    detail = `Dataset: ${state.fileName}\nMode: Live Interactive Demo (all edits stay in this browser tab)\nDownload the standalone HTML from GitHub to connect to a shared Windows/SMB database file.`;
  } else if (state.mode === "editing") {
    pill.classList.add("editing");
    text.textContent = `Editing · ${state.userName}`;
    meta.textContent = state.hasPendingChanges ? "Saving…" : (state.lastSavedLabel ? `· ${state.lastSavedLabel}` : "");
    relBtn.style.display = "inline-flex";
    if (settingsRelBtn) settingsRelBtn.style.display = "inline-flex";
    detail = `Database: ${state.fileName}\nMode: Editing as ${state.userName}\n${state.hasPendingChanges ? "Saving changes…" : (state.lastSavedLabel || "Synced")}`;
  } else if (state.mode === "readonly") {
    pill.classList.add("readonly");
    const holder = lock && lock.lockedBy && !isLockStale(lock) ? lock.lockedBy : null;
    if (holder) {
      text.textContent = `Read-Only · ${holder}`;
    } else if (state.readOnlyReason === "unc_context") {
      text.textContent = "Read-Only · UNC Path";
    } else if (state.readOnlyReason === "write_denied" || state.readOnlyReason === "write_failed") {
      text.textContent = "Read-Only · No Write Access";
    } else if (state.readOnlyReason === "user_requested") {
      text.textContent = "Read-Only";
    } else {
      text.textContent = "Read-Only · Unlocked";
    }
    meta.textContent = "";
    const reasonLabel = holder
      ? `locked by ${holder}`
      : state.readOnlyReason === "unc_context"
        ? "opened via \\\\Server\\ UNC path"
        : state.readOnlyReason === "write_denied"
          ? "browser write permission not granted"
          : state.readOnlyReason === "write_failed"
            ? "server folder denied write access"
            : state.readOnlyReason === "user_requested"
              ? "opened in Read-Only mode"
              : "unlocked";
    const diagLine = state.lastPermissionError ? `\nDiagnostic: ${state.lastPermissionError}` : "";
    detail = `Database: ${state.fileName}\nMode: Read-Only (${reasonLabel})${diagLine}`;
  } else if (state.mode === "conflict") {
    pill.classList.add("conflict");
    text.textContent = "Lock Conflict";
    meta.textContent = "";
    detail = `Database: ${state.fileName}\nConflict detected — reload latest from server.`;
  } else if (state.mode === "reconnect_ready") {
    text.textContent = "Reconnect Ready";
    meta.textContent = "";
    const lastLabel = state.storedFileHandle
      ? (state.lastProjectName ? `${state.lastProjectName} (${state.storedFileHandle.name})` : state.storedFileHandle.name)
      : "—";
    detail = `Last database: ${lastLabel}\nSigned in as: ${state.userName}`;
  } else if (state.mode === "preview") {
    text.textContent = "Preview Only";
    meta.textContent = "";
    detail = "Preview mode — changes are not saved until you connect a shared database.";
  } else {
    text.textContent = "Not Connected";
    meta.textContent = "";
  }

  if (sessionMeta) sessionMeta.textContent = detail;
  if (settingsFileStatus) settingsFileStatus.textContent = detail;

  const pName = state.data.project.name || projectConfig.projectName || "Submittal & RFI Log";
  const pNumRaw = state.data.project.number || projectConfig.projectNumber;
  const pNum = pNumRaw ? ` (#${pNumRaw})` : "";
  document.title = `${pName}${pNum} — Submittal & RFI Log`;
}

function renderBannerAndStatus() {
  updateTopStatus();
  updateBackupUi();
  updateIdentityUi();
  updateScannerStatusUi();
  applyThemeAndPalette();

  const reconnectBar = document.getElementById("reconnectBar");
  if (state.mode === "reconnect_ready" && state.storedFileHandle) {
    document.getElementById("reconnectBarUser").textContent = state.userName || "User";
    document.getElementById("reconnectBarFile").textContent = state.lastProjectName
      ? `${state.lastProjectName} (${state.storedFileHandle.name})`
      : state.storedFileHandle.name;
    reconnectBar.classList.add("visible");
  } else {
    reconnectBar.classList.remove("visible");
  }

  const banner = document.getElementById("modeBanner");
  const msg = document.getElementById("modeBannerMsg");
  const actions = document.getElementById("modeBannerActions");
  const lock = state.data.meta.lock;

  banner.className = "mode-banner";
  actions.innerHTML = "";

  if (state.mode === "readonly") {
    banner.classList.add("visible", "readonly");
    const activeOther = lock && lock.lockedBy && !isLockStale(lock);
    const pollSecs = Math.round(READONLY_POLL_MS / 1000);
    if (state.readOnlyReason === "unc_context") {
      msg.innerHTML = `<strong>Read-Only Mode (UNC Network Path):</strong> Chrome/Edge restrict direct saving when opened via <code>\\\\Server\\…</code>. Open this HTML via a <strong>mapped drive letter</strong> (e.g. <code>X:\\…</code>) or a local copy to edit. Refreshing every ${pollSecs}s.`;
      actions.innerHTML = `<button type="button" class="btn btn-ghost btn-sm" id="bannerRefreshBtn">Refresh Now</button>`;
    } else if (state.readOnlyReason === "write_denied") {
      const errNote = state.lastPermissionError ? ` (${escapeHtml(state.lastPermissionError)})` : "";
      msg.innerHTML = `<strong>Read-Only Mode:</strong> Browser write access was not granted${errNote}. You can still view, filter, and export live updates (refreshing every ${pollSecs}s).`;
      actions.innerHTML = `
        <button type="button" class="btn btn-ghost btn-sm" id="bannerRefreshBtn">Refresh Now</button>
        <button type="button" class="btn btn-primary btn-sm" id="bannerClaimBtn">Enable Editing</button>`;
    } else if (state.readOnlyReason === "write_failed") {
      msg.innerHTML = `<strong>Read-Only Mode:</strong> Could not write to the server file (check Windows folder write permissions). Viewing live updates every ${pollSecs}s.`;
      actions.innerHTML = `
        <button type="button" class="btn btn-ghost btn-sm" id="bannerRefreshBtn">Refresh Now</button>
        <button type="button" class="btn btn-primary btn-sm" id="bannerClaimBtn">Retry Editing</button>`;
    } else if (activeOther) {
      msg.innerHTML = `<strong>Read-Only Mode:</strong> Currently edited by <strong>${escapeHtml(lock.lockedBy)}</strong> (last active ${escapeHtml(formatAgo(lock.heartbeatAt))}). Refreshing every ${pollSecs}s.`;
      actions.innerHTML = `
        <button type="button" class="btn btn-ghost btn-sm" id="bannerRefreshBtn">Refresh Now</button>
        <button type="button" class="btn btn-warn btn-sm" id="bannerTakeoverBtn">Force Takeover</button>`;
    } else if (state.readOnlyReason === "user_requested") {
      msg.innerHTML = `<strong>Read-Only Mode:</strong> Opened for viewing only (no edit lock held). Refreshing every ${pollSecs}s.`;
      actions.innerHTML = `
        <button type="button" class="btn btn-ghost btn-sm" id="bannerRefreshBtn">Refresh Now</button>
        <button type="button" class="btn btn-primary btn-sm" id="bannerClaimBtn">Enable Editing</button>`;
    } else {
      const staleNote = lock && lock.lockedBy ? ` (previous lock by ${escapeHtml(lock.lockedBy)} expired after ${LOCK_STALE_SECONDS}s idle)` : "";
      msg.innerHTML = `<strong>Read-Only Mode:</strong> Shared log is unlocked${staleNote}. Claim the lock to start editing.`;
      actions.innerHTML = `
        <button type="button" class="btn btn-ghost btn-sm" id="bannerRefreshBtn">Refresh Now</button>
        <button type="button" class="btn btn-primary btn-sm" id="bannerClaimBtn">Claim Edit Lock</button>`;
    }
    const refBtn = document.getElementById("bannerRefreshBtn");
    if (refBtn) refBtn.onclick = () => refreshReadOnlyFromDisk(false);
    const claimBtn = document.getElementById("bannerClaimBtn");
    if (claimBtn) claimBtn.onclick = () => connectToFileHandle(state.fileHandle, { forceTakeover: false, readOnly: false });
    const takeBtn = document.getElementById("bannerTakeoverBtn");
    if (takeBtn) {
      takeBtn.onclick = () => {
        if (confirm(`Force takeover from ${lock.lockedBy}?\n\nOnly do this if they left their browser open or stepped away. Any unsaved changes on their screen will be blocked from overwriting yours.`)) {
          connectToFileHandle(state.fileHandle, { forceTakeover: true, readOnly: false });
        }
      };
    }
  } else if (state.mode === "conflict") {
    banner.classList.add("visible", "conflict");
    msg.innerHTML = `<strong>Edit Lock Conflict:</strong> Another session modified <code>${escapeHtml(state.fileName)}</code>. Saving was paused so nobody's work is overwritten.`;
    actions.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm" id="conflictBackupBtn">Save My Copy as Backup</button>
      <button type="button" class="btn btn-danger btn-sm" id="conflictReloadBtn">Reload Latest From Server</button>`;
    document.getElementById("conflictBackupBtn").onclick = () => {
      if (state.backupDirHandle) takeBackupSnapshot("manual");
      else {
        const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `CONFLICT_BACKUP_${timestampForFile()}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }
    };
    document.getElementById("conflictReloadBtn").onclick = () => connectToFileHandle(state.fileHandle, { forceTakeover: false });
  } else if (state.mode === "preview") {
    banner.classList.add("visible", "offline");
    msg.innerHTML = `<strong>Preview Only:</strong> Not connected to a shared project database. Connect your database to enable live editing.`;
    actions.innerHTML = `<button type="button" class="btn btn-primary btn-sm" id="bannerConnectBtn">Connect Shared Database</button>`;
    document.getElementById("bannerConnectBtn").onclick = openConnectModal;
  }
}

function renderColumnsPopoverList() {
  const listEl = document.getElementById("columnsCheckboxList");
  if (!listEl) return;
  const tab = state.activeTab;
  const cols = getVisibleColumns(tab);
  const hidden = getHiddenColSet(tab);
  listEl.innerHTML = cols.map((c, idx) => `
    <label class="cf-item">
      <input type="checkbox" data-col-vis="${c.key}"${idx === 0 || !hidden.has(c.key) ? " checked" : ""}${idx === 0 ? " disabled" : ""} />
      <span class="cf-item-label">${escapeHtml(c.label)}${idx === 0 ? " (Pinned)" : ""}</span>
    </label>`).join("");
}

function renderTableOnly() {
  const isSub = state.activeTab === "submittals";
  const allRows = state.data[state.activeTab] || [];
  const rows = getFilteredRows(state.activeTab);
  const cols = getDisplayColumns(state.activeTab);
  const canEdit = state.mode === "editing";
  const isCards = state.viewMode === "cards";
  const paths = getProjectPaths();
  const activeColFilterCount = countActiveColumnFilters(state.columnFilters);
  const hiddenCount = getHiddenColSet(state.activeTab).size;

  updateKpiDisplay();

  const parserSel = document.getElementById("parserProfileSelect");
  if (parserSel) {
    parserSel.value = state.data.project.parserProfile || "auto";
    parserSel.disabled = !canEdit;
  }
  const reviewToggle = document.getElementById("pdfReviewToggle");
  if (reviewToggle) reviewToggle.checked = state.reviewBeforeImport;

  const allStatusesOn = isAllStatusesSelected(state.activeStatuses);
  const openOnlyOn = isOpenOnlyActive();
  document.querySelectorAll(".status-chip").forEach(chip => {
    const k = chip.dataset.kpi;
    let isActive = false;
    if (k === "total") isActive = allStatusesOn;
    else if (k === "open-only") isActive = openOnlyOn;
    else isActive = state.activeStatuses.has(k);
    chip.classList.toggle("active", isActive);
    chip.classList.toggle("inactive", k !== "total" && k !== "open-only" && !isActive);
    chip.setAttribute("aria-pressed", String(isActive));
  });

  document.getElementById("countSubmittals").textContent = state.data.submittals.length;
  document.getElementById("countRfis").textContent = state.data.rfis.length;
  document.getElementById("tabSubmittals").classList.toggle("active", isSub);
  document.getElementById("tabSubmittals").setAttribute("aria-selected", String(isSub));
  document.getElementById("tabRfis").classList.toggle("active", !isSub);
  document.getElementById("tabRfis").setAttribute("aria-selected", String(!isSub));

  const clearBtn = document.getElementById("clearFiltersBtn");
  clearBtn.style.display = hasActiveFilters() ? "inline-flex" : "none";
  clearBtn.textContent = activeColFilterCount ? `Clear Filters (${activeColFilterCount})` : "Clear Filters";

  document.getElementById("addRowBtn").disabled = !canEdit;
  document.getElementById("importPdfBtn").disabled = !canEdit;
  document.getElementById("openCsvImportBtn").disabled = !canEdit;
  document.getElementById("projectNameInput").disabled = !canEdit;
  document.getElementById("projectNumberInput").disabled = !canEdit;

  document.querySelectorAll("#viewModeToggle .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.view === state.viewMode);
  });
  document.getElementById("columnsMenuWrap").style.display = isCards ? "none" : "block";
  document.getElementById("columnsMenuBtn").textContent = hiddenCount ? `Columns (${hiddenCount} hidden)` : "Columns";
  document.getElementById("cardsFilterWrap").style.display = isCards ? "block" : "none";
  document.getElementById("cardsFilterMenuBtn").textContent = activeColFilterCount ? `Filter Columns (${activeColFilterCount})` : "Filter Columns…";
  document.getElementById("cardsToolbar").style.display = isCards ? "flex" : "none";
  document.getElementById("tableContainer").style.display = isCards ? "none" : "block";
  document.getElementById("cardsContainer").style.display = isCards ? "block" : "none";
  updatePathSummary();

  document.getElementById("footerCountText").textContent =
    `Showing ${rows.length} of ${allRows.length} ${isSub ? "submittals" : "RFIs"}${state.fileName ? ` · ${state.fileName}` : ""}`;

  const noStatusSelected = state.activeStatuses.size === 0;
  const emptyHtml = allRows.length
    ? (noStatusSelected
        ? `<div class="empty-state"><p>No status categories selected.</p><p class="empty-hint">Click one or more status pills above (Overdue, Due Soon, In Progress, Open, Complete) or click "All" to show all ${allRows.length} items.</p></div>`
        : `<div class="empty-state"><p>No matching items for the current filters.</p><p class="empty-hint">Click "Clear Filters" or click "All" in the status strip to view all ${allRows.length} items.</p></div>`)
    : `<div class="empty-state"><p>No ${isSub ? "submittals" : "RFIs"} logged yet.</p><p class="empty-hint">Drag PDF files anywhere onto this window or click "+ Add" to begin.</p></div>`;

  if (isCards) {
    renderCardsFilterMenu();
    const cardsContainer = document.getElementById("cardsContainer");
    cardsContainer.innerHTML = rows.length
      ? renderDataCards({
          rows,
          allTabRows: allRows,
          activeTab: state.activeTab,
          canEdit,
          subBase: paths.submittalsRoot,
          rfiBase: paths.rfisRoot,
          subfoldersExpanded: state.subfoldersExpanded,
          cardColorMode: state.data.project.cardColorMode || "header",
          projectLists: getProjectLists(),
          rawTextCache: state.rawTextCache,
        })
      : emptyHtml;
    autoSizeAllTextareas();
    updateBulkEditBar();
    updateHistoryButtons();
    return;
  }

  const container = document.getElementById("tableContainer");
  if (!rows.length) {
    container.innerHTML = emptyHtml;
    updateBulkEditBar();
    updateHistoryButtons();
    return;
  }

  const flexColKey = getFlexColKey(state.activeTab, cols);
  const actionsWidthPx = isSub ? 116 : 92;
  let minTablePx = 40 + actionsWidthPx;

  const colGroupCells = cols.map(c => {
    const w = getColumnWidth(state.activeTab, c);
    minTablePx += parsePxWidth(w, 100);
    if (c.key === flexColKey) {
      return `<col data-col-key="${c.key}" style="width:auto;" />`;
    }
    return `<col data-col-key="${c.key}" style="width:${escapeHtml(w)};" />`;
  }).join("");

  const headerCells = cols.map((c, colIdx) => {
    const arrow = state.sort.key === c.key ? `<span class="sort-arrow">${state.sort.dir === 1 ? "▲" : "▼"}</span>` : "";
    const isFiltered = state.columnFilters[c.key] instanceof Set;
    const idCls = colIdx === 0 ? " id-col" : "";
    const w = getColumnWidth(state.activeTab, c);
    const widthStyle = c.key === flexColKey ? "" : ` style="width:${escapeHtml(w)}"`;
    return `
      <th${widthStyle} class="${idCls}" data-th-key="${c.key}">
        <div class="th-inner">
          <button type="button" class="th-sort-btn" data-sort="${c.key}" data-tooltip="Click to sort by ${escapeHtml(c.label)}">
            <span>${escapeHtml(c.label)}</span>${arrow}
          </button>
          <button type="button" class="col-filter-btn${isFiltered ? " filtered" : ""}" data-filter-col="${c.key}" aria-label="Filter ${escapeHtml(c.label)}" data-tooltip="${isFiltered ? "Filtered — click to edit column filter" : `Filter ${escapeHtml(c.label)} (Excel checkboxes)`}">
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
          </button>
        </div>
        <span class="col-resize-handle" data-resize-col="${c.key}" data-tooltip="Drag to resize · Double-click to auto-fit column"></span>
      </th>`;
  }).join("");

  const bodyHtml = rows.map((row, rowIdx) => {
    const status = computeRowStatus(row);
    const days = computeDaysLeft(row);
    const daysLabel = formatDaysLeft(days);
    const hasRaw = Boolean(state.rawTextCache[row.id]);
    const isRowSel = state.selectedRowIds.has(row.id);
    const revChain = isSub ? getRevisionChain(row, allRows) : [];

    const cells = cols.map((col, colIdx) => {
      const idCls = colIdx === 0 ? " id-col" : "";
      const dataAttrs = `data-row-id="${row.id}" data-col-key="${col.key}" data-row-index="${rowIdx}" data-col-index="${colIdx}"`;

      if (col.type === "computed") {
        const pill = daysLabel ? `<span class="status-pill">${escapeHtml(daysLabel)}</span>` : "";
        return `<td class="${idCls}" ${dataAttrs}><div class="cell-computed">${pill}</div></td>`;
      }
      if (col.type === "select") {
        const opts = getColumnOptions(col, row[col.key] || "").map(o =>
          `<option value="${escapeHtml(o)}"${row[col.key] === o ? " selected" : ""}>${escapeHtml(o || "—")}</option>`
        ).join("");
        return `<td class="${idCls}" ${dataAttrs}><select class="cell-select" aria-label="${escapeHtml(col.label)}" data-id="${row.id}" data-key="${col.key}"${canEdit ? "" : " disabled"}>${opts}</select></td>`;
      }
      if (col.type === "textarea") {
        return `<td class="${idCls}" ${dataAttrs}><textarea class="cell-textarea" rows="1" aria-label="${escapeHtml(col.label)}" data-id="${row.id}" data-key="${col.key}"${canEdit ? "" : " disabled"}>${escapeHtml(row[col.key] || "")}</textarea></td>`;
      }
      const isDateCol = col.type === "date";
      const rawVal = row[col.key] || "";
      const displayVal = (isDateCol && isDatePlaceholder(rawVal)) ? "" : rawVal;
      const ph = isDateCol ? "--" : "";
      const centerCls = col.key === "rev" ? " align-center" : "";
      const dateCls = isDateCol ? " date-input" : "";
      const tipAttr = isDateCol
        ? ` data-tooltip="MM/DD/YYYY · Type 't' for today or '+14' for +14 days"`
        : (col.key === "rev" && revChain.length > 1
            ? ` data-tooltip="${revChain.length} revisions in chain (${revChain.map(r => `Rev ${r.rev || "?"}`).join(" → ")})"`
            : "");
      return `<td class="${idCls}" ${dataAttrs}><input class="cell-input${col.mono ? " mono" : ""}${centerCls}${dateCls}" type="text" value="${escapeHtml(displayVal)}" placeholder="${ph}" aria-label="${escapeHtml(col.label)}" autocomplete="off" spellcheck="false" data-id="${row.id}" data-key="${col.key}"${tipAttr}${canEdit ? "" : " disabled"} /></td>`;
    }).join("");

    return `
      <tr data-id="${row.id}" data-status="${status}" data-row-index="${rowIdx}" class="${isRowSel ? "row-selected" : ""}">
        <td class="sel-col">
          <input type="checkbox" class="row-check" data-row-id="${row.id}" data-row-index="${rowIdx}" aria-label="Select row ${rowIdx + 1}"${isRowSel ? " checked" : ""}${canEdit ? "" : " disabled"} />
        </td>
        ${cells}
        <td>
          <div class="row-actions">
            ${hasRaw ? `<button type="button" class="icon-btn" data-action="inspect" data-id="${row.id}" aria-label="Inspect imported PDF text" data-tooltip="Inspect PDF text">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            </button>` : ""}
            ${isSub ? `<button type="button" class="icon-btn" data-action="resubmit" data-id="${row.id}" aria-label="Create next revision"${canEdit ? "" : " disabled"} data-tooltip="Resubmit: create next Revision &amp; close this superseded rev">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
            </button>` : ""}
            <button type="button" class="icon-btn" data-action="duplicate" data-id="${row.id}" aria-label="Duplicate row"${canEdit ? "" : " disabled"} data-tooltip="Duplicate row">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete" data-id="${row.id}" aria-label="Delete row"${canEdit ? "" : " disabled"} data-tooltip="Delete row">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </td>
      </tr>`;
  }).join("");

  const tableClasses = [
    "log-grid",
    state.rowStyle === "classic" ? "classic-rows" : "",
    state.density === "compact" ? "density-compact" : "",
  ].filter(Boolean).join(" ");

  container.innerHTML = `
    <table class="${tableClasses}" style="min-width:${minTablePx}px;">
      <colgroup>
        <col style="width:40px;" />
        ${colGroupCells}
        <col style="width:${actionsWidthPx}px;" />
      </colgroup>
      <thead>
        <tr>
          <th class="sel-col">
            <input type="checkbox" id="selectAllRowsCheck" class="row-check" aria-label="Select all visible rows"${canEdit ? "" : " disabled"} data-tooltip="Select or deselect all visible rows for bulk editing" />
          </th>
          ${headerCells}
          <th style="width:${actionsWidthPx}px;"><div class="th-inner" style="justify-content:center;">Actions</div></th>
        </tr>
      </thead>
      <tbody>${bodyHtml}</tbody>
    </table>`;

  const selectAllCb = document.getElementById("selectAllRowsCheck");
  if (selectAllCb) {
    selectAllCb.addEventListener("change", () => {
      const visible = getFilteredRows(state.activeTab);
      if (selectAllCb.checked) visible.forEach(r => state.selectedRowIds.add(r.id));
      else visible.forEach(r => state.selectedRowIds.delete(r.id));
      updateSelectionVisuals();
    });
  }

  autoSizeAllTextareas();
  updateSelectionVisuals();
  updateHistoryButtons();
}

function renderAll() {
  const pn = document.getElementById("projectNameInput");
  const pnum = document.getElementById("projectNumberInput");
  if (document.activeElement !== pn) pn.value = state.data.project.name || "";
  if (document.activeElement !== pnum) pnum.value = state.data.project.number || "";
  renderBannerAndStatus();
  renderTableOnly();
}

function getExportRows(tab, rowScope) {
  if (rowScope === "filtered" && tab === state.activeTab) {
    return getFilteredRows(tab);
  }
  return state.data[tab] || [];
}

// =======================================================================
// Toast, Modals, Settings, Popovers & Event Wiring
// =======================================================================
function showToast(msg, { undo = null } = {}) {
  const toast = document.getElementById("toast");
  const undoBtn = document.getElementById("toastUndoBtn");
  document.getElementById("toastMsg").textContent = msg;
  if (undo) {
    undoBtn.style.display = "inline-block";
    undoBtn.onclick = () => {
      undo();
      toast.classList.remove("show");
    };
  } else {
    undoBtn.style.display = "none";
    undoBtn.onclick = null;
  }
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), undo ? 6500 : 3800);
}

function closeAllPopovers() {
  document.getElementById("sessionPopover").classList.remove("open");
  document.getElementById("importPopover").classList.remove("open");
  document.getElementById("cardsFilterMenu").classList.remove("open");
  document.getElementById("columnsPopover").classList.remove("open");
  closeColFilterPopover();
}

function openConnectModal() {
  closeAllPopovers();
  closeSettingsModal();
  connectModalEditIdentity = !state.userName;
  updateIdentityUi();
  targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);

  document.getElementById("fsApiWarning").style.display = hasFsApi ? "none" : "block";
  const uncWarn = document.getElementById("uncPathWarning");
  if (uncWarn) uncWarn.style.display = (hasFsApi && isUncFileOrigin) ? "block" : "none";

  const hasReturningHandle = hasFsApi && Boolean(state.storedFileHandle);
  const recBtn = document.getElementById("reconnectLastBtn");
  const recTitle = document.getElementById("reconnectLastTitle");
  const recDesc = document.getElementById("reconnectLastDesc");
  if (hasReturningHandle) {
    recBtn.style.display = "flex";
    const fileName = state.storedFileHandle.name;
    const displayProj = state.lastProjectName || projectConfig.projectName;
    if (displayProj) {
      recTitle.textContent = `Reconnect Database: ${displayProj}`;
      if (recDesc) recDesc.textContent = `${fileName} · One-click reconnect to your last opened database (auto-locks if available)`;
    } else {
      recTitle.textContent = `Reconnect Database: ${fileName}`;
      if (recDesc) recDesc.textContent = "One-click reconnect to your last opened database (auto-locks if available)";
    }
  } else {
    recBtn.style.display = "none";
  }

  // Target Database Filepath Card (auto-derived from file:// folder or explicitly configured)
  const targetBox = document.getElementById("connectTargetBox");
  const targetLabel = document.getElementById("connectTargetLabel");
  const targetPathEl = document.getElementById("connectTargetPath");
  const copyPathBtn = document.getElementById("copyTargetPathBtn");
  const targetHint = document.getElementById("connectTargetHint");
  const showTargetBox = !APP_CONFIG.isDemo && (Boolean(targetDatabaseInfo.fullPath) || Boolean(projectConfig.projectName));

  if (targetBox) {
    targetBox.style.display = showTargetBox ? "flex" : "none";
    if (showTargetBox) {
      if (projectConfig.projectName) {
        const numSuffix = projectConfig.projectNumber ? ` (#${projectConfig.projectNumber})` : "";
        targetLabel.textContent = `Project: ${projectConfig.projectName}${numSuffix}`;
      } else if (targetDatabaseInfo.source === "configured") {
        targetLabel.textContent = "Configured Shared Database";
      } else {
        targetLabel.textContent = "Expected Database in This Folder";
      }

      if (targetDatabaseInfo.fullPath) {
        targetPathEl.textContent = targetDatabaseInfo.fullPath;
        targetPathEl.style.display = "block";
        copyPathBtn.style.display = "inline-flex";
        copyPathBtn.textContent = "Copy Path";
        targetHint.style.display = hasFsApi ? "block" : "none";
      } else {
        targetPathEl.style.display = "none";
        copyPathBtn.style.display = "none";
        targetHint.style.display = "none";
      }
    }
  }

  // Drag-and-Drop Database Zone
  const dropZone = document.getElementById("connectDropZone");
  const dropTitle = document.getElementById("connectDropTitle");
  if (dropZone) {
    dropZone.style.display = APP_CONFIG.isDemo ? "none" : "flex";
    dropZone.classList.remove("dragover");
    if (dropTitle) {
      const expectedName = targetDatabaseInfo.fileName || DEFAULT_DATABASE_FILENAME;
      dropTitle.textContent = `Drop ${expectedName} here to connect`;
    }
  }

  // Primary action emphasis & locked-project create-new guardrail
  const openBtn = document.getElementById("openSharedJsonBtn");
  const openDesc = document.getElementById("openSharedJsonDesc");
  const createBtn = document.getElementById("createSharedJsonBtn");
  const createSecondaryBtn = document.getElementById("createBlankSecondaryBtn");

  if (openBtn) {
    const emphasizeOpen = !hasReturningHandle && (projectConfig.lockToConfiguredProject || targetDatabaseInfo.source === "configured");
    openBtn.classList.toggle("primary", emphasizeOpen);
  }
  if (openDesc) {
    openDesc.textContent = (hasFsApi && targetDatabaseInfo.fullPath)
      ? "Copies the database path above automatically — press Ctrl+V then Enter in the file dialog"
      : "Connect to an existing project database · First user holds edit lock; others open Read-Only";
  }

  if (projectConfig.lockToConfiguredProject) {
    if (createBtn) createBtn.style.display = "none";
    if (createSecondaryBtn) createSecondaryBtn.style.display = "inline-block";
  } else {
    if (createBtn) createBtn.style.display = "flex";
    if (createSecondaryBtn) createSecondaryBtn.style.display = "none";
  }

  document.getElementById("createJsonTitle").textContent = APP_CONFIG.isPrefilled
    ? `Create New Database (Pre-Loaded with ${SEED_DATA.project.name})`
    : "Create New Blank Database";
  document.getElementById("connectModal").classList.add("open");
  if (hasReturningHandle && !connectModalEditIdentity) {
    setTimeout(() => recBtn.focus(), 30);
  } else if (projectConfig.lockToConfiguredProject && !connectModalEditIdentity && openBtn) {
    setTimeout(() => openBtn.focus(), 30);
  }
}

function closeConnectModal() {
  document.getElementById("connectModal").classList.remove("open");
  const dropZone = document.getElementById("connectDropZone");
  if (dropZone) dropZone.classList.remove("dragover");
}

async function handleDroppedDatabase(dataTransfer) {
  if (APP_CONFIG.isDemo) return false;
  const items = Array.from(dataTransfer?.items || []);
  const files = Array.from(dataTransfer?.files || []);
  const jsonIndex = files.findIndex(f => /\.json$/i.test(f.name) || f.type === "application/json");
  const jsonItem = items.find((it, idx) => {
    if (it.kind !== "file") return false;
    const f = files[idx];
    return (f && /\.json$/i.test(f.name)) || it.type === "application/json";
  }) || (jsonIndex >= 0 ? items[jsonIndex] : null);

  if (!jsonItem && jsonIndex < 0) {
    showToast(`Drop a .json shared database file (e.g., ${targetDatabaseInfo.fileName || DEFAULT_DATABASE_FILENAME}).`);
    return false;
  }

  // Acquire the FileSystemFileHandle synchronously before any await (DataTransfer clears after drop turn)
  const handlePromise = (hasFsApi && jsonItem && typeof jsonItem.getAsFileSystemHandle === "function")
    ? jsonItem.getAsFileSystemHandle().catch(() => null)
    : Promise.resolve(null);
  const fallbackFile = jsonIndex >= 0
    ? files[jsonIndex]
    : (jsonItem && typeof jsonItem.getAsFile === "function" ? jsonItem.getAsFile() : null);

  const handle = await handlePromise;
  if (handle && handle.kind === "file") {
    await connectToFileHandle(handle);
    return true;
  }

  if (fallbackFile) {
    try {
      const parsed = normalizeLoadedJson(JSON.parse(await fallbackFile.text()));
      const mismatch = checkDatabaseMismatch(projectConfig, parsed, fallbackFile.name, targetDatabaseInfo);
      if (mismatch.mismatched) {
        const ok = window.confirm(
          `Database Mismatch Warning\n\n${mismatch.reasons.join("\n")}\n\nOpen "${fallbackFile.name}" in Preview Mode anyway?`
        );
        if (!ok) return false;
      }
      state.data = parsed;
      state.fileName = fallbackFile.name;
      state.mode = "preview";
      clearHistoryStacks();
      closeConnectModal();
      renderAll();
      showToast(`Loaded ${fallbackFile.name} in Preview Mode (use Desktop Edge/Chrome for live editing).`);
      return true;
    } catch (_) {
      showToast("Invalid database file — make sure you dropped a valid McLogFace .json database.");
      return false;
    }
  }
  return false;
}

function syncProjectLauncherSettingsUi() {
  const statusEl = document.getElementById("cfgHtmlStatusMeta");
  const pathInput = document.getElementById("cfgDbPathInput");
  const lockCheck = document.getElementById("cfgLockProjectCheckbox");
  const saveBtn = document.getElementById("saveConfiguredHtmlBtn");
  if (!statusEl || !pathInput || !lockCheck || !saveBtn) return;

  targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);

  if (APP_CONFIG.isDemo) {
    statusEl.textContent = "Per-project HTML export is available in the downloadable standalone HTML template.";
    pathInput.disabled = true;
    lockCheck.disabled = true;
    saveBtn.disabled = true;
    return;
  }

  pathInput.disabled = false;
  lockCheck.disabled = false;
  saveBtn.disabled = false;

  const derived = deriveLocalDirectoryFromHref(location.href);
  const activeDbName = state.fileName || projectConfig.databaseFileName || DEFAULT_DATABASE_FILENAME;
  const siblingSuggestion = derived.isFileUrl && derived.dirPath
    ? (derived.dirPath.endsWith(derived.separator) ? `${derived.dirPath}${activeDbName}` : `${derived.dirPath}${derived.separator}${activeDbName}`)
    : "";

  pathInput.placeholder = siblingSuggestion || "\\\\Server\\Projects\\2401\\04_Logs\\DO_NOT_DELETE_Log_Data.json";
  pathInput.value = projectConfig.databasePath || siblingSuggestion || "";
  lockCheck.checked = isProjectConfigCustomized(projectConfig) ? projectConfig.lockToConfiguredProject : true;

  if (isProjectConfigCustomized(projectConfig)) {
    const lines = [];
    if (projectConfig.projectName) {
      lines.push(`Configured Project: ${projectConfig.projectName}${projectConfig.projectNumber ? ` (#${projectConfig.projectNumber})` : ""}`);
    }
    if (targetDatabaseInfo.fullPath) {
      lines.push(`Target Database: ${targetDatabaseInfo.fullPath}`);
    }
    lines.push(`Guardrail: ${projectConfig.lockToConfiguredProject ? "Locked to this project (Create New hidden & mismatch warning active)" : "Unlocked"}`);
    statusEl.textContent = lines.join("\n");
  } else if (targetDatabaseInfo.fullPath) {
    statusEl.textContent = `Standard template · Auto-detecting sibling database:\n${targetDatabaseInfo.fullPath}`;
  } else {
    statusEl.textContent = "Standard unconfigured template — enter a database filepath below and save a project copy into your project folder.";
  }
}

async function saveConfiguredProjectHtml() {
  if (APP_CONFIG.isDemo) {
    showToast("Download the standalone HTML template from GitHub Releases to export per-project launchers.");
    return;
  }
  if (!pristineHtmlSnapshot) {
    showToast("Could not capture clean HTML template snapshot.");
    return;
  }

  const pathInput = document.getElementById("cfgDbPathInput");
  const lockCheck = document.getElementById("cfgLockProjectCheckbox");
  const rawDbPath = String(pathInput?.value || "").trim();
  const lockToProject = Boolean(lockCheck?.checked);

  const projectName = String(state.data.project.name || projectConfig.projectName || "").trim();
  const projectNumber = String(state.data.project.number || projectConfig.projectNumber || "").trim();

  // Assign a stable projectId so the configured HTML can verify teammates open the right database
  let resolvedProjectId = String(state.data.project.projectId || projectConfig.projectId || "").trim();
  if (!resolvedProjectId && (state.fileHandle || projectName || rawDbPath)) {
    resolvedProjectId = generateProjectId();
  }
  if (resolvedProjectId && state.mode === "editing" && state.data.project.projectId !== resolvedProjectId) {
    state.data.project.projectId = resolvedProjectId;
    scheduleAutoSave();
  }

  const resolvedFromInput = resolveTargetDatabasePath({
    databasePath: rawDbPath,
    databaseFileName: state.fileName || projectConfig.databaseFileName || DEFAULT_DATABASE_FILENAME,
  }, location.href);
  const databaseFileName = resolvedFromInput.fileName || state.fileName || DEFAULT_DATABASE_FILENAME;

  const nextConfig = normalizeProjectConfig({
    projectName,
    projectNumber,
    databasePath: rawDbPath,
    databaseFileName,
    projectId: resolvedProjectId,
    lockToConfiguredProject: lockToProject,
  });

  const configuredHtml = applyProjectConfigToHtml(pristineHtmlSnapshot, nextConfig);
  const suggestedName = buildConfiguredHtmlFilename(projectName, projectNumber, location.href);

  if (hasFsApi && typeof window.showSaveFilePicker === "function") {
    try {
      const handle = await window.showSaveFilePicker({
        id: buildPickerId(`${storageScope}::launcher`),
        suggestedName,
        types: [{ description: "McLogFace Project HTML", accept: { "text/html": [".html"] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(configuredHtml);
      await writable.close();

      projectConfig = nextConfig;
      targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);
      syncProjectLauncherSettingsUi();
      updateTopStatus();
      showToast(`Saved configured project HTML (${handle.name}) — teammates can double-click it to connect.`);
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
      console.error("Save configured HTML picker failed:", err);
      showToast("Could not write HTML file to that folder — check write permissions.");
      return;
    }
  }

  // Fallback browser download for non-FS-API browsers
  const blob = new Blob([configuredHtml], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = suggestedName;
  a.click();
  URL.revokeObjectURL(url);

  projectConfig = nextConfig;
  targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);
  syncProjectLauncherSettingsUi();
  updateTopStatus();
  showToast(`Downloaded ${suggestedName} — copy it into your project folder beside ${databaseFileName}.`);
}

function switchSettingsTab(tabName) {
  document.querySelectorAll(".settings-tab-btn").forEach(btn => {
    const active = btn.dataset.settingsTab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".settings-pane").forEach(pane => {
    pane.classList.toggle("active", pane.id === `settingsPane_${tabName}`);
  });
}

function updateListsUi() {
  const lists = getProjectLists();
  const canEdit = state.mode === "editing";
  const keys = ["disciplines", "workStages", "ballInCourt", "dispositions"];
  for (const k of keys) {
    const ta = document.getElementById(`listInput_${k}`);
    if (ta) {
      ta.value = (lists[k] || []).join("\n");
      ta.disabled = !canEdit;
    }
  }
  const saveBtn = document.getElementById("saveListsBtn");
  const resetBtn = document.getElementById("resetListsBtn");
  if (saveBtn) saveBtn.disabled = !canEdit;
  if (resetBtn) resetBtn.disabled = !canEdit;
}

function updateOfflineReadinessUi() {
  const el = document.getElementById("offlineReadinessMeta");
  if (!el) return;
  const pdfOk = Boolean(window.pdfjsLib);
  const jspdfOk = Boolean(window.jspdf && window.jspdf.jsPDF);
  const xlsxOk = Boolean(window.ExcelJS);
  el.textContent = [
    `PDF Cover-Page Parser (PDF.js): ${pdfOk ? "Ready" : "Offline — requires internet or offline build"}`,
    `Landscape PDF Export (jsPDF): ${jspdfOk ? "Ready" : "Offline — Browser Print/PDF fallback active"}`,
    `Excel Workbook Export (ExcelJS): ${xlsxOk ? "Ready" : "Offline — requires internet or offline build"}`,
    `CSV / Excel Paste Import & Database Editing: Always Ready (100% Offline)`,
  ].join("\n");
}

function openSettingsModal(initialTab = "appearance") {
  closeAllPopovers();
  switchSettingsTab(initialTab);
  applyThemeAndPalette();
  updateListsUi();
  updateOfflineReadinessUi();
  updateIdentityUi();
  syncProjectLauncherSettingsUi();
  updatePathSummary();
  updateScannerStatusUi();
  updateBackupUi();
  updateTopStatus();
  document.getElementById("settingsModal").classList.add("open");
}

function closeSettingsModal() {
  document.getElementById("settingsModal").classList.remove("open");
}

// Topbar & Filter Popovers
const sessionPopover = document.getElementById("sessionPopover");
const importPopover = document.getElementById("importPopover");
const cardsFilterMenu = document.getElementById("cardsFilterMenu");
const columnsPopover = document.getElementById("columnsPopover");

document.getElementById("lockPill").addEventListener("click", e => {
  e.stopPropagation();
  importPopover.classList.remove("open");
  cardsFilterMenu.classList.remove("open");
  columnsPopover.classList.remove("open");
  sessionPopover.classList.toggle("open");
});
document.getElementById("importPdfBtn").addEventListener("click", e => {
  e.stopPropagation();
  sessionPopover.classList.remove("open");
  cardsFilterMenu.classList.remove("open");
  columnsPopover.classList.remove("open");
  importPopover.classList.toggle("open");
});
document.getElementById("parserProfileSelect").addEventListener("change", e => {
  if (state.mode !== "editing") return;
  state.data.project.parserProfile = e.target.value;
  scheduleAutoSave();
  showToast(`Saved PDF parser profile: ${e.target.options[e.target.selectedIndex].text}.`);
});
document.getElementById("pdfReviewToggle").addEventListener("change", e => {
  state.reviewBeforeImport = Boolean(e.target.checked);
  safeLocalSet("log_pdf_review_before_import", state.reviewBeforeImport ? "1" : "0");
});
document.getElementById("columnsMenuBtn").addEventListener("click", e => {
  e.stopPropagation();
  sessionPopover.classList.remove("open");
  importPopover.classList.remove("open");
  cardsFilterMenu.classList.remove("open");
  renderColumnsPopoverList();
  columnsPopover.classList.toggle("open");
});
document.getElementById("columnsCheckboxList").addEventListener("change", e => {
  const cb = e.target;
  if (!cb || !cb.dataset.colVis) return;
  const tab = state.activeTab;
  const hidden = getHiddenColSet(tab);
  if (cb.checked) hidden.delete(cb.dataset.colVis);
  else hidden.add(cb.dataset.colVis);
  state.hiddenCols[tab] = Array.from(hidden);
  saveHiddenCols();
  clearBulkSelection();
  renderTableOnly();
});
document.getElementById("columnsShowAllBtn").addEventListener("click", () => {
  state.hiddenCols[state.activeTab] = [];
  saveHiddenCols();
  renderColumnsPopoverList();
  renderTableOnly();
  showToast("Showing all columns.");
});
document.getElementById("columnsAutoFitBtn").addEventListener("click", () => {
  autoFitAllColumns(state.activeTab);
  showToast("Auto-fitted single-line columns to content (Remarks stays flexible).");
});
document.getElementById("columnsResetWidthsBtn").addEventListener("click", () => {
  state.colWidths[state.activeTab] = {};
  saveColWidths();
  renderTableOnly();
  showToast("Reset column widths to defaults.");
});
document.getElementById("cardsFilterMenuBtn").addEventListener("click", e => {
  e.stopPropagation();
  sessionPopover.classList.remove("open");
  importPopover.classList.remove("open");
  columnsPopover.classList.remove("open");
  renderCardsFilterMenu();
  cardsFilterMenu.classList.toggle("open");
});
document.getElementById("cardsFilterButtons").addEventListener("click", e => {
  const btn = e.target.closest("button[data-cards-filter-col]");
  if (!btn) return;
  cardsFilterMenu.classList.remove("open");
  openColFilterPopover(btn.dataset.cardsFilterCol, document.getElementById("cardsFilterMenuBtn"));
});
document.addEventListener("click", e => {
  if (!sessionPopover.contains(e.target) && !document.getElementById("lockPill").contains(e.target)) {
    sessionPopover.classList.remove("open");
  }
  if (!importPopover.contains(e.target) && !document.getElementById("importPdfBtn").contains(e.target)) {
    importPopover.classList.remove("open");
  }
  if (!cardsFilterMenu.contains(e.target) && !document.getElementById("cardsFilterMenuBtn").contains(e.target)) {
    cardsFilterMenu.classList.remove("open");
  }
  if (!columnsPopover.contains(e.target) && !document.getElementById("columnsMenuBtn").contains(e.target)) {
    columnsPopover.classList.remove("open");
  }
  if (
    colFilterPopover.classList.contains("open") &&
    !colFilterPopover.contains(e.target) &&
    !e.target.closest("button[data-filter-col]") &&
    !e.target.closest("button[data-cards-filter-col]")
  ) {
    closeColFilterPopover();
  }
});

// Returning-user Slim Reconnect Bar
document.getElementById("quickReconnectBtn").addEventListener("click", () => {
  if (state.storedFileHandle) connectToFileHandle(state.storedFileHandle);
});
document.getElementById("reconnectSwitchFileBtn").addEventListener("click", openConnectModal);

// Settings Modal Controls
document.getElementById("settingsBtn").addEventListener("click", () => openSettingsModal("appearance"));
document.getElementById("openFolderSettingsBtn").addEventListener("click", () => openSettingsModal("folders"));
document.getElementById("closeSettingsBtn").addEventListener("click", closeSettingsModal);
document.getElementById("doneSettingsBtn").addEventListener("click", closeSettingsModal);
document.querySelectorAll(".settings-tab-btn").forEach(btn => {
  btn.addEventListener("click", () => switchSettingsTab(btn.dataset.settingsTab));
});

// Settings -> Appearance & Granular Palette
document.querySelectorAll("#themeModeGroup .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    state.themeMode = btn.dataset.themeChoice === "dark" ? "dark" : "light";
    safeLocalSet("log_theme_mode", state.themeMode);
    applyThemeAndPalette();
  });
});

document.querySelectorAll("#cardColorModeGroup .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    if (state.mode !== "editing") return;
    state.data.project.cardColorMode = btn.dataset.cardColor === "full" ? "full" : "header";
    applyThemeAndPalette();
    renderTableOnly();
    scheduleAutoSave();
  });
});

document.querySelectorAll("#rowStyleGroup .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    state.rowStyle = btn.dataset.rowStyle === "classic" ? "classic" : "clean";
    safeLocalSet("log_row_style", state.rowStyle);
    applyThemeAndPalette();
    renderTableOnly();
  });
});

document.querySelectorAll("#densityGroup .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    state.density = btn.dataset.density === "compact" ? "compact" : "comfortable";
    safeLocalSet("log_table_density", state.density);
    applyThemeAndPalette();
    renderTableOnly();
  });
});

// Step 1: Primary Accent Auto-Generator
const primaryGenPicker = document.getElementById("primaryGenPicker");
const primaryGenHex = document.getElementById("primaryGenHex");
primaryGenPicker.addEventListener("input", e => {
  primaryGenHex.value = e.target.value.toUpperCase();
});
primaryGenHex.addEventListener("input", e => {
  const valid = normalizeHex(e.target.value, null);
  if (valid) primaryGenPicker.value = valid;
});
document.getElementById("generatePaletteBtn").addEventListener("click", () => {
  if (state.mode !== "editing") {
    showToast("Hold the edit lock to update the shared project palette.");
    return;
  }
  const primary = normalizeHex(primaryGenHex.value, primaryGenPicker.value);
  state.data.project.palette[state.themeMode] = generatePaletteFromPrimary(primary, state.themeMode);
  applyThemeAndPalette();
  scheduleAutoSave();
  showToast(`Generated complementary ${state.themeMode} palette from ${primary}.`);
});
document.getElementById("resetPaletteBtn").addEventListener("click", () => {
  if (state.mode !== "editing") {
    showToast("Hold the edit lock to reset the shared project palette.");
    return;
  }
  state.data.project.palette[state.themeMode] = state.themeMode === "dark"
    ? { ...DEFAULT_DARK_PALETTE }
    : { ...DEFAULT_LIGHT_PALETTE };
  applyThemeAndPalette();
  scheduleAutoSave();
  showToast(`Restored default ${state.themeMode} palette.`);
});

// Step 2: Granular Per-Color Picker & Hex Input Sync
const granularColorList = document.getElementById("granularColorList");
granularColorList.addEventListener("input", e => {
  if (state.mode !== "editing") return;
  const target = e.target;
  const pal = getActiveModePalette();

  if (target.dataset.colorKey) {
    const key = target.dataset.colorKey;
    const hex = normalizeHex(target.value, null);
    if (!hex) return;
    pal[key] = hex;
    const hexInput = granularColorList.querySelector(`input[data-hex-key="${key}"]`);
    if (hexInput) hexInput.value = hex;
    applyPaletteCssVarsOnly();
    scheduleAutoSave();
  } else if (target.dataset.hexKey) {
    const key = target.dataset.hexKey;
    const hex = normalizeHex(target.value, null);
    if (!hex) return;
    pal[key] = hex;
    const colorInput = granularColorList.querySelector(`input[data-color-key="${key}"]`);
    if (colorInput) colorInput.value = hex;
    applyPaletteCssVarsOnly();
    scheduleAutoSave();
  }
});

function applyPaletteCssVarsOnly() {
  const root = document.documentElement;
  const pal = getActiveModePalette();
  const [pr, pg, pb] = hexToRgb(pal.primary);
  const headerIsLight = relativeLuminance(pal.headerBg) > 0.45;

  root.style.setProperty("--accent", pal.primary);
  root.style.setProperty("--accent-ink", pickReadableInk(pal.primary));
  root.style.setProperty("--accent-tint", `rgba(${pr}, ${pg}, ${pb}, ${state.themeMode === "dark" ? 0.22 : 0.12})`);
  root.style.setProperty("--focus-ring", `rgba(${pr}, ${pg}, ${pb}, 0.30)`);
  root.style.setProperty("--header-bg", pal.headerBg);
  root.style.setProperty("--header-text", pal.headerText);
  root.style.setProperty("--header-sub", headerIsLight ? "rgba(15, 23, 42, 0.72)" : "rgba(255, 255, 255, 0.8)");
  root.style.setProperty("--header-control-bg", headerIsLight ? "rgba(15, 23, 42, 0.08)" : "rgba(255, 255, 255, 0.13)");
  root.style.setProperty("--header-control-border", headerIsLight ? "rgba(15, 23, 42, 0.22)" : "rgba(255, 255, 255, 0.28)");
  root.style.setProperty("--table-header-bg", pal.tableHeaderBg);
  root.style.setProperty("--table-header-text", pal.tableHeaderText);
  root.style.setProperty("--bg-canvas", pal.canvasBg);
  root.style.setProperty("--bg-surface", pal.surfaceBg);
  root.style.setProperty("--bg-elevated", pal.surfaceBg);
  root.style.setProperty("--border-strong", pal.borderColor);
  root.style.setProperty("--ink-primary", pal.textPrimary);
  root.style.setProperty("--ink-muted", pal.textMuted);
  root.style.setProperty("--st-complete-bg", pal.statusCompleteBg);
  root.style.setProperty("--st-complete-ink", pal.statusCompleteInk);
  root.style.setProperty("--st-overdue-bg", pal.statusOverdueBg);
  root.style.setProperty("--st-overdue-ink", pal.statusOverdueInk);
  root.style.setProperty("--st-soon-bg", pal.statusSoonBg);
  root.style.setProperty("--st-soon-ink", pal.statusSoonInk);
  root.style.setProperty("--st-progress-bg", pal.statusProgressBg);
  root.style.setProperty("--st-progress-ink", pal.statusProgressInk);
  root.style.setProperty("--st-open-bg", pal.statusOpenBg);
  root.style.setProperty("--st-open-ink", pal.statusOpenInk);
}

// Settings -> User & File
document.getElementById("settingsSaveUserBtn").addEventListener("click", async () => {
  const input = document.getElementById("settingsUserNameInput");
  const ok = await setAndPersistUserName(input.value);
  if (!ok) {
    input.focus();
    showToast("Enter your name or initials.");
    return;
  }
  if (state.mode === "editing") scheduleAutoSave();
  showToast(`Saved user identity: ${state.userName}.`);
});
document.getElementById("settingsUserNameInput").addEventListener("keydown", e => {
  if (e.key === "Enter") document.getElementById("settingsSaveUserBtn").click();
});
document.getElementById("settingsSwitchFileBtn").addEventListener("click", openConnectModal);
document.getElementById("settingsReleaseLockBtn").addEventListener("click", () => {
  closeSettingsModal();
  releaseLock();
});
document.getElementById("saveConfiguredHtmlBtn").addEventListener("click", saveConfiguredProjectHtml);

// Settings -> Shared Folder Paths & Folder Scanner
const subBaseInput = document.getElementById("subBaseInput");
const rfiBaseInput = document.getElementById("rfiBaseInput");

subBaseInput.addEventListener("input", e => {
  if (state.mode !== "editing") return;
  getProjectPaths().submittalsRoot = e.target.value;
  updatePathSummary();
  if (state.viewMode === "cards") renderTableOnly();
  scheduleAutoSave();
});
rfiBaseInput.addEventListener("input", e => {
  if (state.mode !== "editing") return;
  getProjectPaths().rfisRoot = e.target.value;
  updatePathSummary();
  if (state.viewMode === "cards") renderTableOnly();
  scheduleAutoSave();
});

document.querySelectorAll("[data-path-preset]").forEach(btn => {
  btn.addEventListener("click", () => {
    if (state.mode !== "editing") {
      showToast("Hold the edit lock to update shared project folder paths.");
      return;
    }
    const preset = btn.dataset.pathPreset;
    const paths = getProjectPaths();
    if (preset === "relative") {
      paths.submittalsRoot = "./";
      paths.rfisRoot = "./";
    } else if (preset === "split") {
      paths.submittalsRoot = "./Submittals/";
      paths.rfisRoot = "./RFIs/";
    } else if (preset === "unc") {
      paths.submittalsRoot = "\\\\Server\\Projects\\ProjectName\\Submittals\\";
      paths.rfisRoot = "\\\\Server\\Projects\\ProjectName\\RFIs\\";
    }
    subBaseInput.value = paths.submittalsRoot;
    rfiBaseInput.value = paths.rfisRoot;
    updatePathSummary();
    if (state.viewMode === "cards") renderTableOnly();
    scheduleAutoSave();
    showToast("Updated shared folder paths in project database.");
  });
});

document.getElementById("connectRootFolderBtn").addEventListener("click", () => connectFolderForLinks("root"));
document.getElementById("connectSubFolderBtn").addEventListener("click", () => connectFolderForLinks("submittals"));
document.getElementById("connectRfiFolderBtn").addEventListener("click", () => connectFolderForLinks("rfis"));
document.getElementById("settingsRefreshLinksBtn").addEventListener("click", () => refreshLinkedFiles({ interactive: true, silent: false }));
document.getElementById("refreshLinksBtn").addEventListener("click", () => refreshLinkedFiles({ interactive: true, silent: false }));

// Settings -> Dropdown Lists
document.getElementById("saveListsBtn").addEventListener("click", () => {
  if (state.mode !== "editing") {
    showToast("Hold the edit lock to customize shared project dropdown lists.");
    return;
  }
  const parseLines = id => String(document.getElementById(id).value || "")
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);
  state.data.project.lists = normalizeProjectLists({
    disciplines: parseLines("listInput_disciplines"),
    workStages: parseLines("listInput_workStages"),
    ballInCourt: parseLines("listInput_ballInCourt"),
    dispositions: parseLines("listInput_dispositions"),
  });
  updateListsUi();
  renderTableOnly();
  scheduleAutoSave();
  showToast("Saved custom dropdown lists to shared project database.");
});
document.getElementById("resetListsBtn").addEventListener("click", () => {
  if (state.mode !== "editing") {
    showToast("Hold the edit lock to reset shared project dropdown lists.");
    return;
  }
  state.data.project.lists = normalizeProjectLists(null);
  updateListsUi();
  renderTableOnly();
  scheduleAutoSave();
  showToast("Restored default dropdown lists.");
});

// Toolbar Undo / Redo Buttons
document.getElementById("undoBtn").addEventListener("click", performUndo);
document.getElementById("redoBtn").addEventListener("click", performRedo);

// Settings -> Backups
const backupScheduleSelect = document.getElementById("backupScheduleSelect");
backupScheduleSelect.value = state.backupSchedule;
document.getElementById("chooseBackupFolderBtn").addEventListener("click", chooseBackupFolder);
document.getElementById("reconnectBackupBtn").addEventListener("click", reconnectBackupFolder);
document.getElementById("snapshotNowBtn").addEventListener("click", () => takeBackupSnapshot("manual"));
document.getElementById("restoreBackupBtn").addEventListener("click", restoreFromBackup);
backupScheduleSelect.addEventListener("change", e => {
  state.backupSchedule = e.target.value;
  safeLocalSet("log_backup_schedule", state.backupSchedule);
  setupBackupInterval();
  showToast("Updated automatic backup schedule.");
});

// Connect Modal Wiring
document.getElementById("changeIdentityInlineBtn").addEventListener("click", () => {
  connectModalEditIdentity = true;
  updateIdentityUi();
  document.getElementById("userNameInput").focus();
});
document.getElementById("connectBtn").addEventListener("click", openConnectModal);
document.getElementById("closeConnectModalBtn").addEventListener("click", () => {
  if (state.mode === "disconnected") state.mode = "preview";
  closeConnectModal();
  renderAll();
});
document.getElementById("previewOfflineBtn").addEventListener("click", () => {
  if (state.mode === "disconnected") state.mode = "preview";
  closeConnectModal();
  renderAll();
});
document.getElementById("reconnectLastBtn").addEventListener("click", () => {
  if (state.storedFileHandle) connectToFileHandle(state.storedFileHandle);
});
document.getElementById("copyTargetPathBtn").addEventListener("click", () => {
  targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);
  if (!targetDatabaseInfo.fullPath) return;
  copyTextSilentSync(targetDatabaseInfo.fullPath);
  const btn = document.getElementById("copyTargetPathBtn");
  if (btn) {
    btn.textContent = "Copied!";
    setTimeout(() => { btn.textContent = "Copy Path"; }, 1800);
  }
  showToast("Database filepath copied — press Ctrl+V then Enter in the file dialog.");
});
document.getElementById("openSharedJsonBtn").addEventListener("click", async () => {
  targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);
  if (!hasFsApi) {
    if (targetDatabaseInfo.fullPath) copyTextSilentSync(targetDatabaseInfo.fullPath);
    document.getElementById("fallbackJsonInput").click();
    return;
  }
  if (!resolveUserNameSync()) return;
  if (targetDatabaseInfo.fullPath) {
    copyTextSilentSync(targetDatabaseInfo.fullPath);
    showToast("Database filepath copied — press Ctrl+V, then Enter in the file dialog.");
  }
  try {
    const [handle] = await window.showOpenFilePicker({
      id: buildPickerId(storageScope),
      types: [{ description: "Shared Log Database", accept: { "application/json": [".json"] } }],
    });
    await connectToFileHandle(handle);
  } catch (err) {
    if (err && err.name === "AbortError") return;
    console.warn("[McLogFace] Open database picker error:", err);
    showToast("Could not open selected database file.");
  }
});
document.getElementById("openReadOnlyBtn").addEventListener("click", async () => {
  targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);
  if (!hasFsApi) {
    if (targetDatabaseInfo.fullPath) copyTextSilentSync(targetDatabaseInfo.fullPath);
    document.getElementById("fallbackJsonInput").click();
    return;
  }
  if (targetDatabaseInfo.fullPath) {
    copyTextSilentSync(targetDatabaseInfo.fullPath);
    showToast("Database filepath copied — press Ctrl+V, then Enter in the file dialog.");
  }
  try {
    const [handle] = await window.showOpenFilePicker({
      id: buildPickerId(storageScope),
      types: [{ description: "Shared Log Database", accept: { "application/json": [".json"] } }],
    });
    await connectToFileHandle(handle, { readOnly: true });
  } catch (err) {
    if (err && err.name === "AbortError") return;
    console.warn("[McLogFace] Open Read-Only picker error:", err);
    showToast("Could not open selected database file.");
  }
});
document.getElementById("fallbackJsonInput").addEventListener("change", async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const parsed = normalizeLoadedJson(JSON.parse(await f.text()));
    const mismatch = checkDatabaseMismatch(projectConfig, parsed, f.name, targetDatabaseInfo);
    if (mismatch.mismatched) {
      const ok = window.confirm(
        `Database Mismatch Warning\n\n${mismatch.reasons.join("\n")}\n\nOpen "${f.name}" in Preview Mode anyway?`
      );
      if (!ok) {
        e.target.value = "";
        return;
      }
    }
    state.data = parsed;
    state.fileName = f.name;
    state.mode = "preview";
    clearHistoryStacks();
    closeConnectModal();
    renderAll();
    showToast(`Loaded ${f.name} in Preview Mode (use Edge/Chrome for live editing).`);
  } catch (_) {
    showToast("Invalid database file.");
  }
  e.target.value = "";
});
document.getElementById("createSharedJsonBtn").addEventListener("click", createNewSharedJson);
document.getElementById("createBlankSecondaryBtn").addEventListener("click", () => {
  const projLabel = projectConfig.projectName ? ` ("${projectConfig.projectName}")` : "";
  const ok = window.confirm(
    `This HTML is configured for an existing project${projLabel}.\n\nOnly create a new blank database if you are intentionally starting a brand-new database file. Continue?`
  );
  if (ok) createNewSharedJson();
});
{
  const connectModalEl = document.getElementById("connectModal");
  const connectDropZoneEl = document.getElementById("connectDropZone");
  let connectDragDepth = 0;
  connectModalEl.addEventListener("dragenter", e => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    connectDragDepth += 1;
    if (connectDropZoneEl) connectDropZoneEl.classList.add("dragover");
  });
  connectModalEl.addEventListener("dragover", e => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    if (connectDropZoneEl) connectDropZoneEl.classList.add("dragover");
  });
  connectModalEl.addEventListener("dragleave", e => {
    e.stopPropagation();
    connectDragDepth = Math.max(0, connectDragDepth - 1);
    if (connectDragDepth === 0 && connectDropZoneEl) {
      connectDropZoneEl.classList.remove("dragover");
    }
  });
  connectModalEl.addEventListener("drop", e => {
    e.preventDefault();
    e.stopPropagation();
    connectDragDepth = 0;
    dragDepth = 0;
    dragOverlay.classList.remove("visible");
    if (connectDropZoneEl) connectDropZoneEl.classList.remove("dragover");
    handleDroppedDatabase(e.dataTransfer);
  });
}
document.getElementById("releaseLockBtn").addEventListener("click", () => {
  closeAllPopovers();
  releaseLock();
});

// Project Name & Number inline editing
document.getElementById("projectNameInput").addEventListener("input", e => {
  if (state.mode !== "editing") return;
  state.data.project.name = e.target.value;
  if (state.fileHandle) persistLastProjectName(state.data.project.name);
  updateTopStatus();
  scheduleAutoSave();
});
document.getElementById("projectNumberInput").addEventListener("input", e => {
  if (state.mode !== "editing") return;
  state.data.project.number = e.target.value;
  updateTopStatus();
  scheduleAutoSave();
});

// Export Modal
const exportModal = document.getElementById("exportModal");
document.getElementById("exportBtn").addEventListener("click", () => {
  closeAllPopovers();
  document.getElementById("exportFilterRowWrap").style.display = hasActiveFilters() ? "flex" : "none";
  const subHidden = getHiddenColSet("submittals").size;
  const rfiHidden = getHiddenColSet("rfis").size;
  const curHidden = getHiddenColSet(state.activeTab).size;
  const noteEl = document.getElementById("exportHiddenColNote");
  const cbEl = document.getElementById("exportVisibleColsOnly");
  if (subHidden || rfiHidden) {
    noteEl.textContent = curHidden
      ? `(${curHidden} column${curHidden === 1 ? "" : "s"} hidden in current tab)`
      : `(${subHidden + rfiHidden} hidden across tabs)`;
    cbEl.checked = true;
  } else {
    noteEl.textContent = "(all columns currently visible)";
    cbEl.checked = false;
  }
  exportModal.classList.add("open");
});
const closeExport = () => exportModal.classList.remove("open");
document.getElementById("closeExportModalBtn").addEventListener("click", closeExport);
document.getElementById("cancelExportBtn").addEventListener("click", closeExport);

document.querySelectorAll('input[name="exportFormat"]').forEach(r => {
  r.addEventListener("change", () => {
    const isPdf = document.querySelector('input[name="exportFormat"]:checked').value === "pdf";
    document.getElementById("exportHintBox").innerHTML = isPdf
      ? 'Exports <strong>8.5" &times; 11" Landscape</strong> using your custom project colors, stronger title banner, status summary strip, and active Clean/Classic row shading.'
      : 'Creates a styled <strong>.xlsx workbook</strong> using your custom project palette, live KPI &amp; Days Left formulas, real Excel dates, dropdown validations, and conditional formatting.';
  });
});

function buildExportColumnsGetter() {
  const visibleOnly = Boolean(document.getElementById("exportVisibleColsOnly").checked);
  return tab => (visibleOnly ? getDisplayColumns(tab) : getVisibleColumns(tab));
}

document.getElementById("runExportBtn").addEventListener("click", async () => {
  const format = document.querySelector('input[name="exportFormat"]:checked').value;
  const scope = document.querySelector('input[name="exportScope"]:checked').value;
  const rowScope = hasActiveFilters()
    ? document.querySelector('input[name="exportRowScope"]:checked').value
    : "all";
  const getExportColumns = buildExportColumnsGetter();
  closeExport();
  if (format === "pdf") {
    exportPdfLandscape({
      data: state.data,
      activeTab: state.activeTab,
      scope,
      rowScope,
      rowStyle: state.rowStyle,
      getExportRows,
      getExportColumns,
      showToast,
    });
  } else {
    await exportExcelWorkbook({
      data: state.data,
      userName: state.userName,
      scope,
      rowScope,
      getExportRows,
      getExportColumns,
      showToast,
    });
  }
});

document.getElementById("offlinePrintBtn").addEventListener("click", () => {
  const scope = document.querySelector('input[name="exportScope"]:checked').value;
  const rowScope = hasActiveFilters()
    ? document.querySelector('input[name="exportRowScope"]:checked').value
    : "all";
  const getExportColumns = buildExportColumnsGetter();
  closeExport();
  exportViaBrowserPrint({
    data: state.data,
    scope,
    rowScope,
    rowStyle: state.rowStyle,
    getExportRows,
    getExportColumns,
  });
});

// CSV / Excel Paste Onboarding Import Modal
const csvImportModal = document.getElementById("csvImportModal");
let csvState = { targetTab: "submittals", headers: [], rows: [], mapping: {} };

function closeCsvImportModal() {
  csvImportModal.classList.remove("open");
}

function updateCsvPreviewAndMapping(reAutoMap = false) {
  const text = document.getElementById("csvPasteArea").value || "";
  const parsed = parseDelimitedText(text);
  csvState.headers = parsed.headers;
  csvState.rows = parsed.rows;

  const section = document.getElementById("csvMappingSection");
  const grid = document.getElementById("csvMappingGrid");
  const countBadge = document.getElementById("csvPreviewCount");
  const runBtn = document.getElementById("runCsvImportBtn");

  if (!parsed.headers.length || !parsed.rows.length) {
    section.style.display = "none";
    grid.innerHTML = "";
    countBadge.textContent = "0 rows ready";
    runBtn.disabled = true;
    return;
  }

  if (reAutoMap || Object.keys(csvState.mapping).length !== parsed.headers.length) {
    csvState.mapping = autoMapHeaders(parsed.headers, csvState.targetTab);
  }

  const targetCols = getVisibleColumns(csvState.targetTab).filter(c => c.type !== "computed");
  grid.innerHTML = parsed.headers.map((h, idx) => {
    const sample = parsed.rows.find(r => r[idx])?.[idx] || "";
    const selectedKey = csvState.mapping[idx] || "";
    const opts = [
      `<option value="">— Skip Column —</option>`,
      ...targetCols.map(c =>
        `<option value="${escapeHtml(c.key)}"${selectedKey === c.key ? " selected" : ""}>${escapeHtml(c.label)}</option>`
      ),
    ].join("");
    return `
      <div class="csv-map-item">
        <div class="csv-map-src" title="${escapeHtml(h)}${sample ? ` (e.g., ${escapeHtml(sample)})` : ""}">
          ${escapeHtml(h)}${sample ? ` <span style="font-weight:400;color:var(--ink-muted);">· ${escapeHtml(sample.slice(0, 26))}</span>` : ""}
        </div>
        <select class="field-select" style="height:28px;font-size:12px;" data-csv-col-idx="${idx}">${opts}</select>
      </div>`;
  }).join("");

  const previewRows = buildRowsFromDelimited(parsed.rows, csvState.mapping, csvState.targetTab);
  section.style.display = "block";
  const delimLabel = parsed.delimiter === "\t" ? "TSV / Excel" : "CSV";
  countBadge.textContent = `${previewRows.length} row${previewRows.length === 1 ? "" : "s"} ready (${delimLabel})`;
  runBtn.disabled = previewRows.length === 0;
}

function openCsvImportModal() {
  closeAllPopovers();
  if (state.mode !== "editing") {
    showToast("Connect and acquire the edit lock before importing CSV or Excel rows.");
    return;
  }
  csvState = { targetTab: state.activeTab, headers: [], rows: [], mapping: {} };
  document.querySelectorAll("#csvTargetGroup .seg-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.csvTarget === csvState.targetTab);
  });
  document.getElementById("csvPasteArea").value = "";
  document.getElementById("csvSkipDupsCheck").checked = true;
  updateCsvPreviewAndMapping(true);
  csvImportModal.classList.add("open");
  setTimeout(() => document.getElementById("csvPasteArea").focus(), 40);
}

document.getElementById("openCsvImportBtn").addEventListener("click", openCsvImportModal);
document.getElementById("closeCsvImportBtn").addEventListener("click", closeCsvImportModal);
document.getElementById("cancelCsvImportBtn").addEventListener("click", closeCsvImportModal);
document.querySelectorAll("#csvTargetGroup .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    csvState.targetTab = btn.dataset.csvTarget === "rfis" ? "rfis" : "submittals";
    document.querySelectorAll("#csvTargetGroup .seg-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.csvTarget === csvState.targetTab);
    });
    updateCsvPreviewAndMapping(true);
  });
});
document.getElementById("csvUploadFileBtn").addEventListener("click", () => {
  document.getElementById("csvFileInput").click();
});
document.getElementById("csvFileInput").addEventListener("change", async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    document.getElementById("csvPasteArea").value = await f.text();
    updateCsvPreviewAndMapping(true);
  } catch (_) {
    showToast("Could not read selected CSV/TSV file.");
  }
  e.target.value = "";
});
document.getElementById("csvPasteArea").addEventListener("input", () => updateCsvPreviewAndMapping(true));
document.getElementById("csvMappingGrid").addEventListener("change", e => {
  const sel = e.target.closest("select[data-csv-col-idx]");
  if (!sel) return;
  csvState.mapping[sel.dataset.csvColIdx] = sel.value;
  const previewRows = buildRowsFromDelimited(csvState.rows, csvState.mapping, csvState.targetTab);
  document.getElementById("csvPreviewCount").textContent = `${previewRows.length} row${previewRows.length === 1 ? "" : "s"} ready`;
  document.getElementById("runCsvImportBtn").disabled = previewRows.length === 0;
});
document.getElementById("runCsvImportBtn").addEventListener("click", () => {
  if (state.mode !== "editing") return;
  const built = buildRowsFromDelimited(csvState.rows, csvState.mapping, csvState.targetTab);
  if (!built.length) return;
  const target = csvState.targetTab;
  const skipDups = document.getElementById("csvSkipDupsCheck").checked;
  const idKey = target === "submittals" ? "submittalNo" : "rfiNo";
  const existingIds = new Set(
    (state.data[target] || []).map(r => String(r[idKey] || "").trim().toLowerCase()).filter(Boolean)
  );

  const toAdd = [];
  let skipped = 0;
  for (const row of built) {
    const numNorm = String(row[idKey] || "").trim().toLowerCase();
    if (skipDups && numNorm && existingIds.has(numNorm)) {
      skipped += 1;
      continue;
    }
    if (numNorm) existingIds.add(numNorm);
    toAdd.push(row);
  }

  if (!toAdd.length) {
    showToast(`All ${skipped} row${skipped === 1 ? "" : "s"} already exist in the log.`);
    return;
  }

  pushUndoSnapshot(`Import ${toAdd.length} ${target === "submittals" ? "Submittal" : "RFI"} row${toAdd.length === 1 ? "" : "s"}`);
  state.data[target].push(...toAdd);
  state.activeTab = target;
  closeCsvImportModal();
  renderTableOnly();
  scheduleAutoSave();
  showToast(
    `Imported ${toAdd.length} ${target === "submittals" ? "submittal" : "RFI"}${toAdd.length === 1 ? "" : "s"}${skipped ? ` (${skipped} duplicate${skipped === 1 ? "" : "s"} skipped)` : ""}.`,
    { undo: performUndo }
  );
});

// Turnaround & Bottleneck Metrics Modal
const metricsModal = document.getElementById("metricsModal");
const closeMetricsModal = () => metricsModal.classList.remove("open");

function renderMetricsBars(entries, colKey) {
  if (!entries.length) {
    return `<div style="font-size:12.5px;color:var(--ink-muted);padding:8px 0;">No open items — all clear!</div>`;
  }
  const maxCount = Math.max(...entries.map(e => e.count), 1);
  return entries.map(e => {
    const nonOverdue = Math.max(0, e.count - e.overdue);
    const overPct = Math.round((e.overdue / maxCount) * 100);
    const okPct = Math.round((nonOverdue / maxCount) * 100);
    const valAttr = e.label === "(Unassigned)" ? "" : e.label;
    return `
      <button type="button" class="metrics-bar-btn" data-metric-col="${escapeHtml(colKey)}" data-metric-val="${escapeHtml(valAttr)}" data-tooltip="Click to filter open items for ${escapeHtml(e.label)}">
        <div class="metrics-bar-head">
          <span>${escapeHtml(e.label)}</span>
          <span class="metrics-bar-counts">${e.count} open${e.overdue ? ` · <strong style="color:var(--st-overdue-ink);">${e.overdue} overdue</strong>` : ""}</span>
        </div>
        <div class="metrics-bar-track">
          ${e.overdue ? `<div class="metrics-bar-overdue" style="width:${overPct}%"></div>` : ""}
          ${nonOverdue ? `<div class="metrics-bar-fill" style="width:${okPct}%"></div>` : ""}
        </div>
      </button>`;
  }).join("");
}

function openMetricsModal() {
  closeAllPopovers();
  const isSub = state.activeTab === "submittals";
  const rows = state.data[state.activeTab] || [];
  const a = computeLogAnalytics(rows);
  document.getElementById("metricsModalSub").textContent =
    `${isSub ? "Submittals" : "RFIs"} · ${a.kpis.total} total (${a.openTotal} open, ${a.kpis.complete} complete)`;

  const fmtDays = v => (v === null ? "—" : `${v}d`);
  const fmtPct = v => (v === null ? "—" : `${v}%`);

  document.getElementById("metricsModalBody").innerHTML = `
    <div class="metrics-kpi-grid">
      <div class="metrics-kpi-card">
        <span class="fact-label">Avg Total Turnaround</span>
        <span class="metrics-kpi-val">${fmtDays(a.avgTotalTurnaround)}</span>
        <span class="metrics-kpi-sub">${a.totalTurnaroundCount ? `From ${a.totalTurnaroundCount} returned item${a.totalTurnaroundCount === 1 ? "" : "s"}` : "Needs Rec'd &amp; Returned dates"}</span>
      </div>
      <div class="metrics-kpi-card">
        <span class="fact-label">Avg Consultant Review</span>
        <span class="metrics-kpi-val">${fmtDays(a.avgConsultantTurnaround)}</span>
        <span class="metrics-kpi-sub">${a.consultantCount ? `From ${a.consultantCount} consultant cycle${a.consultantCount === 1 ? "" : "s"}` : "Needs Fwd &amp; Rec'd Consultant dates"}</span>
      </div>
      <div class="metrics-kpi-card">
        <span class="fact-label">On-Time Return Rate</span>
        <span class="metrics-kpi-val">${fmtPct(a.onTimeRate)}</span>
        <span class="metrics-kpi-sub">${a.onTimeEligible ? `${a.onTimeCount} of ${a.onTimeEligible} returned by Due Date` : "Needs Due &amp; Returned dates"}</span>
      </div>
      <div class="metrics-kpi-card">
        <span class="fact-label">Open / Overdue</span>
        <span class="metrics-kpi-val">${a.openTotal} <span style="font-size:14px;color:${a.kpis.overdue ? "var(--st-overdue-ink)" : "var(--ink-muted)"};">/ ${a.kpis.overdue} late</span></span>
        <span class="metrics-kpi-sub">${a.kpis.soon} due within 3 days</span>
      </div>
    </div>

    <div class="metrics-section-grid">
      <div class="metrics-panel">
        <div class="fact-label">Open Items by Ball in Court (Click to Filter)</div>
        ${renderMetricsBars(a.openByBallInCourt, "ballInCourt")}
      </div>
      <div class="metrics-panel">
        <div class="fact-label">Open Items by Discipline (Click to Filter)</div>
        ${renderMetricsBars(a.openByDiscipline, "discipline")}
      </div>
    </div>`;

  metricsModal.classList.add("open");
}

document.getElementById("metricsBtn").addEventListener("click", openMetricsModal);
document.getElementById("closeMetricsBtn").addEventListener("click", closeMetricsModal);
document.getElementById("doneMetricsBtn").addEventListener("click", closeMetricsModal);
document.getElementById("metricsModalBody").addEventListener("click", e => {
  const btn = e.target.closest("button[data-metric-col]");
  if (!btn) return;
  const col = btn.dataset.metricCol;
  const val = btn.dataset.metricVal;
  closeMetricsModal();
  state.activeStatuses = new Set(["overdue", "soon", "progress", "open"]);
  persistActiveStatuses();
  state.search = "";
  document.getElementById("searchInput").value = "";
  state.columnFilters = { [col]: new Set([val]) };
  clearBulkSelection();
  renderTableOnly();
  showToast(`Filtered open items: ${val || "(Blank)"}.`);
});

// Positive Multi-Select Status Strip Filtering + Open Only Preset (Persisted)
document.querySelectorAll(".status-chip").forEach(chip => {
  chip.addEventListener("click", () => {
    const k = chip.dataset.kpi;
    if (k === "open-only") {
      state.activeStatuses = new Set(["overdue", "soon", "progress", "open"]);
    } else {
      state.activeStatuses = toggleStatusSelection(state.activeStatuses, k);
    }
    persistActiveStatuses();
    renderTableOnly();
  });
});

// Tabs, View Mode & Search Controls
document.getElementById("tabSubmittals").addEventListener("click", () => {
  state.activeTab = "submittals";
  state.sort = { key: null, dir: 1 };
  state.columnFilters = {};
  clearBulkSelection();
  closeColFilterPopover();
  renderTableOnly();
});
document.getElementById("tabRfis").addEventListener("click", () => {
  state.activeTab = "rfis";
  state.sort = { key: null, dir: 1 };
  state.columnFilters = {};
  clearBulkSelection();
  closeColFilterPopover();
  renderTableOnly();
});
document.querySelectorAll("#viewModeToggle .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const nextView = btn.dataset.view;
    if (!nextView || nextView === state.viewMode) return;
    state.viewMode = nextView;
    safeLocalSet("log_view_mode", state.viewMode);
    closeColFilterPopover();
    renderTableOnly();
  });
});
document.getElementById("expandSubfoldersBtn").addEventListener("click", () => {
  state.subfoldersExpanded = !state.subfoldersExpanded;
  document.getElementById("expandSubfoldersBtn").textContent = state.subfoldersExpanded ? "Collapse Subfolders" : "Expand Subfolders";
  renderTableOnly();
});
document.getElementById("searchInput").addEventListener("input", e => {
  state.search = e.target.value;
  renderTableOnly();
});
document.getElementById("clearFiltersBtn").addEventListener("click", () => {
  state.activeStatuses = new Set(ALL_STATUS_KEYS);
  persistActiveStatuses();
  state.search = "";
  state.columnFilters = {};
  document.getElementById("searchInput").value = "";
  closeColFilterPopover();
  renderTableOnly();
});

// + Add Row
document.getElementById("addRowBtn").addEventListener("click", () => {
  if (state.mode !== "editing") return;
  const isSub = state.activeTab === "submittals";
  pushUndoSnapshot(isSub ? "Add Submittal" : "Add RFI");
  const newRow = isSub ? {
    id: genRowId("sub"), submittalNo: "", specSection: "", rev: "000", description: "",
    discipline: "ARCH", workStage: "Not Started", ballInCourt: "Architect",
    receivedFromCm: "", dueDate: "", fwdConsultant: "", recdConsultant: "", returnedToCm: "",
    disposition: "Pending", remarks: "", files: [],
  } : {
    id: genRowId("rfi"), rfiNo: "", subject: "",
    discipline: "ARCH", workStage: "Not Started", ballInCourt: "Architect",
    receivedFromCm: "", dueDate: "", fwdConsultant: "", recdConsultant: "", returnedToCm: "",
    remarks: "", files: [],
  };
  state.data[state.activeTab].push(newRow);
  if (hasActiveFilters()) {
    state.activeStatuses = new Set(ALL_STATUS_KEYS);
    persistActiveStatuses();
    state.search = "";
    state.columnFilters = {};
    document.getElementById("searchInput").value = "";
  }
  renderTableOnly();
  scheduleAutoSave();
  if (state.viewMode === "cards") {
    openEditItemModal(newRow.id);
  } else {
    const firstInput = document.querySelector(`tr[data-id="${newRow.id}"] input.cell-input`);
    if (firstInput) firstInput.focus();
  }
});

// Table Delegation: Sort, Excel Header Filter, Column Resize, Row Checkboxes, Drag/Shift/Ctrl Cell Selection, Keyboard Nav, Inline Edits
const tableContainer = document.getElementById("tableContainer");
let activeColResize = null;

tableContainer.addEventListener("dblclick", e => {
  const handle = e.target.closest(".col-resize-handle");
  if (!handle) return;
  const colKey = handle.dataset.resizeCol;
  const tab = state.activeTab;
  const cols = getDisplayColumns(tab);
  const colIdx = cols.findIndex(c => c.key === colKey);
  if (colIdx === -1) return;
  const col = cols[colIdx];
  const fitPx = computeAutoFitWidthPx(tab, col, getFilteredRows(tab), colIdx);
  if (!state.colWidths[tab]) state.colWidths[tab] = {};
  state.colWidths[tab][colKey] = `${fitPx}px`;
  saveColWidths();
  renderTableOnly();
  showToast(`Auto-fitted "${col.label}" to ${fitPx}px.`);
});

tableContainer.addEventListener("click", e => {
  const filterBtn = e.target.closest("button[data-filter-col]");
  if (filterBtn) {
    e.stopPropagation();
    const colKey = filterBtn.dataset.filterCol;
    if (colFilterPopover.classList.contains("open") && state.activeFilterCol === colKey) {
      closeColFilterPopover();
    } else {
      openColFilterPopover(colKey, filterBtn);
    }
    return;
  }

  const sortBtn = e.target.closest("button[data-sort]");
  if (sortBtn) {
    const key = sortBtn.dataset.sort;
    if (state.sort.key === key) state.sort.dir *= -1;
    else state.sort = { key, dir: 1 };
    renderTableOnly();
    return;
  }

  const rowCheck = e.target.closest("input.row-check[data-row-id]");
  if (rowCheck) {
    const rowId = rowCheck.dataset.rowId;
    const rowIndex = parseInt(rowCheck.dataset.rowIndex, 10);
    const visible = getFilteredRows(state.activeTab);

    if (e.shiftKey && state.lastRowCheckIndex !== null) {
      const lo = Math.min(state.lastRowCheckIndex, rowIndex);
      const hi = Math.max(state.lastRowCheckIndex, rowIndex);
      for (let i = lo; i <= hi; i++) {
        if (visible[i]) state.selectedRowIds.add(visible[i].id);
      }
    } else if (rowCheck.checked) {
      state.selectedRowIds.add(rowId);
    } else {
      state.selectedRowIds.delete(rowId);
    }
    state.lastRowCheckIndex = rowIndex;
    updateSelectionVisuals();
    return;
  }

  const actionBtn = e.target.closest("button[data-action]");
  if (actionBtn) {
    handleRowAction(actionBtn.dataset.action, actionBtn.dataset.id);
  }
});

// Column Header Drag Resize + Excel-Style Shift/Ctrl Click & Drag Cell Selection
tableContainer.addEventListener("mousedown", e => {
  if (e.button !== 0) return;

  const resizeHandle = e.target.closest(".col-resize-handle");
  if (resizeHandle) {
    e.preventDefault();
    e.stopPropagation();
    const th = resizeHandle.closest("th");
    const table = resizeHandle.closest("table");
    if (!th || !table) return;
    const colKey = resizeHandle.dataset.resizeCol;
    const colEl = table.querySelector(`col[data-col-key="${colKey}"]`);
    const startW = Math.round(th.getBoundingClientRect().width);
    activeColResize = {
      colKey,
      table,
      colEl,
      th,
      handle: resizeHandle,
      startX: e.clientX,
      startW,
      startTableMinW: parsePxWidth(table.style.minWidth, Math.round(table.getBoundingClientRect().width)),
      currentW: startW,
    };
    resizeHandle.classList.add("resizing");
    document.body.classList.add("col-resizing");
    return;
  }

  if (state.mode !== "editing") return;
  const td = e.target.closest("tbody td[data-col-key]");
  if (!td) return;
  const colKey = td.dataset.colKey;
  const col = getVisibleColumns(state.activeTab).find(c => c.key === colKey);
  if (!col || col.type === "computed") return;

  const cellInfo = {
    rowId: td.dataset.rowId,
    colKey,
    rowIndex: parseInt(td.dataset.rowIndex, 10),
    colIndex: parseInt(td.dataset.colIndex, 10),
  };

  if (e.shiftKey && state.selectionAnchor) {
    e.preventDefault();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    selectCellRange(state.selectionAnchor, cellInfo);
    updateSelectionVisuals();
    return;
  }

  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const mapKey = `${cellInfo.rowId}::${cellInfo.colKey}`;
    if (state.selectedCells.has(mapKey)) state.selectedCells.delete(mapKey);
    else state.selectedCells.set(mapKey, cellInfo);
    state.selectionAnchor = cellInfo;
    updateSelectionVisuals();
    return;
  }

  // Plain mousedown: anchor here and enable drag-select if pointer crosses into another cell
  state.selectionAnchor = cellInfo;
  state.isDraggingCells = true;
  state.dragMoved = false;
  if (state.selectedCells.size >= 2) {
    state.selectedCells.clear();
    updateSelectionVisuals();
  }
});

window.addEventListener("mousemove", e => {
  if (!activeColResize) return;
  const nextW = Math.max(52, Math.round(activeColResize.startW + (e.clientX - activeColResize.startX)));
  const delta = nextW - activeColResize.startW;
  activeColResize.currentW = nextW;
  if (activeColResize.colEl) activeColResize.colEl.style.width = `${nextW}px`;
  activeColResize.th.style.width = `${nextW}px`;
  activeColResize.table.style.minWidth = `${Math.max(400, activeColResize.startTableMinW + delta)}px`;
});

tableContainer.addEventListener("mouseover", e => {
  if (!state.isDraggingCells || !state.selectionAnchor) return;
  const td = e.target.closest("tbody td[data-col-key]");
  if (!td) return;
  const rowIndex = parseInt(td.dataset.rowIndex, 10);
  const colIndex = parseInt(td.dataset.colIndex, 10);
  if (rowIndex === state.selectionAnchor.rowIndex && colIndex === state.selectionAnchor.colIndex && !state.dragMoved) {
    return;
  }
  state.dragMoved = true;
  tableContainer.classList.add("selecting");
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  selectCellRange(state.selectionAnchor, {
    rowId: td.dataset.rowId,
    colKey: td.dataset.colKey,
    rowIndex,
    colIndex,
  });
  updateSelectionVisuals();
});

window.addEventListener("mouseup", () => {
  if (activeColResize) {
    const tab = state.activeTab;
    if (!state.colWidths[tab]) state.colWidths[tab] = {};
    state.colWidths[tab][activeColResize.colKey] = `${activeColResize.currentW}px`;
    saveColWidths();
    activeColResize.handle.classList.remove("resizing");
    document.body.classList.remove("col-resizing");
    activeColResize = null;
    autoSizeAllTextareas();
  }
  if (!state.isDraggingCells) return;
  state.isDraggingCells = false;
  tableContainer.classList.remove("selecting");
});

function focusAdjacentCell(td, rowDelta) {
  if (!td) return;
  const rowIndex = parseInt(td.dataset.rowIndex, 10);
  const colKey = td.dataset.colKey;
  if (!Number.isFinite(rowIndex) || !colKey) return;
  const targetTd = tableContainer.querySelector(`tbody td[data-row-index="${rowIndex + rowDelta}"][data-col-key="${colKey}"]`);
  if (!targetTd) return;
  const focusable = targetTd.querySelector("input, select, textarea");
  if (focusable && !focusable.disabled) {
    focusable.focus();
    if (focusable.select && focusable.tagName === "INPUT") focusable.select();
  }
}

tableContainer.addEventListener("keydown", e => {
  const el = e.target;
  if (!el || !el.dataset || !el.dataset.key) return;
  const td = el.closest("td[data-col-key]");

  // Quick date shortcut: pressing 't' on an empty/fully selected date cell stamps today's MM/DD/YYYY
  if (
    state.mode === "editing" &&
    el.matches("input.date-input") &&
    !e.ctrlKey && !e.metaKey && !e.altKey &&
    e.key.toLowerCase() === "t"
  ) {
    const allSelected = el.selectionStart === 0 && el.selectionEnd === el.value.length;
    if (el.value.trim() === "" || allSelected) {
      e.preventDefault();
      el.value = formatTodayDate();
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
  }

  // Excel-style vertical navigation: Enter / Shift+Enter / ArrowUp / ArrowDown
  if (e.key === "Enter") {
    if (el.tagName === "TEXTAREA" && (e.shiftKey || e.altKey)) return; // Allow multiline inside remarks/description
    e.preventDefault();
    if (DATE_KEYS.includes(el.dataset.key)) {
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    focusAdjacentCell(td, e.shiftKey ? -1 : 1);
  } else if (e.key === "ArrowDown" && el.tagName !== "SELECT") {
    if (el.tagName === "TEXTAREA" && el.selectionEnd < el.value.length) return;
    e.preventDefault();
    focusAdjacentCell(td, 1);
  } else if (e.key === "ArrowUp" && el.tagName !== "SELECT") {
    if (el.tagName === "TEXTAREA" && el.selectionStart > 0) return;
    e.preventDefault();
    focusAdjacentCell(td, -1);
  }
});

tableContainer.addEventListener("focusin", e => {
  const el = e.target;
  if (!el || !el.matches) return;
  if (el.matches("input.date-input") && !el.disabled) {
    el.placeholder = "MM/DD/YYYY";
  }
  if (state.mode === "editing" && el.dataset && el.dataset.id && el.dataset.key && !el.disabled) {
    const col = getVisibleColumns(state.activeTab).find(c => c.key === el.dataset.key);
    capturePendingCellSnapshot(el, `Edit ${col ? col.label : el.dataset.key}`);
  }
});

tableContainer.addEventListener("focusout", e => {
  const el = e.target;
  if (el && el.matches && el.matches("input.date-input")) {
    el.placeholder = "--";
  }
  clearPendingCellSnapshot(el);
});

tableContainer.addEventListener("input", e => {
  if (state.mode !== "editing") return;
  const el = e.target;
  if (!el.dataset.id || !el.dataset.key) return;
  const row = state.data[state.activeTab].find(r => r.id === el.dataset.id);
  if (!row) return;
  commitPendingCellSnapshot(el, `Edit ${el.dataset.key}`);
  row[el.dataset.key] = el.value;
  if (!supportsFieldSizing && el.tagName === "TEXTAREA") {
    const minH = state.density === "compact" ? 34 : 40;
    el.style.height = "auto";
    el.style.height = `${Math.max(minH, el.scrollHeight)}px`;
  }
  scheduleAutoSave();
});

tableContainer.addEventListener("change", e => {
  if (state.mode !== "editing") return;
  const el = e.target;
  if (!el.dataset.id || !el.dataset.key) return;
  const row = state.data[state.activeTab].find(r => r.id === el.dataset.id);
  if (!row) return;
  const key = el.dataset.key;
  const col = getVisibleColumns(state.activeTab).find(c => c.key === key);
  commitPendingCellSnapshot(el, `Edit ${col ? col.label : key}`);
  if (DATE_KEYS.includes(key)) {
    row[key] = normalizeDate(el.value);
    if (el.value !== row[key]) el.value = row[key];
  } else {
    row[key] = el.value;
  }
  if (key === "returnedToCm" && row[key].trim() !== "" && row.ballInCourt === "Architect") {
    row.ballInCourt = "Closed";
  }
  if (el.tagName === "SELECT") {
    capturePendingCellSnapshot(el, `Edit ${col ? col.label : key}`);
  }

  if (hasActiveFilters() || state.sort.key) renderTableOnly();
  else updateRowInPlace(row);
  scheduleAutoSave();
});

// Shared Row / Card Action Handler
function handleRowAction(action, id) {
  const list = state.data[state.activeTab];
  const idx = list.findIndex(r => r.id === id);
  if (idx === -1) return;

  if (action === "inspect") {
    const cached = state.rawTextCache[id];
    if (!cached) return;
    document.getElementById("drawerTitle").textContent = list[idx].submittalNo || list[idx].rfiNo || "Imported PDF Text";
    document.getElementById("drawerSub").textContent = cached.filename;
    document.getElementById("drawerBody").innerHTML = `
      <div><h4 style="margin:0 0 6px;font-size:12px;text-transform:uppercase;color:var(--ink-muted);">Page 1</h4><pre class="raw-pre">${escapeHtml(cached.page1 || "(No text)")}</pre></div>
      <div><h4 style="margin:0 0 6px;font-size:12px;text-transform:uppercase;color:var(--ink-muted);">Page 2</h4><pre class="raw-pre">${escapeHtml(cached.page2 || "(No text)")}</pre></div>`;
    document.getElementById("inspectorBackdrop").classList.add("open");
    return;
  }

  if (state.mode !== "editing") return;

  if (action === "edit") {
    openEditItemModal(id);
  } else if (action === "resubmit" && state.activeTab === "submittals") {
    const sourceRow = list[idx];
    const oldRev = sourceRow.rev || "prior";
    pushUndoSnapshot(`Resubmit ${sourceRow.submittalNo || "Submittal"}`);
    const newRow = createResubmissionRow(sourceRow, list, { closeSuperseded: true });
    list.splice(idx + 1, 0, newRow);
    renderTableOnly();
    scheduleAutoSave();
    showToast(`Created ${newRow.submittalNo || `Rev ${newRow.rev}`} (marked Rev ${oldRev} closed/superseded).`, {
      undo: performUndo,
    });
  } else if (action === "duplicate") {
    pushUndoSnapshot(`Duplicate ${list[idx].submittalNo || list[idx].rfiNo || "Item"}`);
    const copy = deepClone(list[idx]);
    copy.id = genRowId(state.activeTab === "submittals" ? "sub" : "rfi");
    list.splice(idx + 1, 0, copy);
    renderTableOnly();
    scheduleAutoSave();
    showToast("Duplicated item.", { undo: performUndo });
  } else if (action === "delete") {
    const targetName = list[idx].submittalNo || list[idx].rfiNo || "item";
    pushUndoSnapshot(`Delete ${targetName}`);
    list.splice(idx, 1);
    state.selectedRowIds.delete(id);
    renderTableOnly();
    scheduleAutoSave();
    showToast(`Deleted ${targetName}.`, { undo: performUndo });
  }
}

// Cards Actions, Revision Chain Filter, Inline Quick-Status Controls & Copy Path
function copyTextToClipboard(text, toastPrefix = "Copied path: ") {
  const done = () => showToast(`${toastPrefix}${text}`);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopyText(text, done));
  } else {
    fallbackCopyText(text, done);
  }
}

function fallbackCopyText(text, cb) {
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); } catch (_) {}
  ta.remove();
  if (cb) cb();
}

const cardsContainerEl = document.getElementById("cardsContainer");

cardsContainerEl.addEventListener("click", e => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  if (btn.dataset.action === "copy-path") {
    copyTextToClipboard(btn.dataset.path || "");
    return;
  }
  if (btn.dataset.action === "filter-chain") {
    const baseKey = btn.dataset.baseKey || "";
    if (baseKey) {
      state.activeStatuses = new Set(ALL_STATUS_KEYS);
      persistActiveStatuses();
      state.search = baseKey;
      document.getElementById("searchInput").value = baseKey;
      renderTableOnly();
      showToast(`Showing full revision chain for ${baseKey}.`);
    }
    return;
  }
  handleRowAction(btn.dataset.action, btn.dataset.id);
});

cardsContainerEl.addEventListener("focusin", e => {
  const el = e.target;
  if (!el || !el.matches) return;
  if (el.matches("input.date-input") && !el.disabled) {
    el.placeholder = "MM/DD/YYYY";
  }
  if (state.mode === "editing" && !el.disabled) {
    if (el.dataset && el.dataset.cardRemarksId) {
      capturePendingCellSnapshot(el, "Edit Remarks");
    } else if (el.dataset && el.dataset.cardField) {
      capturePendingCellSnapshot(el, `Edit ${el.dataset.cardField}`);
    }
  }
});

cardsContainerEl.addEventListener("focusout", e => {
  const el = e.target;
  if (el && el.matches && el.matches("input.date-input")) {
    el.placeholder = "--";
  }
  clearPendingCellSnapshot(el);
});

cardsContainerEl.addEventListener("keydown", e => {
  const el = e.target;
  if (
    state.mode === "editing" &&
    el && el.matches && el.matches("input.card-date-input") &&
    !e.ctrlKey && !e.metaKey && !e.altKey &&
    e.key.toLowerCase() === "t"
  ) {
    const allSelected = el.selectionStart === 0 && el.selectionEnd === el.value.length;
    if (el.value.trim() === "" || allSelected) {
      e.preventDefault();
      el.value = formatTodayDate();
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
});

cardsContainerEl.addEventListener("change", e => {
  if (state.mode !== "editing") return;
  const el = e.target.closest("[data-card-field]");
  if (!el) return;
  const row = (state.data[state.activeTab] || []).find(r => r.id === el.dataset.id);
  if (!row) return;
  const field = el.dataset.cardField;
  commitPendingCellSnapshot(el, `Edit ${field}`);
  if (DATE_KEYS.includes(field)) {
    row[field] = normalizeDate(el.value);
    if (el.value !== row[field]) el.value = row[field];
  } else {
    row[field] = el.value;
  }
  if (field === "returnedToCm" && row[field].trim() !== "" && row.ballInCourt === "Architect") {
    row.ballInCourt = "Closed";
  }
  clearPendingCellSnapshot(el);
  renderTableOnly();
  scheduleAutoSave();
});

cardsContainerEl.addEventListener("input", e => {
  if (state.mode !== "editing") return;
  const ta = e.target.closest("textarea[data-card-remarks-id]");
  if (!ta) return;
  const row = (state.data[state.activeTab] || []).find(r => r.id === ta.dataset.cardRemarksId);
  if (!row) return;
  commitPendingCellSnapshot(ta, "Edit Remarks");
  row.remarks = ta.value;
  if (!supportsFieldSizing) {
    ta.style.height = "auto";
    ta.style.height = `${Math.max(22, ta.scrollHeight)}px`;
  }
  scheduleAutoSave();
});

// Quick-Edit Modal (used in Cards view)
function openEditItemModal(id) {
  if (state.mode !== "editing") return;
  const list = state.data[state.activeTab];
  const row = list.find(r => r.id === id);
  if (!row) return;

  state.editingCardId = id;
  const isSub = state.activeTab === "submittals";
  const cols = getVisibleColumns(state.activeTab).filter(c => c.type !== "computed");
  document.getElementById("editItemModalTitle").textContent =
    `Edit ${isSub ? "Submittal" : "RFI"}${row.submittalNo || row.rfiNo ? ` — ${row.submittalNo || row.rfiNo}` : ""}`;

  document.getElementById("editItemFields").innerHTML = cols.map(col => {
    const val = row[col.key] ?? "";
    const spanCls = col.type === "textarea" ? " span-2" : "";
    if (col.type === "select") {
      const opts = getColumnOptions(col, val).map(o =>
        `<option value="${escapeHtml(o)}"${val === o ? " selected" : ""}>${escapeHtml(o || "—")}</option>`
      ).join("");
      return `
        <div class="field-group${spanCls}">
          <label for="editField_${col.key}">${escapeHtml(col.label)}</label>
          <select id="editField_${col.key}" class="field-select" data-edit-key="${col.key}">${opts}</select>
        </div>`;
    }
    if (col.type === "textarea") {
      return `
        <div class="field-group${spanCls}">
          <label for="editField_${col.key}">${escapeHtml(col.label)}</label>
          <textarea id="editField_${col.key}" class="edit-textarea" data-edit-key="${col.key}">${escapeHtml(val)}</textarea>
        </div>`;
    }
    const isDateCol = col.type === "date";
    const displayVal = (isDateCol && isDatePlaceholder(val)) ? "" : val;
    const ph = isDateCol ? "--" : "";
    return `
      <div class="field-group${spanCls}">
        <label for="editField_${col.key}">${escapeHtml(col.label)}</label>
        <input id="editField_${col.key}" class="field-input${col.mono ? " mono-input" : ""}${isDateCol ? " date-input" : ""}" type="text" value="${escapeHtml(displayVal)}" placeholder="${ph}" autocomplete="off" spellcheck="false" data-edit-key="${col.key}" />
      </div>`;
  }).join("");

  document.querySelectorAll("#editItemFields input.date-input").forEach(inp => {
    inp.addEventListener("focus", () => { inp.placeholder = "MM/DD/YYYY"; });
    inp.addEventListener("blur", () => { inp.placeholder = "--"; });
  });

  document.getElementById("editItemModal").classList.add("open");
}

function closeEditItemModal() {
  state.editingCardId = null;
  document.getElementById("editItemModal").classList.remove("open");
}

function saveEditItemModal() {
  if (state.mode !== "editing" || !state.editingCardId) return;
  const list = state.data[state.activeTab];
  const row = list.find(r => r.id === state.editingCardId);
  if (!row) {
    closeEditItemModal();
    return;
  }

  pushUndoSnapshot(`Edit ${row.submittalNo || row.rfiNo || "Item"}`);
  document.querySelectorAll("#editItemFields [data-edit-key]").forEach(el => {
    const key = el.dataset.editKey;
    if (DATE_KEYS.includes(key)) {
      row[key] = normalizeDate(el.value);
    } else {
      row[key] = el.value;
    }
  });
  if (hasCompletedDate(row.returnedToCm) && row.ballInCourt === "Architect") {
    row.ballInCourt = "Closed";
  }

  closeEditItemModal();
  renderTableOnly();
  scheduleAutoSave();
  showToast(`Saved changes to ${row.submittalNo || row.rfiNo || "item"}.`, { undo: performUndo });
}

document.getElementById("closeEditItemBtn").addEventListener("click", closeEditItemModal);
document.getElementById("cancelEditItemBtn").addEventListener("click", closeEditItemModal);
document.getElementById("saveEditItemBtn").addEventListener("click", saveEditItemModal);

// Global Window Drag-and-Drop PDF Overlay + Compact Import Popover
const pdfInput = document.getElementById("pdfFileInput");
const dragOverlay = document.getElementById("dragOverlay");

document.getElementById("browsePdfBtn").addEventListener("click", () => {
  closeAllPopovers();
  if (state.mode !== "editing") {
    handlePdfFiles([]);
    return;
  }
  pdfInput.click();
});
document.querySelectorAll("#intakeModeGroup .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#intakeModeGroup .seg-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.intakeMode = btn.dataset.mode;
  });
});
pdfInput.addEventListener("change", e => {
  if (e.target.files.length) handlePdfFiles(e.target.files);
  pdfInput.value = "";
});

window.addEventListener("dragenter", e => {
  if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
  e.preventDefault();
  dragDepth += 1;
  const connectOpen = document.getElementById("connectModal").classList.contains("open");
  if (state.mode === "editing" && !connectOpen) dragOverlay.classList.add("visible");
});
window.addEventListener("dragover", e => {
  if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
  e.preventDefault();
});
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dragOverlay.classList.remove("visible");
});
window.addEventListener("drop", e => {
  e.preventDefault();
  dragDepth = 0;
  dragOverlay.classList.remove("visible");
  const files = Array.from(e.dataTransfer?.files || []);
  if (!files.length) return;
  const connectOpen = document.getElementById("connectModal").classList.contains("open");
  const hasJson = files.some(f => /\.json$/i.test(f.name) || f.type === "application/json");
  if (!APP_CONFIG.isDemo && (connectOpen || (hasJson && state.mode !== "editing"))) {
    handleDroppedDatabase(e.dataTransfer);
    return;
  }
  handlePdfFiles(files);
});

// Inspector Drawer & Keyboard Shortcuts (Escape, Ctrl+D Fill Down, Delete Clear, Ctrl+C Copy, Enter Reconnect)
const closeDrawer = () => document.getElementById("inspectorBackdrop").classList.remove("open");
document.getElementById("closeDrawerBtn").addEventListener("click", closeDrawer);
document.getElementById("inspectorBackdrop").addEventListener("click", e => {
  if (e.target.id === "inspectorBackdrop") closeDrawer();
});

document.addEventListener("keydown", e => {
  const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);

  if (e.key === "Escape") {
    if (document.getElementById("pdfReviewModal").classList.contains("open")) {
      document.getElementById("closePdfReviewBtn").click();
      return;
    }
    if (document.getElementById("dupModal").classList.contains("open")) {
      document.getElementById("dupSkipBtn").click();
      return;
    }
    closeDrawer();
    closeAllPopovers();
    closeExport();
    closeCsvImportModal();
    closeMetricsModal();
    closeSettingsModal();
    closeEditItemModal();
    closeBulkEditModal();
    if (state.selectedCells.size > 0 || state.selectedRowIds.size > 0) clearBulkSelection();
    if (state.mode !== "disconnected") closeConnectModal();
    return;
  }

  if (state.mode === "editing" && !isTyping && (e.ctrlKey || e.metaKey) && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) {
      e.preventDefault();
      performUndo();
      return;
    }
    if (k === "y" || (k === "z" && e.shiftKey)) {
      e.preventDefault();
      performRedo();
      return;
    }
  }

  if (
    e.key === "Enter" &&
    state.mode === "reconnect_ready" &&
    state.storedFileHandle &&
    document.activeElement === document.body
  ) {
    connectToFileHandle(state.storedFileHandle);
    return;
  }

  if (state.mode === "editing" && state.viewMode === "table" && state.selectedCells.size >= 2 && !isTyping) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      fillDownSelectedCells();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      applyValueToSelectedCells("");
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      e.preventDefault();
      const rows = getFilteredRows(state.activeTab);
      const cols = getDisplayColumns(state.activeTab);
      const entries = Array.from(state.selectedCells.values());
      const rIndices = [...new Set(entries.map(x => x.rowIndex))].sort((a, b) => a - b);
      const cIndices = [...new Set(entries.map(x => x.colIndex))].sort((a, b) => a - b);
      const tsv = rIndices.map(ri => cIndices.map(ci => {
        const r = rows[ri];
        const c = cols[ci];
        return (r && c && state.selectedCells.has(`${r.id}::${c.key}`)) ? String(r[c.key] ?? "").replace(/\t|\r?\n/g, " ") : "";
      }).join("\t")).join("\n");
      copyTextToClipboard(tsv, `Copied ${entries.length} selected cells to clipboard. `);
    }
  }
});

// Flush pending edits when tab becomes hidden
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && state.mode === "editing" && state.hasPendingChanges) {
    clearTimeout(saveTimer);
    enqueueSave({ isHeartbeatOnly: false });
  }
});

// Layer 1 Lock Auto-Release on Tab/Window Close
window.addEventListener("pagehide", () => {
  attemptCloseLockRelease();
});

window.addEventListener("beforeunload", e => {
  if (state.mode === "editing") {
    if (state.hasPendingChanges) {
      e.preventDefault();
      e.returnValue = "";
    }
    attemptCloseLockRelease();
  }
});

// =======================================================================
// Live Demo Dataset Loader (Evergreen Relative Date Shifting)
// =======================================================================
function shiftDemoDates(rawData) {
  if (!rawData || typeof rawData !== "object") return rawData;
  const anchorStr = String(rawData.demoAnchorDate || "").trim();
  const anchorMatch = anchorStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!anchorMatch) return rawData;

  const anchor = new Date(parseInt(anchorMatch[1], 10), parseInt(anchorMatch[2], 10) - 1, parseInt(anchorMatch[3], 10));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const deltaDays = Math.round((today - anchor) / 86400000);
  if (!Number.isFinite(deltaDays) || deltaDays === 0) return rawData;

  const shiftOne = str => {
    const d = parseDateObj(str);
    if (!d) return str;
    d.setDate(d.getDate() + deltaDays);
    return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`;
  };

  const shifted = deepClone(rawData);
  for (const tab of ["submittals", "rfis"]) {
    if (!Array.isArray(shifted[tab])) continue;
    for (const row of shifted[tab]) {
      for (const k of DATE_KEYS) {
        if (row[k]) row[k] = shiftOne(row[k]);
      }
    }
  }
  return shifted;
}

async function loadDemoDataset({ notify = false } = {}) {
  let raw = null;
  if (APP_CONFIG.demoDataUrl && typeof window.fetch === "function") {
    try {
      const res = await fetch(APP_CONFIG.demoDataUrl, { cache: "no-store" });
      if (res.ok) raw = await res.json();
    } catch (_) {
      raw = null;
    }
  }
  if (!raw) raw = deepClone(SEED_DATA);
  state.data = normalizeLoadedJson(shiftDemoDates(raw));
  state.userName = "Demo User";
  state.fileHandle = null;
  state.fileName = "demo-data.json (Interactive Demo)";
  state.mode = "editing";
  state.hasPendingChanges = false;
  state.activeStatuses = new Set(ALL_STATUS_KEYS);
  state.search = "";
  state.columnFilters = {};
  const searchEl = document.getElementById("searchInput");
  if (searchEl) searchEl.value = "";
  clearBulkSelection();
  clearHistoryStacks();
  renderAll();
  if (notify) showToast("Demo data reset to original sample project.");
}

// =======================================================================
// Frictionless Startup Initialization
// =======================================================================
window.addEventListener("DOMContentLoaded", async () => {
  // Capture pristine initial HTML before any theme/runtime DOM mutations for per-project HTML export
  pristineHtmlSnapshot = "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
  projectConfig = readProjectConfigFromDocument(document, window.MCLOGFACE_PROJECT_CONFIG);
  targetDatabaseInfo = resolveTargetDatabasePath(projectConfig, location.href);

  initPresenceChannel();
  applyThemeAndPalette();

  if (APP_CONFIG.isDemo) {
    const resetDemoBtn = document.getElementById("resetDemoBtn");
    if (resetDemoBtn) {
      resetDemoBtn.addEventListener("click", () => loadDemoDataset({ notify: true }));
    }
    await loadDemoDataset({ notify: false });
    return;
  }

  state.userName = await loadPersistedUserName();
  state.storedFileHandle = await loadHandle(storageScope, "sharedJson");
  state.storedBackupDirHandle = await loadHandle(storageScope, "backupDir");
  state.storedSubDirHandle = await loadHandle(storageScope, "submittalsDir");
  state.storedRfiDirHandle = await loadHandle(storageScope, "rfisDir");

  if (hasFsApi && state.userName && state.storedFileHandle) {
    let perm = "prompt";
    try {
      perm = await state.storedFileHandle.queryPermission({ mode: "readwrite" });
    } catch (_) {
      perm = "prompt";
    }

    if (perm === "granted") {
      renderAll();
      await connectToFileHandle(state.storedFileHandle, { silentPrompt: true });
      return;
    }

    state.mode = "reconnect_ready";
    renderAll();
    openConnectModal();
    return;
  }

  renderAll();
  openConnectModal();
});
