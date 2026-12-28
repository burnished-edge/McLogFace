import test from "node:test";
import assert from "node:assert/strict";
import { ensurePermission, requestHandlePermissionDetailed } from "../src/core/storage.js";

test("requestHandlePermissionDetailed returns granted immediately when queryPermission is granted", async () => {
  let requested = false;
  const handle = {
    async queryPermission({ mode }) {
      assert.equal(mode, "readwrite");
      return "granted";
    },
    async requestPermission() {
      requested = true;
      return "granted";
    },
  };
  const res = await requestHandlePermissionDetailed(handle, "readwrite");
  assert.deepEqual(res, { granted: true, state: "granted", error: "" });
  assert.equal(requested, false);
});

test("requestHandlePermissionDetailed respects silent mode without calling requestPermission", async () => {
  let requested = false;
  const handle = {
    async queryPermission() { return "prompt"; },
    async requestPermission() { requested = true; return "granted"; },
  };
  const res = await requestHandlePermissionDetailed(handle, "readwrite", { silent: true });
  assert.deepEqual(res, { granted: false, state: "prompt", error: "" });
  assert.equal(requested, false);
});

test("requestHandlePermissionDetailed reports denied permission state cleanly", async () => {
  const handle = {
    async queryPermission() { return "prompt"; },
    async requestPermission() { return "denied"; },
  };
  const res = await requestHandlePermissionDetailed(handle, "readwrite");
  assert.equal(res.granted, false);
  assert.equal(res.state, "denied");
  assert.match(res.error, /denied/i);
  assert.equal(await ensurePermission(handle, "readwrite"), false);
});

test("requestHandlePermissionDetailed captures SecurityError exception name and message", async () => {
  const handle = {
    async queryPermission() { return "prompt"; },
    async requestPermission() {
      const err = new Error("Not allowed to request permissions in this context.");
      err.name = "SecurityError";
      throw err;
    },
  };
  const res = await requestHandlePermissionDetailed(handle, "readwrite");
  assert.equal(res.granted, false);
  assert.equal(res.state, "error");
  assert.equal(res.error, "SecurityError: Not allowed to request permissions in this context.");
});
