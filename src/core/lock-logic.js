import { LOCK_STALE_SECONDS } from "./config.js";

// =======================================================================
// 4. Concurrency Lock & Conflict Detection Logic (Pure / Unit-Testable)
// =======================================================================
export function isLockStale(lock, nowMs = Date.now()) {
  if (!lock || !lock.lockedBy) return true;
  const ts = Date.parse(lock.heartbeatAt || lock.acquiredAt || "");
  if (Number.isNaN(ts)) return true;

  let staleMs;
  if (Number.isFinite(lock.staleAfterSeconds)) {
    staleMs = lock.staleAfterSeconds * 1000;
  } else if (Number.isFinite(lock.staleAfterMinutes)) {
    staleMs = lock.staleAfterMinutes * 60 * 1000;
  } else {
    staleMs = LOCK_STALE_SECONDS * 1000;
  }
  return (nowMs - ts) > staleMs;
}

export function isSameUserLock(lock, userName) {
  if (!lock || !lock.lockedBy || !userName) return false;
  const a = String(lock.lockedBy).trim().toLowerCase();
  const b = String(userName).trim().toLowerCase();
  if (!a || !b) return false;
  return a === b;
}

export function evaluateLockOnConnect(
  diskLock,
  {
    sessionId,
    userName,
    forceTakeover = false,
    sameUserOtherTabActive = false,
    nowMs = Date.now(),
  } = {}
) {
  if (forceTakeover) {
    return { action: "takeover", reason: "force_takeover" };
  }
  if (!diskLock || !diskLock.lockedBy || isLockStale(diskLock, nowMs)) {
    return { action: "acquire", reason: "unlocked_or_stale" };
  }
  if (diskLock.sessionId === sessionId) {
    return { action: "acquire", reason: "same_session" };
  }
  if (isSameUserLock(diskLock, userName) && !sameUserOtherTabActive) {
    return { action: "reclaim", reason: "same_user_reclaim" };
  }
  return { action: "readonly", reason: "locked_by_other" };
}

export function detectWriteConflict(diskMeta, { sessionId, lastSyncedRevision } = {}) {
  const diskLock = diskMeta && diskMeta.lock;
  if (diskLock && diskLock.sessionId && diskLock.sessionId !== sessionId) {
    return {
      conflict: true,
      reason: "taken_over",
      lockedBy: diskLock.lockedBy || "another user",
    };
  }
  if (
    Number.isFinite(lastSyncedRevision) &&
    Number.isFinite(diskMeta && diskMeta.revision) &&
    diskMeta.revision !== lastSyncedRevision
  ) {
    return {
      conflict: true,
      reason: "revision_mismatch",
      lockedBy: (diskMeta && diskMeta.lastSavedBy) || "another user",
    };
  }
  return { conflict: false, reason: null, lockedBy: null };
}
