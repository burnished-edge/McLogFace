import test from "node:test";
import assert from "node:assert/strict";
import {
  PALETTE_FIELDS,
  DEFAULT_LIGHT_PALETTE,
  DEFAULT_DARK_PALETTE,
  normalizeHex,
  hexToRgb,
  hexToArgb,
  pickReadableInk,
  generatePaletteFromPrimary,
  normalizeProjectPalette,
  resolvePaletteForTheme,
} from "../src/core/palette.js";

test("PALETTE_FIELDS defines all 20 granular customizable colors with descriptions", () => {
  assert.equal(PALETTE_FIELDS.length, 20);
  for (const field of PALETTE_FIELDS) {
    assert.ok(field.key && field.group && field.label && field.desc);
    assert.ok(normalizeHex(DEFAULT_LIGHT_PALETTE[field.key], null), `Missing default light color for ${field.key}`);
    assert.ok(normalizeHex(DEFAULT_DARK_PALETTE[field.key], null), `Missing default dark color for ${field.key}`);
  }
});

test("normalizeHex, hexToRgb, hexToArgb, and pickReadableInk behave cleanly", () => {
  assert.equal(normalizeHex("#abc"), "#AABBCC");
  assert.equal(normalizeHex("1b4d89"), "#1B4D89");
  assert.equal(normalizeHex("not-a-color", null), null);
  assert.deepEqual(hexToRgb("#1B4D89"), [27, 77, 137]);
  assert.equal(hexToArgb("#1B4D89"), "FF1B4D89");
  assert.equal(pickReadableInk("#13294B"), "#FFFFFF");
  assert.equal(pickReadableInk("#F8FAFC"), "#0F172A");
});

test("generatePaletteFromPrimary produces complete light and dark palettes with valid hex codes", () => {
  const light = generatePaletteFromPrimary("#9A3412", "light");
  const dark = generatePaletteFromPrimary("#9A3412", "dark");

  assert.equal(light.primary, "#9A3412");
  assert.equal(light.surfaceBg, "#FFFFFF");
  assert.notEqual(light.canvasBg, light.surfaceBg);
  for (const f of PALETTE_FIELDS) {
    assert.ok(normalizeHex(light[f.key], null), `Invalid generated light ${f.key}: ${light[f.key]}`);
    assert.ok(normalizeHex(dark[f.key], null), `Invalid generated dark ${f.key}: ${dark[f.key]}`);
  }
});

test("normalizeProjectPalette preserves granular overrides and resolves active theme mode", () => {
  const pal = normalizeProjectPalette({
    light: { headerBg: "#223344", statusOverdueBg: "#ffcccc" },
    dark: { primary: "#aabbff" },
  });
  assert.equal(pal.light.headerBg, "#223344");
  assert.equal(pal.light.statusOverdueBg, "#FFCCCC");
  assert.equal(pal.dark.primary, "#AABBFF");
  assert.equal(resolvePaletteForTheme(pal, "light").headerBg, "#223344");
  assert.equal(resolvePaletteForTheme(pal, "dark").primary, "#AABBFF");
});
