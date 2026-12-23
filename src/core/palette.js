// =======================================================================
// Granular Color Palette Engine (Auto-Generate Complementary + Per-Color Override)
// =======================================================================
export const PALETTE_FIELDS = [
  // Group: Brand & Headers
  { key: "primary",          group: "Brand & Headers",  label: "Primary Accent",        desc: "Primary buttons, active tabs, selected cells, and focus rings" },
  { key: "headerBg",         group: "Brand & Headers",  label: "Title Bar Background",  desc: "Top project title banner and PDF export header bar" },
  { key: "headerText",       group: "Brand & Headers",  label: "Title Bar Text",        desc: "Project title and project number text inside the header bar" },
  { key: "tableHeaderBg",    group: "Brand & Headers",  label: "Table Header Fill",     desc: "Sticky table column headers and PDF/Excel table headers" },
  { key: "tableHeaderText",  group: "Brand & Headers",  label: "Table Header Text",     desc: "Column header labels in the UI, PDF, and Excel exports" },

  // Group: Surfaces & Text
  { key: "canvasBg",         group: "Surfaces & Text",  label: "Page / Cards Backdrop", desc: "Outer workspace background behind Data Cards and the log panel" },
  { key: "surfaceBg",        group: "Surfaces & Text",  label: "Card & Table Surface",  desc: "Background of Data Cards, table rows, and modal dialogs" },
  { key: "borderColor",      group: "Surfaces & Text",  label: "Borders & Dividers",    desc: "Card outlines, table cell gridlines, and input borders" },
  { key: "textPrimary",      group: "Surfaces & Text",  label: "Primary Text",          desc: "Card titles, table cell text, and main headings" },
  { key: "textMuted",        group: "Surfaces & Text",  label: "Secondary / Muted Text",desc: "Field labels, captions, spec tags, and helper text" },

  // Group: Status Colors
  { key: "statusCompleteBg", group: "Status Colors",    label: "Complete — Fill",       desc: "Returned to CM toggle fill, Clean View column band, card header, and PDF/Excel fill" },
  { key: "statusCompleteInk",group: "Status Colors",    label: "Complete — Text",       desc: "Returned to CM status text, indicator dot, and badge border" },
  { key: "statusOverdueBg",  group: "Status Colors",    label: "Overdue — Fill",        desc: "Past-due toggle fill, Clean View column band, card header, and PDF/Excel fill" },
  { key: "statusOverdueInk", group: "Status Colors",    label: "Overdue — Text",        desc: "Past-due status text, indicator dot, and badge border" },
  { key: "statusSoonBg",     group: "Status Colors",    label: "Due Soon — Fill",       desc: "Due within 3 days toggle fill, Clean View column band, card header, and PDF/Excel fill" },
  { key: "statusSoonInk",    group: "Status Colors",    label: "Due Soon — Text",       desc: "Due within 3 days status text, indicator dot, and badge border" },
  { key: "statusProgressBg", group: "Status Colors",    label: "In Progress — Fill",    desc: "Active review toggle fill, Clean View column band, card header, and PDF/Excel fill" },
  { key: "statusProgressInk",group: "Status Colors",    label: "In Progress — Text",    desc: "Active review status text, indicator dot, and badge border" },
  { key: "statusOpenBg",     group: "Status Colors",    label: "Open — Fill",           desc: "Not Started toggle fill, Clean View column band, card header, and PDF/Excel fill" },
  { key: "statusOpenInk",    group: "Status Colors",    label: "Open — Text",           desc: "Not Started status text, indicator dot, and badge border" },
];

export const DEFAULT_LIGHT_PALETTE = {
  primary:           "#4A8FE8",
  headerBg:          "#142F52",
  headerText:        "#FFFFFF",
  tableHeaderBg:     "#243E61",
  tableHeaderText:   "#FFFFFF",
  canvasBg:          "#E4E8EC",
  surfaceBg:         "#FFFFFF",
  borderColor:       "#C0C8D3",
  textPrimary:       "#0F172A",
  textMuted:         "#495769",
  statusCompleteBg:  "#B9E8CA",
  statusCompleteInk: "#0F4C26",
  statusOverdueBg:   "#F7BABA",
  statusOverdueInk:  "#7F1212",
  statusSoonBg:      "#FCF2CF",
  statusSoonInk:     "#6E3A04",
  statusProgressBg:  "#B5DDF5",
  statusProgressInk: "#143A70",
  statusOpenBg:      "#D4DDE8",
  statusOpenInk:     "#293748",
};

export const DEFAULT_DARK_PALETTE = {
  primary:           "#5EA0F0",
  headerBg:          "#0E1F38",
  headerText:        "#F8FAFC",
  tableHeaderBg:     "#1A304E",
  tableHeaderText:   "#F1F5F9",
  canvasBg:          "#0B0E14",
  surfaceBg:         "#161B22",
  borderColor:       "#303846",
  textPrimary:       "#F1F5F9",
  textMuted:         "#94A3B8",
  statusCompleteBg:  "#1B4B30",
  statusCompleteInk: "#BBF7D0",
  statusOverdueBg:   "#5C2025",
  statusOverdueInk:  "#FECACA",
  statusSoonBg:      "#573C14",
  statusSoonInk:     "#FDE68A",
  statusProgressBg:  "#1E3F6B",
  statusProgressInk: "#BFDBFE",
  statusOpenBg:      "#333D4D",
  statusOpenInk:     "#E2E8F0",
};

export function normalizeHex(val, fallback = null) {
  if (typeof val !== "string") return fallback;
  let s = val.trim();
  if (!s.startsWith("#")) s = `#${s}`;
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  return fallback;
}

export function hexToRgb(hex) {
  const clean = normalizeHex(hex, "#1B4D89").slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function rgbToHex(r, g, b) {
  const clamp = n => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export function hexToArgb(hex) {
  return `FF${normalizeHex(hex, "#1B4D89").slice(1)}`;
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h *= 60;
  }
  return [h, s * 100, l * 100];
}

export function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

export function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function pickReadableInk(bgHex, lightInk = "#FFFFFF", darkInk = "#0F172A") {
  return relativeLuminance(bgHex) > 0.42 ? darkInk : lightInk;
}

export function deriveVibrantAccent(inkHex, mode = "light") {
  const [h, s] = rgbToHsl(...hexToRgb(inkHex));
  if (s < 32) {
    return hslToHex(h, Math.min(s, 16), 62);
  }
  if (h >= 85 && h <= 165) {
    return hslToHex(h, Math.min(82, Math.max(s, 72)), mode === "dark" ? 58 : 40);
  }
  if (h >= 22 && h < 85) {
    return hslToHex(h, Math.min(95, Math.max(s, 88)), mode === "dark" ? 62 : 50);
  }
  return hslToHex(h, Math.min(90, Math.max(s, 82)), mode === "dark" ? 62 : 49);
}

export function generatePaletteFromPrimary(primaryHex, mode = "light") {
  const primary = normalizeHex(primaryHex, "#1B4D89");
  const [h, s, l] = rgbToHsl(...hexToRgb(primary));
  const sat = Math.min(s, 72);

  if (mode === "dark") {
    const accentDark = hslToHex(h, Math.min(82, Math.max(sat, 42)), Math.max(60, Math.min(72, l < 55 ? 66 : l)));
    const headerBg = hslToHex(h, Math.min(34, sat * 0.55), 14);
    const tableHeaderBg = hslToHex(h, Math.min(28, sat * 0.45), 19);
    const canvasBg = hslToHex(h, Math.min(18, sat * 0.25), 7);
    const surfaceBg = hslToHex(h, Math.min(16, sat * 0.22), 12);
    const borderColor = hslToHex(h, Math.min(18, sat * 0.28), 24);
    const progressBg = hslToHex(h, Math.min(48, Math.max(24, sat * 0.65)), 20);
    const progressInk = hslToHex(h, Math.min(85, Math.max(45, sat)), 78);

    return {
      ...DEFAULT_DARK_PALETTE,
      primary: accentDark,
      headerBg,
      headerText: pickReadableInk(headerBg, "#F8FAFC", "#0F172A"),
      tableHeaderBg,
      tableHeaderText: pickReadableInk(tableHeaderBg, "#F1F5F9", "#0F172A"),
      canvasBg,
      surfaceBg,
      borderColor,
      statusProgressBg: progressBg,
      statusProgressInk: progressInk,
    };
  }

  const headerBg = hslToHex(h, Math.min(62, Math.max(18, sat * 0.85)), 20);
  const tableHeaderBg = hslToHex(h, Math.min(46, Math.max(14, sat * 0.68)), 26);
  const canvasBg = hslToHex(h, Math.min(18, sat * 0.26), 91);
  const borderColor = hslToHex(h, Math.min(18, sat * 0.26), 79);
  const textMuted = hslToHex(h, Math.min(18, sat * 0.25), 35);
  const progressBg = hslToHex(h, Math.min(68, Math.max(22, sat * 0.85)), 91);
  const progressInk = hslToHex(h, Math.min(72, Math.max(24, sat * 0.9)), 27);

  return {
    ...DEFAULT_LIGHT_PALETTE,
    primary,
    headerBg,
    headerText: pickReadableInk(headerBg),
    tableHeaderBg,
    tableHeaderText: pickReadableInk(tableHeaderBg),
    canvasBg,
    surfaceBg: "#FFFFFF",
    borderColor,
    textPrimary: "#0F172A",
    textMuted,
    statusProgressBg: progressBg,
    statusProgressInk: progressInk,
  };
}

export function normalizePaletteObject(raw, fallback) {
  const out = { ...fallback };
  if (!raw || typeof raw !== "object") return out;
  for (const field of PALETTE_FIELDS) {
    const valid = normalizeHex(raw[field.key], null);
    if (valid) out[field.key] = valid;
  }
  return out;
}

export function normalizeProjectPalette(rawPalette, legacyScheme = "") {
  const schemePrimaryMap = {
    graphite: "#18181B",
    terracotta: "#9A3412",
    forest: "#1B4332",
    slate: "#312E81",
  };
  const fallbackPrimary = schemePrimaryMap[legacyScheme] || DEFAULT_LIGHT_PALETTE.primary;
  const baseLight = legacyScheme && schemePrimaryMap[legacyScheme]
    ? generatePaletteFromPrimary(fallbackPrimary, "light")
    : DEFAULT_LIGHT_PALETTE;
  const baseDark = legacyScheme && schemePrimaryMap[legacyScheme]
    ? generatePaletteFromPrimary(fallbackPrimary, "dark")
    : DEFAULT_DARK_PALETTE;

  if (!rawPalette || typeof rawPalette !== "object") {
    return {
      light: { ...baseLight },
      dark: { ...baseDark },
    };
  }
  // Accept either { light: {...}, dark: {...} } or a flat palette object
  const hasModes = rawPalette.light || rawPalette.dark;
  return {
    light: normalizePaletteObject(hasModes ? rawPalette.light : rawPalette, baseLight),
    dark: normalizePaletteObject(hasModes ? rawPalette.dark : null, baseDark),
  };
}

export function resolvePaletteForTheme(projectPalette, themeMode = "light") {
  const mode = themeMode === "dark" ? "dark" : "light";
  const normalized = normalizeProjectPalette(projectPalette);
  return normalized[mode];
}
