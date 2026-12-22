// =======================================================================
// SMB / Windows / Relative File Path Helpers (Pure / Unit-Testable)
// =======================================================================
export function normalizeBaseToUrl(raw) {
  let b = String(raw || "").trim();
  if (!b) return "./";
  // Convert Windows drive paths like T:\Folder\ or C:\...
  if (/^[a-zA-Z]:[\\/]/.test(b)) {
    b = "file:///" + b.replace(/\\/g, "/");
  } else if (b.startsWith("\\\\")) {
    // Convert UNC network paths like \\server\share\...
    b = "file://" + b.slice(2).replace(/\\/g, "/");
  } else {
    b = b.replace(/\\/g, "/");
  }
  if (!b.endsWith("/")) b += "/";
  return b;
}

export function buildHref(baseRaw, relPath) {
  const base = normalizeBaseToUrl(baseRaw);
  const cleanRel = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  const encodedRel = cleanRel.split("/").map(seg => encodeURIComponent(seg)).join("/");
  return base + encodedRel;
}

export function buildDisplayPath(baseRaw, relPath) {
  let b = String(baseRaw || "./").trim();
  const rel = String(relPath || "");
  if (/^[a-zA-Z]:[\\/]/.test(b) || b.startsWith("\\\\")) {
    if (!b.endsWith("\\") && !b.endsWith("/")) b += "\\";
    return b.replace(/\//g, "\\") + rel.replace(/\//g, "\\").replace(/^\\+/, "");
  }
  if (!b.endsWith("/")) b += "/";
  return b + rel.replace(/\\/g, "/").replace(/^\/+/, "");
}
