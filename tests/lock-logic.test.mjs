import test from "node:test";
import assert from "node:assert/strict";
import {
  isLockStale,
  isSameUserLock,
  evaluateLockOnConnect,
  detectWriteConflict,
} from "../src/core/lock-logic.js";

const BASE_TIME = Date.parse("2026-12-22T20:00:00.000Z");

test("isLockStale uses staleAfterSeconds and falls back to legacy staleAfterMinutes", () => {
  assert.equal(isLockStale(null, BASE_TIME), true);
  assert.equal(isLockStale({ lockedBy: "Alex", heartbeatAt: "invalid" }, BASE_TIME), true);

  const fresh60 = {
    lockedBy: "Alex",
    heartbeatAt: new Date(BASE_TIME - 45_000).toISOString(),
    staleAfterSeconds: 60,
  };
  assert.equal(isLockStale(fresh60, BASE_TIME), false);

  const stale60 = {
    lockedBy: "Alex",
    heartbeatAt: new Date(BASE_TIME - 65_000).toISOString(),
    staleAfterSeconds: 60,
  };
  assert.equal(isLockStale(stale60, BASE_TIME), true);

  const legacyFresh = {
    lockedBy: "Alex",
    heartbeatAt: new Date(BASE_TIME - 5 * 60_000).toISOString(),
    staleAfterMinutes: 15,
  };
  assert.equal(isLockStale(legacyFresh, BASE_TIME), false);
});

test("isSameUserLock matches case-insensitively with trimming", () => {
  assert.equal(isSameUserLock({ lockedBy: "  JD  " }, "jd"), true);
  assert.equal(isSameUserLock({ lockedBy: "Alex M." }, "alex m."), true);
  assert.equal(isSameUserLock({ lockedBy: "Alex" }, "Jordan"), false);
  assert.equal(isSameUserLock({ lockedBy: "" }, "Alex"), false);
});

test("evaluateLockOnConnect handles acquire, reclaim, multi-tab guard, readonly, and takeover", () => {
  const activeLock = {
    lockedBy: "Alex",
    sessionId: "sess-old",
    heartbeatAt: new Date(BASE_TIME - 10_000).toISOString(),
    staleAfterSeconds: 60,
  };

  assert.equal(
    evaluateLockOnConnect(null, { sessionId: "s1", userName: "Alex", nowMs: BASE_TIME }).action,
    "acquire"
  );
  assert.equal(
    evaluateLockOnConnect(
      { ...activeLock, heartbeatAt: new Date(BASE_TIME - 75_000).toISOString() },
      { sessionId: "s2", userName: "Jordan", nowMs: BASE_TIME }
    ).action,
    "acquire"
  );
  assert.equal(
    evaluateLockOnConnect(activeLock, {
      sessionId: "sess-new",
      userName: "alex",
      sameUserOtherTabActive: false,
      nowMs: BASE_TIME,
    }).action,
    "reclaim"
  );
  assert.equal(
    evaluateLockOnConnect(activeLock, {
      sessionId: "sess-new",
      userName: "alex",
      sameUserOtherTabActive: true,
      nowMs: BASE_TIME,
    }).action,
    "readonly"
  );
  assert.equal(
    evaluateLockOnConnect(activeLock, {
      sessionId: "sess-other",
      userName: "Jordan",
      nowMs: BASE_TIME,
    }).action,
    "readonly"
  );
  assert.equal(
    evaluateLockOnConnect(activeLock, {
      sessionId: "sess-other",
      userName: "Jordan",
      forceTakeover: true,
      nowMs: BASE_TIME,
    }).action,
    "takeover"
  );
});

test("detectWriteConflict catches both lock takeover and revision mismatch after release", () => {
  assert.equal(
    detectWriteConflict(
      { revision: 5, lastSavedBy: "Alex", lock: { sessionId: "s1", lockedBy: "Alex" } },
      { sessionId: "s1", lastSyncedRevision: 5 }
    ).conflict,
    false
  );

  const takenOver = detectWriteConflict(
    { revision: 6, lastSavedBy: "Jordan", lock: { sessionId: "s2", lockedBy: "Jordan" } },
    { sessionId: "s1", lastSyncedRevision: 5 }
  );
  assert.equal(takenOver.conflict, true);
  assert.equal(takenOver.reason, "taken_over");

  // Crucial regression test: Jordan took over, saved (rev 7), and released lock (lock: null)
  const revMismatch = detectWriteConflict(
    { revision: 7, lastSavedBy: "Jordan", lock: null },
    { sessionId: "s1", lastSyncedRevision: 5 }
  );
  assert.equal(revMismatch.conflict, true);
  assert.equal(revMismatch.reason, "revision_mismatch");
  assert.equal(revMismatch.lockedBy, "Jordan");
});
