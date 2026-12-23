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
  deriveVibrantAccent,
  generatePaletteFromPrimary,
  normalizeProjectPalette,
  resolvePaletteForTheme,
} from "../src/core/palette.js";

test("deriveVibrantAccent produces vivid distinct bar colors from dark text inks", () => {
  const red = deriveVibrantAccent(DEFAULT_LIGHT_PALETTE.statusOverdueInk, "light");
  const amber = deriveVibrantAccent(DEFAULT_LIGHT_PALETTE.statusSoonInk, "light");
  const blue = deriveVibrantAccent(DEFAULT_LIGHT_PALETTE.statusProgressInk, "light");
  const green = deriveVibrantAccent(DEFAULT_LIGHT_PALETTE.statusCompleteInk, "light");
  const slate = deriveVibrantAccent(DEFAULT_LIGHT_PALETTE.statusOpenInk, "light");
  const all = [red, amber, blue, green, slate];
  for (const c of all) assert.ok(normalizeHex(c, null), `Valid hex expected, got ${c}`);
  assert.equal(new Set(all).size, 5, "All 5 status bar accents must be distinct");
  assert.notEqual(red, DEFAULT_LIGHT_PALETTE.statusOverdueInk);
  assert.notEqual(blue, DEFAULT_LIGHT_PALETTE.statusProgressInk);
});

test("PALETTE_FIELDS defines all 20 granular customizable colors with descriptions", () => {
  assert.equal(PALETTE_FIELDS.length, 20);
  for (const field of PALETTE_FIELDS) {
    assert.ok(field.key && field.group && field.label && field.desc);
    assert.ok(normalizeHex(DEFAULT_LIGHT_PALETTE[field.key], null), `Missing default light color for ${field.key}`);
    assert.ok(normalizeHex(DEFAULT_DARK_PALETTE[field.key], null), `Missing default dark color for ${field.key}`);
  }
  assert.equal(DEFAULT_LIGHT_PALETTE.primary, "#4A8FE8");
  assert.equal(DEFAULT_LIGHT_PALETTE.headerBg, "#142F52");
  assert.equal(DEFAULT_LIGHT_PALETTE.headerText, "#FFFFFF");
  assert.equal(DEFAULT_LIGHT_PALETTE.tableHeaderBg, "#243E61");
  assert.equal(DEFAULT_LIGHT_PALETTE.tableHeaderText, "#FFFFFF");
  assert.equal(DEFAULT_LIGHT_PALETTE.canvasBg, "#E4E8EC");
  assert.equal(DEFAULT_LIGHT_PALETTE.surfaceBg, "#FFFFFF");
  assert.equal(DEFAULT_LIGHT_PALETTE.borderColor, "#C0C8D3");
  assert.equal(DEFAULT_LIGHT_PALETTE.textPrimary, "#0F172A");
  assert.equal(DEFAULT_LIGHT_PALETTE.textMuted, "#495769");
  assert.equal(DEFAULT_LIGHT_PALETTE.statusOverdueBg, "#F7BABA");
  assert.equal(DEFAULT_LIGHT_PALETTE.statusSoonBg, "#FCF2CF");
  assert.equal(DEFAULT_LIGHT_PALETTE.statusProgressBg, "#B5DDF5");
  assert.equal(DEFAULT_LIGHT_PALETTE.statusOpenBg, "#D4DDE8");
  assert.equal(DEFAULT_LIGHT_PALETTE.statusCompleteBg, "#B9E8CA");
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
