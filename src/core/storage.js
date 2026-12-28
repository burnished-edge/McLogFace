// =======================================================================
// 5. Client-Side Persistence (IndexedDB + localStorage Dual Storage)
// =======================================================================
const HANDLE_DB_NAME = "SubmittalRfiLogHandles_v1";
const HANDLE_STORE_NAME = "handles";
const GLOBAL_USER_KEY = "global::userName";

export function safeLocalGet(key, fallback = "") {
  try {
    const val = window.localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch (_) {
    return fallback;
  }
}

export function safeLocalSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (_) {
    return false;
  }
}

export function openHandleDb() {
  return new Promise(resolve => {
    if (!window.indexedDB) return resolve(null);
    try {
      const req = indexedDB.open(HANDLE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
          db.createObjectStore(HANDLE_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function idbPut(key, value) {
  try {
    const db = await openHandleDb();
    if (!db) return false;
    return await new Promise(resolve => {
      const tx = db.transaction(HANDLE_STORE_NAME, "readwrite");
      tx.objectStore(HANDLE_STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (_) {
    return false;
  }
}

async function idbGet(key) {
  try {
    const db = await openHandleDb();
    if (!db) return null;
    return await new Promise(resolve => {
      const tx = db.transaction(HANDLE_STORE_NAME, "readonly");
      const req = tx.objectStore(HANDLE_STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}

export async function saveHandle(storageScope, key, handle) {
  return idbPut(`${storageScope}::${key}`, handle);
}

export async function loadHandle(storageScope, key) {
  return idbGet(`${storageScope}::${key}`);
}

export async function savePersistedUserName(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) return false;
  safeLocalSet("log_user_name", trimmed);
  await idbPut(GLOBAL_USER_KEY, trimmed);
  return true;
}

export async function loadPersistedUserName() {
  const fromLocal = String(safeLocalGet("log_user_name", "")).trim();
  const fromIdbRaw = await idbGet(GLOBAL_USER_KEY);
  const fromIdb = typeof fromIdbRaw === "string" ? fromIdbRaw.trim() : "";

  const resolved = fromIdb || fromLocal;
  if (!resolved) return "";

  // Backfill whichever store is missing or stale so both remain in sync
  if (fromLocal !== resolved) safeLocalSet("log_user_name", resolved);
  if (fromIdb !== resolved) await idbPut(GLOBAL_USER_KEY, resolved);
  return resolved;
}

export async function requestHandlePermissionDetailed(handle, mode = "readwrite", { silent = false } = {}) {
  if (!handle) {
    return { granted: false, state: "missing", error: "No file handle provided." };
  }
  const opts = { mode };
  try {
    const qState = await handle.queryPermission(opts);
    if (qState === "granted") {
      return { granted: true, state: "granted", error: "" };
    }
    if (silent) {
      return { granted: false, state: qState || "prompt", error: "" };
    }
    const rState = await handle.requestPermission(opts);
    return {
      granted: rState === "granted",
      state: rState || "denied",
      error: rState === "granted" ? "" : `Permission state: ${rState || "denied"}`,
    };
  } catch (err) {
    const errName = (err && err.name) ? err.name : "Error";
    const errMsg = (err && err.message) ? err.message : String(err || "Unknown permission error");
    return {
      granted: false,
      state: "error",
      error: `${errName}: ${errMsg}`,
    };
  }
}

export async function ensurePermission(handle, mode = "readwrite") {
  const res = await requestHandlePermissionDetailed(handle, mode, { silent: false });
  return res.granted;
}
