import test from "node:test";
import assert from "node:assert/strict";
import {
  inferDiscipline,
  detectDocType,
  detectPlatformProfile,
  parseFlexibleDate,
  parseWithProfile,
  parseSubmittal,
  parseRfi,
} from "../src/parsers/pdf-parser.js";

test("inferDiscipline maps spec divisions and keywords to abbreviated discipline codes", () => {
  assert.equal(inferDiscipline("Fire Alarm Panel", "28 31 00"), "FA");
  assert.equal(inferDiscipline("Sprinkler Risers", "21 13 00"), "FP");
  assert.equal(inferDiscipline("AHU Ductwork", "23 31 13"), "MEP");
  assert.equal(inferDiscipline("Lobby LED Luminaires", "26 51 00"), "LTG");
  assert.equal(inferDiscipline("Steel Framing", "05 12 00"), "STRUCT");
  assert.equal(inferDiscipline("Cold-formed framing", "05 40 00"), "ARCH");
  assert.equal(inferDiscipline("Site Grading Plan", "31 20 00"), "CIV");
  assert.equal(inferDiscipline("Courtyard Irrigation & Planting", "32 84 00"), "LAND");
  assert.equal(inferDiscipline("Ceiling tile samples", ""), "ARCH");
});

test("detectDocType classifies transmittals, submittals, and RFIs without proprietary strings", () => {
  assert.equal(
    detectDocType("233113-001-000.pdf", "Transmittal No.: 42\nTransmittal Date: 05/01/2026", "SUBMITTAL #: 233113-001-000"),
    "submittals"
  );
  assert.equal(
    detectDocType("RFI_012.pdf", "REQUEST FOR INFORMATION (RFI)\nRFI No.: 12", ""),
    "rfis"
  );
  assert.equal(detectDocType("doc.pdf", "", "", "rfi"), "rfis");
  assert.equal(detectDocType("doc.pdf", "", "", "submittal"), "submittals");
});

test("parseSubmittal extracts fields and avoids Date TBD in returnedToCm", () => {
  const page1 = "Transmittal No.: 15\nTransmittal Date: 05/03/2026";
  const page2 = "SUBMITTAL #: 095100-001-000\nSPEC SECTION: 09 51 00\nSUBMITTAL NAME: Acoustic Ceiling Tile\nDATE SUBMITTED: 05/01/2026\nRESPONSE REQUIRED BY: 05/17/2026";
  const parsed = parseSubmittal("095100-001-000_REVIEWED.pdf", page1, page2);

  assert.equal(parsed.submittalNo, "095100-001-000");
  assert.equal(parsed.specSection, "09 51 00");
  assert.equal(parsed.rev, "000");
  assert.equal(parsed.description, "Acoustic Ceiling Tile");
  assert.equal(parsed.receivedFromCm, "05/03/2026");
  assert.equal(parsed.dueDate, "05/17/2026");
  assert.equal(parsed.returnedToCm, "");
  assert.equal(parsed.ballInCourt, "Architect");
  assert.match(parsed.remarks, /Needs Return Date/);
});

test("parseRfi extracts fields and flags missing response date cleanly", () => {
  const page1 = [
    "REQUEST FOR INFORMATION (RFI)",
    "RFI No.: 7",
    "Date Submitted: 06/01/2026",
    "Response Required By: 06/08/2026",
    "Subject: Corridor Lighting Height",
    "Cost Impact Anticipated? ☑ Yes",
  ].join("\n");

  const missingDate = parseRfi("RFI_007_RESPONSE.pdf", page1, "No date here");
  assert.equal(missingDate.rfiNo, "RFI 007");
  assert.equal(missingDate.subject, "Corridor Lighting Height");
  assert.equal(missingDate.returnedToCm, "");
  assert.equal(missingDate.ballInCourt, "Architect");
  assert.match(missingDate.remarks, /Needs Return Date/);
  assert.match(missingDate.remarks, /Cost impact/);

  const withDate = parseRfi("RFI_007_RESPONSE.pdf", page1, "Date Responded: 06/05/2026");
  assert.equal(withDate.returnedToCm, "06/05/2026");
  assert.equal(withDate.ballInCourt, "Closed");
});

test("universal multi-platform parser detects Procore/ACC/Newforma, parses named dates, and applies custom regex overrides", () => {
  assert.equal(parseFlexibleDate("May 17, 2026"), "05/17/2026");
  assert.equal(parseFlexibleDate("5 Jun 2026"), "06/05/2026");

  const procoreCover = [
    "Procore Submittal Cover Sheet",
    "Submittal #: 233113-004-001",
    "Specification Section: 23 31 13",
    "Revision: 001",
    "Title: Metal Ductwork Shop Drawings",
    "Submitted Date: May 2, 2026",
    "Due Date: May 16, 2026",
    "Ball In Court: Architect",
  ].join("\n");
  assert.equal(detectPlatformProfile(procoreCover, ""), "procore");

  const res = parseWithProfile("procore_export.pdf", procoreCover, "", { intakeMode: "auto", profile: "auto" });
  assert.equal(res.target, "submittals");
  assert.equal(res.detectedProfile, "procore");
  assert.equal(res.parsed.submittalNo, "233113-004-001");
  assert.equal(res.parsed.specSection, "23 31 13");
  assert.equal(res.parsed.rev, "001");
  assert.equal(res.parsed.description, "Metal Ductwork Shop Drawings");
  assert.equal(res.parsed.receivedFromCm, "05/02/2026");
  assert.equal(res.parsed.dueDate, "05/16/2026");
  assert.equal(res.parsed.discipline, "MEP");

  const customCover = "GC Form XYZ\nTracking Code: CUSTOM-88\nItem Heading: Roof Flashing Details\nTarget Return: 2026-07-04";
  const customRes = parseWithProfile("gc_xyz.pdf", customCover, "", {
    intakeMode: "submittal",
    profile: "generic",
    customRules: {
      submittalNo: "Tracking\\s+Code:\\s*([A-Z0-9-]+)",
      description: "Item\\s+Heading:\\s*([^\\n]+)",
      dueDate: "Target\\s+Return:\\s*([0-9-]+)",
    },
  });
  assert.equal(customRes.parsed.submittalNo, "CUSTOM-88");
  assert.equal(customRes.parsed.description, "Roof Flashing Details");
  assert.equal(customRes.parsed.dueDate, "07/04/2026");
});
