// =======================================================================
// 9. Runtime State, Shared JSON Lock Engine, UI Wiring & Startup
// =======================================================================
const sessionId = (crypto.randomUUID
  ? crypto.randomUUID()
  : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
const storageScope = `${APP_CONFIG.instanceId}::${location.pathname || "local"}`;
const hasFsApi = typeof window.showOpenFilePicker === "function" && typeof window.showSaveFilePicker === "function";

const state = {
  data: deepClone(SEED_DATA),
  activeTab: "submittals", // "submittals" | "rfis"
  intakeMode: "auto",      // "auto" | "submittal" | "rfi"
  kpiFilter: "",           // "" | "complete" | "overdue" | "soon" | "progress" | "open"
  search: "",
  disciplineFilter: "",
  bicFilter: "",
  sort: { key: null, dir: 1 },
  rowStyle: safeLocalGet("log_row_style", "clean"), // "clean" | "classic"
  viewMode: safeLocalGet("log_view_mode", "table"), // "table" | "cards"
  subBase: safeLocalGet("log_cards_sub_base", "./Submittals/"),
  rfiBase: safeLocalGet("log_cards_rfi_base", "./RFIs/"),
  subfoldersExpanded: false,
  editingCardId: null,

  // Connection & Lock state
  userName: "",
  fileHandle: null,
  storedFileHandle: null,
  fileName: "",
  mode: "disconnected",    // "disconnected" | "preview" | "editing" | "readonly" | "conflict"
  lastSyncedRevision: null,
  hasPendingChanges: false,
  dirtySinceBackup: false,
  lastSavedLabel: "",

  // Backup state
  backupDirHandle: null,
  storedBackupDirHandle: null,
  backupSchedule: safeLocalGet("log_backup_schedule", "15"),
  lastBackupLabel: "",
  backupCount: 0,

  // Ephemeral session PDF text cache (not saved into shared JSON)
  rawTextCache: {},
};

let saveTimer = null;
let heartbeatTimer = null;
let pollTimer = null;
let backupTimer = null;
let writeQueue = Promise.resolve();
let toastTimer = null;
let connectModalEditIdentity = false;

// BroadcastChannel guard so two open tabs for the same user don't silently steal locks from each other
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
  const badgeText = document.getElementById("userIdentityText");
  if (badgeText) {
    badgeText.textContent = state.userName ? `User: ${state.userName}` : "User: Not Set";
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

async function requireUserName() {
  const input = document.getElementById("userNameInput");
  const inputVisible = document.getElementById("userNameFieldGroup").style.display !== "none";
  const val = (inputVisible ? input.value : state.userName).trim() || state.userName.trim();
  if (!val) {
    connectModalEditIdentity = true;
    updateIdentityUi();
    input.focus();
    showToast("Enter your name or initials first so teammates know who holds the lock.");
    return null;
  }
  await setAndPersistUserName(val);
  return val;
}

function openSwitchUserModal() {
  const input = document.getElementById("switchUserNameInput");
  input.value = state.userName;
  document.getElementById("switchUserModal").classList.add("open");
  setTimeout(() => input.focus(), 20);
}

function closeSwitchUserModal() {
  document.getElementById("switchUserModal").classList.remove("open");
}

// =======================================================================
// Shared File Connection, Auto-Lock & Conflict Handling
// =======================================================================
async function connectToFileHandle(handle, { forceTakeover = false } = {}) {
  const userName = await requireUserName();
  if (!userName) return;

  const granted = await ensurePermission(handle, "readwrite");
  if (!granted) {
    showToast("Write permission was denied for that file.");
    return;
  }

  let diskData;
  try {
    diskData = await readJsonFromHandle(handle);
  } catch (err) {
    console.error(err);
    showToast("Could not read JSON file — make sure it is a valid log JSON.");
    return;
  }

  state.fileHandle = handle;
  state.fileName = handle.name;
  await saveHandle(storageScope, "sharedJson", handle);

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
    state.data = diskData;
    state.lastSyncedRevision = diskData.meta.revision;
    state.mode = "readonly";
    state.hasPendingChanges = false;
    closeConnectModal();
    startModeTimers();
    renderAll();
    const extra = sameUserOtherTabActive ? " (another tab open under your name)" : "";
    showToast(`Opened Read-Only — locked by ${existingLock.lockedBy}${extra}.`);
    return;
  }

  const nowIso = new Date().toISOString();
  diskData.meta.lock = buildLockObject(userName, nowIso);
  diskData.meta.revision = (diskData.meta.revision || 0) + 1;
  diskData.meta.lastSavedAt = nowIso;
  diskData.meta.lastSavedBy = userName;

  try {
    await writeJsonToHandle(handle, diskData);
  } catch (err) {
    console.error(err);
    showToast("Could not write lock to server file. Check folder write permissions.");
    return;
  }

  state.data = diskData;
  state.lastSyncedRevision = diskData.meta.revision;
  state.mode = "editing";
  state.hasPendingChanges = false;
  state.dirtySinceBackup = false;
  state.lastSavedLabel = `Saved ${formatClock()}`;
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
}

async function createNewSharedJson() {
  const userName = await requireUserName();
  if (!userName) return;

  if (!hasFsApi) {
    const blob = new Blob([JSON.stringify(SEED_DATA, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "DO_NOT_DELETE_Log_Data.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Downloaded DO_NOT_DELETE_Log_Data.json. Open this HTML in Desktop Edge or Chrome for live shared saving.");
    return;
  }

  let handle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName: "DO_NOT_DELETE_Log_Data.json",
      types: [{ description: "Shared Log JSON", accept: { "application/json": [".json"] } }],
    });
  } catch (err) {
    if (err && err.name === "AbortError") return;
    showToast("Could not create shared JSON file.");
    return;
  }

  const fresh = deepClone(SEED_DATA);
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
    showToast("Failed to write new shared JSON to that folder.");
    return;
  }

  state.fileHandle = handle;
  state.fileName = handle.name;
  state.data = fresh;
  state.lastSyncedRevision = fresh.meta.revision;
  state.mode = "editing";
  state.hasPendingChanges = false;
  state.dirtySinceBackup = false;
  state.lastSavedLabel = `Saved ${formatClock()}`;
  await saveHandle(storageScope, "sharedJson", handle);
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
  // Stop timers before enqueueing unlock so no heartbeat races after release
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
    state.hasPendingChanges = false;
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
  // Best-effort async write; shorter 60s stale timeout guarantees recovery if Chromium kills tab early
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
    if (changed || !silent) {
      renderAll();
    } else {
      renderBannerAndStatus();
    }
    if (!silent) showToast("Refreshed from shared JSON.");
  } catch (_) {
    if (!silent) showToast("Could not refresh shared JSON.");
  }
}

// =======================================================================
// Automatic Backup Snapshots to User-Chosen Folder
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
      types: [{ description: "Backup JSON", accept: { "application/json": [".json"] } }],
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

    if (state.backupDirHandle) {
      await takeBackupSnapshot("pre-restore");
    }
    parsed.meta.lock = state.data.meta.lock;
    parsed.meta.revision = state.data.meta.revision;
    state.data = parsed;
    renderAll();
    await enqueueSave({ isHeartbeatOnly: false });
    showToast(`Restored backup from ${file.name}.`);
  } catch (err) {
    if (err && err.name === "AbortError") return;
    console.error(err);
    showToast("Could not read backup JSON file.");
  }
}

function updateBackupUi() {
  const dot = document.getElementById("backupDot");
  const label = document.getElementById("backupBtnLabel");
  const folderStatus = document.getElementById("backupFolderStatus");
  const reconnectBtn = document.getElementById("reconnectBackupBtn");
  const snapBtn = document.getElementById("snapshotNowBtn");
  const restoreBtn = document.getElementById("restoreBackupBtn");
  const lastMeta = document.getElementById("lastBackupMeta");

  if (state.backupDirHandle) {
    dot.style.background = "var(--st-complete-bar)";
    label.textContent = `Backups (${state.backupCount})`;
    folderStatus.textContent = `Connected: ${state.backupDirHandle.name}/`;
    reconnectBtn.style.display = "none";
    snapBtn.disabled = false;
  } else if (state.storedBackupDirHandle) {
    dot.style.background = "var(--st-soon-bar)";
    label.textContent = "Backups";
    folderStatus.textContent = `Remembered folder: ${state.storedBackupDirHandle.name}/ (click Reconnect)`;
    reconnectBtn.style.display = "inline-flex";
    reconnectBtn.textContent = `Reconnect "${state.storedBackupDirHandle.name}"`;
    snapBtn.disabled = true;
  } else {
    dot.style.background = "var(--ink-muted)";
    label.textContent = "Backups";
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

async function handlePdfFiles(fileList) {
  if (state.mode !== "editing") {
    const lock = state.data.meta.lock;
    if (state.mode === "readonly" && lock && lock.lockedBy) {
      showToast(`Read-Only Mode: ${lock.lockedBy} currently holds the edit lock.`);
    } else {
      showToast("Connect to a shared JSON with an edit lock before importing PDFs.");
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

  for (const file of files) {
    try {
      const { page1, page2 } = await readFirstTwoPages(file);
      const target = detectDocType(file.name, page1, page2, state.intakeMode);
      const parsed = target === "submittals"
        ? parseSubmittal(file.name, page1, page2)
        : parseRfi(file.name, page1, page2);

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
          for (const k of Object.keys(parsed)) {
            if (k === "id") continue;
            if ((!existing[k] || String(existing[k]).trim() === "") && parsed[k]) {
              existing[k] = parsed[k];
            }
          }
          state.rawTextCache[existing.id] = { filename: file.name, page1, page2 };
          merged++;
          continue;
        }
      }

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
// Filtering, Sorting, In-Place Row Updates & Rendering
// =======================================================================
function hasActiveFilters() {
  return Boolean(state.kpiFilter || state.search.trim() || state.disciplineFilter || state.bicFilter);
}

function getVisibleColumns(tab) {
  return tab === "submittals" ? SUBMITTAL_COLUMNS : RFI_COLUMNS;
}

function getFilteredRows(tab) {
  const rows = state.data[tab] || [];
  const cols = getVisibleColumns(tab);
  const searchKeys = cols.filter(c => c.type !== "computed").map(c => c.key);
  const q = state.search.trim().toLowerCase();

  let out = rows.filter(r => {
    if (state.kpiFilter && computeRowStatus(r) !== state.kpiFilter) return false;
    if (state.disciplineFilter && r.discipline !== state.disciplineFilter) return false;
    if (state.bicFilter && r.ballInCourt !== state.bicFilter) return false;
    if (q) {
      // Search visible column values and linked file paths/names (never internal row IDs)
      const fileTerms = Array.isArray(r.files) ? r.files.map(f => `${f.path || ""} ${f.name || ""}`) : [];
      const hay = [...searchKeys.map(k => r[k] ?? ""), ...fileTerms].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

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

function autoSizeAllTextareas() {
  document.querySelectorAll("#tableContainer textarea.cell-textarea").forEach(ta => {
    ta.style.height = "auto";
    ta.style.height = `${Math.max(42, ta.scrollHeight)}px`;
  });
}

function updateKpiDisplay() {
  const allRows = state.data[state.activeTab] || [];
  const kpis = computeKpis(allRows);
  document.getElementById("kpiTotal").textContent = kpis.total;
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

function updateRowStyleToggleUi() {
  const btn = document.getElementById("rowStyleToggleBtn");
  const isClassic = state.rowStyle === "classic";
  if (btn) {
    btn.textContent = isClassic ? "Clean View" : "Classic Colors";
    btn.title = isClassic
      ? "Switch to Clean View with white/zebra rows and status pills"
      : "Switch to Classic View with full-row status colors";
  }
  const table = document.querySelector("#tableContainer table.log-grid");
  if (table) table.classList.toggle("classic-rows", isClassic);
}

function updateTopStatus() {
  const pill = document.getElementById("lockPill");
  const text = document.getElementById("lockPillText");
  const meta = document.getElementById("saveMetaText");
  const relBtn = document.getElementById("releaseLockBtn");
  const lock = state.data.meta.lock;

  pill.className = "lock-pill";
  relBtn.style.display = "none";

  if (state.mode === "editing") {
    pill.classList.add("editing");
    text.textContent = `Editing · ${state.userName}`;
    meta.textContent = state.hasPendingChanges ? "Saving..." : (state.lastSavedLabel ? `· ${state.lastSavedLabel}` : "");
    relBtn.style.display = "inline-flex";
  } else if (state.mode === "readonly") {
    pill.classList.add("readonly");
    const holder = lock && lock.lockedBy && !isLockStale(lock) ? lock.lockedBy : null;
    text.textContent = holder ? `Read-Only · Locked by ${holder}` : "Read-Only · Unlocked";
    meta.textContent = "";
  } else if (state.mode === "conflict") {
    pill.classList.add("conflict");
    text.textContent = "Lock Taken Over";
    meta.textContent = "";
  } else if (state.mode === "preview") {
    text.textContent = "Preview Only (Not Saved)";
    meta.textContent = "";
  } else {
    text.textContent = "Not Connected";
    meta.textContent = "";
  }

  const pName = state.data.project.name || "Submittal & RFI Log";
  const pNum = state.data.project.number ? ` (${state.data.project.number})` : "";
  document.title = `${pName}${pNum} — Submittal & RFI Log`;
}

function renderBannerAndStatus() {
  updateTopStatus();
  updateBackupUi();
  updateIdentityUi();

  const banner = document.getElementById("modeBanner");
  const msg = document.getElementById("modeBannerMsg");
  const actions = document.getElementById("modeBannerActions");
  const lock = state.data.meta.lock;

  banner.className = "mode-banner";
  actions.innerHTML = "";

  if (state.mode === "readonly") {
    banner.classList.add("visible", "readonly");
    const activeOther = lock && lock.lockedBy && !isLockStale(lock);
    if (activeOther) {
      msg.innerHTML = `<strong>Read-Only Mode:</strong> Currently being edited by <strong>${escapeHtml(lock.lockedBy)}</strong> (last active ${escapeHtml(formatAgo(lock.heartbeatAt))}). Viewing live updates every ${Math.round(READONLY_POLL_MS / 1000)}s.`;
      actions.innerHTML = `
        <button type="button" class="btn btn-ghost btn-sm" id="bannerRefreshBtn">Refresh Now</button>
        <button type="button" class="btn btn-warn btn-sm" id="bannerTakeoverBtn">Force Takeover</button>`;
    } else {
      const staleNote = lock && lock.lockedBy ? ` (previous lock by ${escapeHtml(lock.lockedBy)} expired after ${LOCK_STALE_SECONDS}s idle)` : "";
      msg.innerHTML = `<strong>Read-Only Mode:</strong> The shared log is currently unlocked${staleNote}. Claim the lock to start editing.`;
      actions.innerHTML = `
        <button type="button" class="btn btn-ghost btn-sm" id="bannerRefreshBtn">Refresh Now</button>
        <button type="button" class="btn btn-primary btn-sm" id="bannerClaimBtn">Claim Edit Lock</button>`;
    }

    const refBtn = document.getElementById("bannerRefreshBtn");
    if (refBtn) refBtn.onclick = () => refreshReadOnlyFromDisk(false);
    const claimBtn = document.getElementById("bannerClaimBtn");
    if (claimBtn) claimBtn.onclick = () => connectToFileHandle(state.fileHandle, { forceTakeover: false });
    const takeBtn = document.getElementById("bannerTakeoverBtn");
    if (takeBtn) {
      takeBtn.onclick = () => {
        if (confirm(`Force takeover from ${lock.lockedBy}?\n\nOnly do this if they left their browser open or stepped away. Any unsaved changes on their screen will be blocked from overwriting yours.`)) {
          connectToFileHandle(state.fileHandle, { forceTakeover: true });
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
    msg.innerHTML = `<strong>Preview Only:</strong> Not connected to a shared server JSON. Connect <code>DO_NOT_DELETE_Log_Data.json</code> to enable editing and live saving.`;
    actions.innerHTML = `<button type="button" class="btn btn-primary btn-sm" id="bannerConnectBtn">Connect Shared JSON</button>`;
    document.getElementById("bannerConnectBtn").onclick = openConnectModal;
  }
}

function renderTableOnly() {
  const isSub = state.activeTab === "submittals";
  const allRows = state.data[state.activeTab] || [];
  const rows = getFilteredRows(state.activeTab);
  const cols = getVisibleColumns(state.activeTab);
  const canEdit = state.mode === "editing";

  updateKpiDisplay();

  document.querySelectorAll(".kpi-card").forEach(card => {
    const k = card.dataset.kpi;
    card.classList.toggle("active", k !== "total" && state.kpiFilter === k);
  });

  const isCards = state.viewMode === "cards";
  document.getElementById("countSubmittals").textContent = state.data.submittals.length;
  document.getElementById("countRfis").textContent = state.data.rfis.length;
  document.getElementById("tabSubmittals").classList.toggle("active", isSub);
  document.getElementById("tabRfis").classList.toggle("active", !isSub);
  document.getElementById("clearFiltersBtn").style.display = hasActiveFilters() ? "inline-flex" : "none";
  document.getElementById("addRowBtn").disabled = !canEdit;
  document.getElementById("dropZone").classList.toggle("disabled", !canEdit);
  document.getElementById("projectNameInput").disabled = !canEdit;
  document.getElementById("projectNumberInput").disabled = !canEdit;

  document.querySelectorAll("#viewModeToggle .seg-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.view === state.viewMode);
  });
  document.getElementById("rowStyleToggleBtn").style.display = isCards ? "none" : "inline-flex";
  document.getElementById("cardsToolbar").style.display = isCards ? "flex" : "none";
  document.getElementById("tableContainer").style.display = isCards ? "none" : "block";
  document.getElementById("cardsContainer").style.display = isCards ? "block" : "none";
  updatePathSummary();

  document.getElementById("footerCountText").textContent =
    `Showing ${rows.length} of ${allRows.length} ${isSub ? "submittals" : "RFIs"}${state.fileName ? ` · File: ${state.fileName}` : ""}`;

  const emptyHtml = allRows.length
    ? `<div class="empty-state"><p>No matching rows for the current filters.</p><p class="empty-hint">Click "Clear Filters" or click the active KPI card to show all ${allRows.length} items.</p></div>`
    : `<div class="empty-state"><p>No ${isSub ? "submittals" : "RFIs"} logged yet.</p><p class="empty-hint">Drop PDFs above or click "+ Add Row" to start logging.</p></div>`;

  if (isCards) {
    const cardsContainer = document.getElementById("cardsContainer");
    if (!rows.length) {
      cardsContainer.innerHTML = emptyHtml;
    } else {
      cardsContainer.innerHTML = renderDataCards({
        rows,
        activeTab: state.activeTab,
        canEdit,
        subBase: state.subBase,
        rfiBase: state.rfiBase,
        subfoldersExpanded: state.subfoldersExpanded,
        rawTextCache: state.rawTextCache,
      });
    }
    return;
  }

  const container = document.getElementById("tableContainer");
  if (!rows.length) {
    container.innerHTML = emptyHtml;
    updateRowStyleToggleUi();
    return;
  }

  const headerCells = cols.map(c => {
    const arrow = state.sort.key === c.key ? `<span class="sort-arrow">${state.sort.dir === 1 ? "▲" : "▼"}</span>` : "";
    return `<th style="width:${c.width}" class="${c.alignLeft ? "align-left" : ""}" data-sort="${c.key}">${escapeHtml(c.label)}${arrow}</th>`;
  }).join("");

  const bodyHtml = rows.map(row => {
    const status = computeRowStatus(row);
    const days = computeDaysLeft(row);
    const daysLabel = formatDaysLeft(days);
    const hasRaw = Boolean(state.rawTextCache[row.id]);

    const cells = cols.map((col, idx) => {
      const edge = idx === 0 ? "status-edge" : "";
      if (col.type === "computed") {
        const pill = daysLabel ? `<span class="status-pill">${escapeHtml(daysLabel)}</span>` : "";
        return `<td class="${edge}"><div class="cell-computed">${pill}</div></td>`;
      }
      if (col.type === "select") {
        const opts = col.options.map(o =>
          `<option value="${escapeHtml(o)}"${row[col.key] === o ? " selected" : ""}>${escapeHtml(o || "—")}</option>`
        ).join("");
        return `<td class="${edge}"><select class="cell-select" data-id="${row.id}" data-key="${col.key}"${canEdit ? "" : " disabled"}>${opts}</select></td>`;
      }
      if (col.type === "textarea") {
        return `<td class="${edge}"><textarea class="cell-textarea" rows="1" data-id="${row.id}" data-key="${col.key}"${canEdit ? "" : " disabled"}>${escapeHtml(row[col.key] || "")}</textarea></td>`;
      }
      const ph = col.type === "date" ? "MM/DD/YYYY" : "";
      return `<td class="${edge}"><input class="cell-input${col.mono ? " mono" : ""}" type="text" value="${escapeHtml(row[col.key] || "")}" placeholder="${canEdit ? ph : ""}" data-id="${row.id}" data-key="${col.key}"${canEdit ? "" : " disabled"} /></td>`;
    }).join("");

    return `
      <tr data-id="${row.id}" data-status="${status}">
        ${cells}
        <td>
          <div class="row-actions">
            ${hasRaw ? `<button type="button" class="icon-btn" data-action="inspect" data-id="${row.id}" title="Inspect imported PDF text">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            </button>` : ""}
            <button type="button" class="icon-btn" data-action="duplicate" data-id="${row.id}" title="Duplicate row"${canEdit ? "" : " disabled"}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete" data-id="${row.id}" title="Delete row"${canEdit ? "" : " disabled"}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </td>
      </tr>`;
  }).join("");

  container.innerHTML = `
    <table class="log-grid${state.rowStyle === "classic" ? " classic-rows" : ""}">
      <thead>
        <tr>
          ${headerCells}
          <th class="no-sort" style="width:86px;">Actions</th>
        </tr>
      </thead>
      <tbody>${bodyHtml}</tbody>
    </table>`;

  updateRowStyleToggleUi();
  autoSizeAllTextareas();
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
// Toast, Modals, Drawer & Event Wiring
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
  toastTimer = setTimeout(() => toast.classList.remove("show"), undo ? 6000 : 3800);
}

function openConnectModal() {
  connectModalEditIdentity = !state.userName;
  updateIdentityUi();
  document.getElementById("fsApiWarning").style.display = hasFsApi ? "none" : "block";
  const recBtn = document.getElementById("reconnectLastBtn");
  if (hasFsApi && state.storedFileHandle) {
    recBtn.style.display = "flex";
    document.getElementById("reconnectLastTitle").textContent = `Reconnect ${state.storedFileHandle.name}`;
  } else {
    recBtn.style.display = "none";
  }
  document.getElementById("createJsonTitle").textContent = APP_CONFIG.isPrefilled
    ? `Create New DO_NOT_DELETE_Log_Data.json (Pre-Loaded with ${SEED_DATA.project.name})`
    : "Create New Blank DO_NOT_DELETE_Log_Data.json on Server";
  document.getElementById("connectModal").classList.add("open");
}

function closeConnectModal() {
  document.getElementById("connectModal").classList.remove("open");
}

// User Identity Badge & Switch User Modal Wiring
document.getElementById("userIdentityBtn").addEventListener("click", openSwitchUserModal);
document.getElementById("changeIdentityInlineBtn").addEventListener("click", () => {
  connectModalEditIdentity = true;
  updateIdentityUi();
  document.getElementById("userNameInput").focus();
});
document.getElementById("closeSwitchUserBtn").addEventListener("click", closeSwitchUserModal);
document.getElementById("cancelSwitchUserBtn").addEventListener("click", closeSwitchUserModal);
document.getElementById("saveSwitchUserBtn").addEventListener("click", async () => {
  const input = document.getElementById("switchUserNameInput");
  const ok = await setAndPersistUserName(input.value);
  if (!ok) {
    input.focus();
    showToast("Enter your name or initials.");
    return;
  }
  closeSwitchUserModal();
  if (state.mode === "editing") scheduleAutoSave();
  showToast(`Switched active user to ${state.userName}.`);
});
document.getElementById("switchUserNameInput").addEventListener("keydown", e => {
  if (e.key === "Enter") document.getElementById("saveSwitchUserBtn").click();
});

// Connect Modal Buttons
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
document.getElementById("openSharedJsonBtn").addEventListener("click", async () => {
  if (!hasFsApi) {
    document.getElementById("fallbackJsonInput").click();
    return;
  }
  if (!(await requireUserName())) return;
  try {
    const [handle] = await window.showOpenFilePicker({
      types: [{ description: "Shared Log JSON", accept: { "application/json": [".json"] } }],
    });
    await connectToFileHandle(handle);
  } catch (err) {
    if (err && err.name === "AbortError") return;
    showToast("Could not open selected JSON file.");
  }
});
document.getElementById("fallbackJsonInput").addEventListener("change", async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    state.data = normalizeLoadedJson(JSON.parse(await f.text()));
    state.fileName = f.name;
    state.mode = "preview";
    closeConnectModal();
    renderAll();
    showToast(`Loaded ${f.name} in Preview Mode (use Edge/Chrome for live editing).`);
  } catch (_) {
    showToast("Invalid JSON file.");
  }
  e.target.value = "";
});
document.getElementById("createSharedJsonBtn").addEventListener("click", createNewSharedJson);
document.getElementById("releaseLockBtn").addEventListener("click", releaseLock);

// Project Name & Number inline editing
document.getElementById("projectNameInput").addEventListener("input", e => {
  if (state.mode !== "editing") return;
  state.data.project.name = e.target.value;
  updateTopStatus();
  scheduleAutoSave();
});
document.getElementById("projectNumberInput").addEventListener("input", e => {
  if (state.mode !== "editing") return;
  state.data.project.number = e.target.value;
  updateTopStatus();
  scheduleAutoSave();
});

// Backups Popover
const backupBtn = document.getElementById("backupBtn");
const backupPopover = document.getElementById("backupPopover");
const backupScheduleSelect = document.getElementById("backupScheduleSelect");
backupScheduleSelect.value = state.backupSchedule;

backupBtn.addEventListener("click", e => {
  e.stopPropagation();
  backupPopover.classList.toggle("open");
});
document.addEventListener("click", e => {
  if (!backupPopover.contains(e.target) && !backupBtn.contains(e.target)) {
    backupPopover.classList.remove("open");
  }
});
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

// Export Modal
const exportModal = document.getElementById("exportModal");
document.getElementById("exportBtn").addEventListener("click", () => {
  document.getElementById("exportFilterRowWrap").style.display = hasActiveFilters() ? "flex" : "none";
  exportModal.classList.add("open");
});
const closeExport = () => exportModal.classList.remove("open");
document.getElementById("closeExportModalBtn").addEventListener("click", closeExport);
document.getElementById("cancelExportBtn").addEventListener("click", closeExport);

document.querySelectorAll('input[name="exportFormat"]').forEach(r => {
  r.addEventListener("change", () => {
    const isPdf = document.querySelector('input[name="exportFormat"]:checked').value === "pdf";
    document.getElementById("exportHintBox").innerHTML = isPdf
      ? 'Fits onto <strong>8.5" &times; 11" Landscape</strong> with Project Name header, KPI summary strip, 5-tier row colors, and Submittals &amp; RFIs starting on their own pages.'
      : 'Creates a styled <strong>.xlsx workbook</strong> with live KPI &amp; Days Left formulas, real Excel dates, leading-zero preservation, dropdown validations, conditional formatting, and dynamic row heights.';
  });
});

document.getElementById("runExportBtn").addEventListener("click", async () => {
  const format = document.querySelector('input[name="exportFormat"]:checked').value;
  const scope = document.querySelector('input[name="exportScope"]:checked').value;
  const rowScope = hasActiveFilters()
    ? document.querySelector('input[name="exportRowScope"]:checked').value
    : "all";
  closeExport();
  if (format === "pdf") {
    exportPdfLandscape({ data: state.data, activeTab: state.activeTab, scope, rowScope, getExportRows, showToast });
  } else {
    await exportExcelWorkbook({ data: state.data, userName: state.userName, scope, rowScope, getExportRows, showToast });
  }
});

document.getElementById("offlinePrintBtn").addEventListener("click", () => {
  const scope = document.querySelector('input[name="exportScope"]:checked').value;
  const rowScope = hasActiveFilters()
    ? document.querySelector('input[name="exportRowScope"]:checked').value
    : "all";
  closeExport();
  exportViaBrowserPrint({ data: state.data, scope, rowScope, getExportRows });
});

// KPI Click Filtering
document.querySelectorAll(".kpi-card").forEach(card => {
  card.addEventListener("click", () => {
    const k = card.dataset.kpi;
    if (k === "total") state.kpiFilter = "";
    else state.kpiFilter = (state.kpiFilter === k) ? "" : k;
    renderTableOnly();
  });
});

// Tabs, Row Style Toggle & Filter Controls
document.getElementById("tabSubmittals").addEventListener("click", () => {
  state.activeTab = "submittals";
  state.sort = { key: null, dir: 1 };
  renderTableOnly();
});
document.getElementById("tabRfis").addEventListener("click", () => {
  state.activeTab = "rfis";
  state.sort = { key: null, dir: 1 };
  renderTableOnly();
});
document.getElementById("rowStyleToggleBtn").addEventListener("click", () => {
  state.rowStyle = state.rowStyle === "classic" ? "clean" : "classic";
  safeLocalSet("log_row_style", state.rowStyle);
  updateRowStyleToggleUi();
});
document.getElementById("searchInput").addEventListener("input", e => {
  state.search = e.target.value;
  renderTableOnly();
});
document.getElementById("disciplineFilter").addEventListener("change", e => {
  state.disciplineFilter = e.target.value;
  renderTableOnly();
});
document.getElementById("bicFilter").addEventListener("change", e => {
  state.bicFilter = e.target.value;
  renderTableOnly();
});
document.getElementById("clearFiltersBtn").addEventListener("click", () => {
  state.kpiFilter = "";
  state.search = "";
  state.disciplineFilter = "";
  state.bicFilter = "";
  document.getElementById("searchInput").value = "";
  document.getElementById("disciplineFilter").value = "";
  document.getElementById("bicFilter").value = "";
  renderTableOnly();
});

// + Add Row
document.getElementById("addRowBtn").addEventListener("click", () => {
  if (state.mode !== "editing") return;
  const isSub = state.activeTab === "submittals";
  const newRow = isSub ? {
    id: genRowId("sub"), submittalNo: "", specSection: "", rev: "000", description: "",
    discipline: "Architectural", workStage: "Not Started", ballInCourt: "Architect",
    receivedFromCm: "", dueDate: "", fwdConsultant: "", recdConsultant: "", returnedToCm: "",
    disposition: "Pending", remarks: "", files: [],
  } : {
    id: genRowId("rfi"), rfiNo: "", subject: "",
    discipline: "Architectural", workStage: "Not Started", ballInCourt: "Architect",
    receivedFromCm: "", dueDate: "", fwdConsultant: "", recdConsultant: "", returnedToCm: "",
    remarks: "", files: [],
  };
  state.data[state.activeTab].push(newRow);
  if (hasActiveFilters()) {
    state.kpiFilter = ""; state.search = ""; state.disciplineFilter = ""; state.bicFilter = "";
    document.getElementById("searchInput").value = "";
    document.getElementById("disciplineFilter").value = "";
    document.getElementById("bicFilter").value = "";
  }
  renderTableOnly();
  scheduleAutoSave();
  if (state.viewMode === "cards") {
    openEditItemModal(newRow.id);
  } else {
    const firstInput = document.querySelector(`tr[data-id="${newRow.id}"] input`);
    if (firstInput) firstInput.focus();
  }
});

// Table Delegation: Sort, Inline Edits (preserving Tab focus!), Row Actions
const tableContainer = document.getElementById("tableContainer");

tableContainer.addEventListener("click", e => {
  const th = e.target.closest("th[data-sort]");
  if (th) {
    const key = th.dataset.sort;
    if (state.sort.key === key) state.sort.dir *= -1;
    else state.sort = { key, dir: 1 };
    renderTableOnly();
    return;
  }

  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;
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

  if (action === "duplicate") {
    const copy = deepClone(list[idx]);
    copy.id = genRowId(state.activeTab === "submittals" ? "sub" : "rfi");
    list.splice(idx + 1, 0, copy);
    renderTableOnly();
    scheduleAutoSave();
    showToast("Duplicated row.");
  } else if (action === "delete") {
    const removed = list.splice(idx, 1)[0];
    const savedTab = state.activeTab;
    renderTableOnly();
    scheduleAutoSave();
    showToast(`Deleted ${removed.submittalNo || removed.rfiNo || "row"}.`, {
      undo: () => {
        state.data[savedTab].splice(Math.min(idx, state.data[savedTab].length), 0, removed);
        renderTableOnly();
        scheduleAutoSave();
      },
    });
  }
});

tableContainer.addEventListener("input", e => {
  if (state.mode !== "editing") return;
  const el = e.target;
  if (!el.dataset.id || !el.dataset.key) return;
  const row = state.data[state.activeTab].find(r => r.id === el.dataset.id);
  if (!row) return;
  row[el.dataset.key] = el.value;
  if (el.tagName === "TEXTAREA") {
    el.style.height = "auto";
    el.style.height = `${Math.max(42, el.scrollHeight)}px`;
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
  if (DATE_KEYS.includes(key)) {
    row[key] = normalizeDate(el.value);
    if (el.value !== row[key]) el.value = row[key];
  } else {
    row[key] = el.value;
  }
  // Smart sync: setting Returned to CM sets Ball in Court -> Closed if still Architect
  if (key === "returnedToCm" && row[key].trim() !== "" && row.ballInCourt === "Architect") {
    row.ballInCourt = "Closed";
  }

  // Only rebuild the whole table if active filters or sorting could move/hide this row.
  // Otherwise update in place so Tab keyboard navigation never loses focus.
  if (hasActiveFilters() || state.sort.key) {
    renderTableOnly();
  } else {
    updateRowInPlace(row);
  }
  scheduleAutoSave();
});

// PDF Drop Zone Wiring
const dropZone = document.getElementById("dropZone");
const pdfInput = document.getElementById("pdfFileInput");
dropZone.addEventListener("click", () => {
  if (state.mode !== "editing") {
    handlePdfFiles([]);
    return;
  }
  pdfInput.click();
});
dropZone.addEventListener("keydown", e => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); dropZone.click(); }
});
pdfInput.addEventListener("change", e => {
  if (e.target.files.length) handlePdfFiles(e.target.files);
  pdfInput.value = "";
});
["dragenter", "dragover"].forEach(evt => {
  dropZone.addEventListener(evt, e => {
    e.preventDefault(); e.stopPropagation();
    if (state.mode === "editing") dropZone.classList.add("drag-over");
  });
});
["dragleave", "drop"].forEach(evt => {
  dropZone.addEventListener(evt, e => {
    e.preventDefault(); e.stopPropagation();
    dropZone.classList.remove("drag-over");
  });
});
dropZone.addEventListener("drop", e => {
  if (e.dataTransfer && e.dataTransfer.files.length) handlePdfFiles(e.dataTransfer.files);
});
window.addEventListener("dragover", e => e.preventDefault());
window.addEventListener("drop", e => {
  e.preventDefault();
  if (e.target !== dropZone && !dropZone.contains(e.target) && e.dataTransfer?.files?.length) {
    handlePdfFiles(e.dataTransfer.files);
  }
});

// Scope PDF routing toggle to #dropZone so it never collides with #viewModeToggle
document.querySelectorAll("#dropZone .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#dropZone .seg-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.intakeMode = btn.dataset.mode;
  });
});

// =======================================================================
// Data Cards View: Folder Links, Copy Path & Quick-Edit Modal
// =======================================================================
function updatePathSummary() {
  const el = document.getElementById("pathPreviewSummary");
  if (!el) return;
  el.textContent = `Submittals: ${state.subBase || "./"}  |  RFIs: ${state.rfiBase || "./"}`;
}

function copyTextToClipboard(text) {
  const done = () => showToast(`Copied path: ${text}`);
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

  const fieldsEl = document.getElementById("editItemFields");
  fieldsEl.innerHTML = cols.map(col => {
    const val = row[col.key] ?? "";
    const spanCls = col.type === "textarea" ? " span-2" : "";
    if (col.type === "select") {
      const opts = col.options.map(o =>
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
    const ph = col.type === "date" ? "MM/DD/YYYY" : "";
    return `
      <div class="field-group${spanCls}">
        <label for="editField_${col.key}">${escapeHtml(col.label)}</label>
        <input id="editField_${col.key}" class="field-input${col.mono ? " mono-input" : ""}" type="text" value="${escapeHtml(val)}" placeholder="${ph}" data-edit-key="${col.key}" />
      </div>`;
  }).join("");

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

  document.querySelectorAll("#editItemFields [data-edit-key]").forEach(el => {
    const key = el.dataset.editKey;
    if (DATE_KEYS.includes(key)) {
      row[key] = normalizeDate(el.value);
    } else {
      row[key] = el.value;
    }
  });
  if (row.returnedToCm && row.returnedToCm.trim() !== "" && row.ballInCourt === "Architect") {
    row.ballInCourt = "Closed";
  }

  closeEditItemModal();
  renderTableOnly();
  scheduleAutoSave();
  showToast(`Saved changes to ${row.submittalNo || row.rfiNo || "item"}.`);
}

document.getElementById("closeEditItemBtn").addEventListener("click", closeEditItemModal);
document.getElementById("cancelEditItemBtn").addEventListener("click", closeEditItemModal);
document.getElementById("saveEditItemBtn").addEventListener("click", saveEditItemModal);

// View Mode Switcher (Table / Cards)
document.querySelectorAll("#viewModeToggle .seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const nextView = btn.dataset.view;
    if (!nextView || nextView === state.viewMode) return;
    state.viewMode = nextView;
    safeLocalSet("log_view_mode", state.viewMode);
    renderTableOnly();
  });
});

// Cards Toolbar: Folder Links, Subfolder Expansion & Presets
const subBaseInput = document.getElementById("subBaseInput");
const rfiBaseInput = document.getElementById("rfiBaseInput");
document.getElementById("togglePathsBtn").addEventListener("click", () => {
  document.getElementById("pathPanel").classList.toggle("collapsed");
});
document.getElementById("expandSubfoldersBtn").addEventListener("click", () => {
  state.subfoldersExpanded = !state.subfoldersExpanded;
  document.getElementById("expandSubfoldersBtn").textContent = state.subfoldersExpanded ? "Collapse Subfolders" : "Expand Subfolders";
  renderTableOnly();
});
subBaseInput.addEventListener("input", e => {
  state.subBase = e.target.value;
  safeLocalSet("log_cards_sub_base", state.subBase);
  updatePathSummary();
  renderTableOnly();
});
rfiBaseInput.addEventListener("input", e => {
  state.rfiBase = e.target.value;
  safeLocalSet("log_cards_rfi_base", state.rfiBase);
  updatePathSummary();
  renderTableOnly();
});
document.querySelectorAll("[data-path-preset]").forEach(btn => {
  btn.addEventListener("click", () => {
    const preset = btn.dataset.pathPreset;
    if (preset === "relative") {
      state.subBase = "./";
      state.rfiBase = "./";
    } else if (preset === "split") {
      state.subBase = "./Submittals/";
      state.rfiBase = "./RFIs/";
    } else if (preset === "unc") {
      state.subBase = "\\\\Server\\Projects\\ProjectName\\Submittals\\";
      state.rfiBase = "\\\\Server\\Projects\\ProjectName\\RFIs\\";
      document.getElementById("pathPanel").classList.remove("collapsed");
    }
    subBaseInput.value = state.subBase;
    rfiBaseInput.value = state.rfiBase;
    safeLocalSet("log_cards_sub_base", state.subBase);
    safeLocalSet("log_cards_rfi_base", state.rfiBase);
    updatePathSummary();
    renderTableOnly();
    showToast("Updated folder link paths.");
  });
});

// Delegated Card Actions (copy-path, edit, inspect, duplicate, delete)
document.getElementById("cardsContainer").addEventListener("click", e => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;

  if (action === "copy-path") {
    copyTextToClipboard(btn.dataset.path || "");
    return;
  }

  const id = btn.dataset.id;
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
  } else if (action === "duplicate") {
    const copy = deepClone(list[idx]);
    copy.id = genRowId(state.activeTab === "submittals" ? "sub" : "rfi");
    list.splice(idx + 1, 0, copy);
    renderTableOnly();
    scheduleAutoSave();
    showToast("Duplicated item.");
  } else if (action === "delete") {
    const removed = list.splice(idx, 1)[0];
    const savedTab = state.activeTab;
    renderTableOnly();
    scheduleAutoSave();
    showToast(`Deleted ${removed.submittalNo || removed.rfiNo || "item"}.`, {
      undo: () => {
        state.data[savedTab].splice(Math.min(idx, state.data[savedTab].length), 0, removed);
        renderTableOnly();
        scheduleAutoSave();
      },
    });
  }
});

// Inspector Drawer close
const closeDrawer = () => document.getElementById("inspectorBackdrop").classList.remove("open");
document.getElementById("closeDrawerBtn").addEventListener("click", closeDrawer);
document.getElementById("inspectorBackdrop").addEventListener("click", e => {
  if (e.target.id === "inspectorBackdrop") closeDrawer();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeDrawer();
    backupPopover.classList.remove("open");
    closeExport();
    closeSwitchUserModal();
    closeEditItemModal();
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
// Startup Initialization (Silent Dual-Storage Identity Hydration)
// =======================================================================
window.addEventListener("DOMContentLoaded", async () => {
  initPresenceChannel();
  subBaseInput.value = state.subBase;
  rfiBaseInput.value = state.rfiBase;
  state.userName = await loadPersistedUserName();
  state.storedFileHandle = await loadHandle(storageScope, "sharedJson");
  state.storedBackupDirHandle = await loadHandle(storageScope, "backupDir");
  renderAll();
  openConnectModal();
});
