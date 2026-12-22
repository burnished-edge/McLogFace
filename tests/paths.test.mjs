import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBaseToUrl, buildHref, buildDisplayPath } from "../src/core/paths.js";

test("normalizeBaseToUrl handles relative, Windows drive, and UNC paths", () => {
  assert.equal(normalizeBaseToUrl(""), "./");
  assert.equal(normalizeBaseToUrl("./Submittals"), "./Submittals/");
  assert.equal(normalizeBaseToUrl("./RFIs/"), "./RFIs/");
  assert.equal(normalizeBaseToUrl("T:\\Submittals\\"), "file:///T:/Submittals/");
  assert.equal(normalizeBaseToUrl("C:\\Projects\\Job1"), "file:///C:/Projects/Job1/");
  assert.equal(normalizeBaseToUrl("\\\\Server\\Share\\Project\\"), "file://Server/Share/Project/");
});

test("buildHref URL-encodes spaces and special characters per path segment", () => {
  assert.equal(
    buildHref("./Submittals/", "1-Received from CM/Spec & Data.pdf"),
    "./Submittals/1-Received%20from%20CM/Spec%20%26%20Data.pdf"
  );
  assert.equal(
    buildHref("\\\\Server\\Share\\RFIs", "2-Working\\RFI 001.pdf"),
    "file://Server/Share/RFIs/2-Working/RFI%20001.pdf"
  );
});

test("buildDisplayPath formats Windows backslashes for drive/UNC and slashes for relative", () => {
  assert.equal(
    buildDisplayPath("T:\\Logs", "1-Received/file.pdf"),
    "T:\\Logs\\1-Received\\file.pdf"
  );
  assert.equal(
    buildDisplayPath("\\\\Server\\Share\\Submittals", "2-Working/a.pdf"),
    "\\\\Server\\Share\\Submittals\\2-Working\\a.pdf"
  );
  assert.equal(
    buildDisplayPath("./Submittals", "1-Received/file.pdf"),
    "./Submittals/1-Received/file.pdf"
  );
});
