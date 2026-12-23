// =======================================================================
// Per-Project HTML Configuration, Sibling Path Derivation & Guardrails
// =======================================================================
export const DEFAULT_DATABASE_FILENAME = "DO_NOT_DELETE_Log_Data.json";

export const DEFAULT_PROJECT_CONFIG = {
  projectName: "",
  projectNumber: "",
  databasePath: "",
  databaseFileName: DEFAULT_DATABASE_FILENAME,
  projectId: "",
  lockToConfiguredProject: false,
};

export const PROJECT_CONFIG_META_MAP = [
  { metaName: "mclogface:project-name",      key: "projectName" },
  { metaName: "mclogface:project-number",    key: "projectNumber" },
  { metaName: "mclogface:database-path",     key: "databasePath" },
  { metaName: "mclogface:database-filename", key: "databaseFileName" },
  { metaName: "mclogface:project-id",        key: "projectId" },
  { metaName: "mclogface:lock-to-project",   key: "lockToConfiguredProject" },
];

function parseBooleanFlag(val) {
  if (typeof val === "boolean") return val;
  const s = String(val ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes";
}

function safeDecodeSegment(seg) {
  try {
    return decodeURIComponent(seg);
  } catch (_) {
    return seg;
  }
}

function escapeAttr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeTitle(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function normalizeProjectConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const projectName = String(src.projectName ?? "").trim();
  const projectNumber = String(src.projectNumber ?? "").trim();
  const databasePath = String(src.databasePath ?? "").trim();
  const rawFileName = String(src.databaseFileName ?? "").trim();
  const databaseFileName = rawFileName || DEFAULT_DATABASE_FILENAME;
  const projectId = String(src.projectId ?? "").trim();
  const lockToConfiguredProject = parseBooleanFlag(src.lockToConfiguredProject);

  return {
    projectName,
    projectNumber,
    databasePath,
    databaseFileName,
    projectId,
    lockToConfiguredProject,
  };
}

export function readProjectConfigFromDocument(doc, globalOverride = null) {
  const fromMeta = {};
  if (doc && typeof doc.querySelector === "function") {
    for (const entry of PROJECT_CONFIG_META_MAP) {
      const el = doc.querySelector(`meta[name="${entry.metaName}"]`);
      if (el) {
        const val = el.getAttribute("content");
        if (val !== null) fromMeta[entry.key] = val;
      }
    }
  }
  const merged = globalOverride && typeof globalOverride === "object"
    ? { ...fromMeta, ...globalOverride }
    : fromMeta;
  return normalizeProjectConfig(merged);
}

/**
 * Derive the local/UNC folder path containing the current HTML file when opened via file://.
 */
export function deriveLocalDirectoryFromHref(href) {
  const raw = String(href || "").trim();
  if (!/^file:\/\//i.test(raw)) {
    return { dirPath: "", fileName: "", separator: "/", isFileUrl: false };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch (_) {
    return { dirPath: "", fileName: "", separator: "/", isFileUrl: false };
  }

  const host = safeDecodeSegment(parsed.hostname || "");
  const isUnc = Boolean(host) && host.toLowerCase() !== "localhost";
  const decodedPath = parsed.pathname
    .split("/")
    .map(safeDecodeSegment)
    .join("/");

  // Strip filename to get directory segments
  const lastSlash = decodedPath.lastIndexOf("/");
  const dirRaw = lastSlash >= 0 ? decodedPath.slice(0, lastSlash) : "";
  const fileName = lastSlash >= 0 ? decodedPath.slice(lastSlash + 1) : "";

  if (isUnc) {
    const winDir = dirRaw.replace(/^\/+/, "").replace(/\//g, "\\").replace(/\\+$/, "");
    return {
      dirPath: winDir ? `\\\\${host}\\${winDir}` : `\\\\${host}`,
      fileName,
      separator: "\\",
      isFileUrl: true,
    };
  }

  // Windows drive path: /T:/Projects/Job1/...
  if (/^\/[a-zA-Z]:/.test(dirRaw)) {
    const winDir = dirRaw.slice(1).replace(/\//g, "\\").replace(/\\+$/, "");
    // Preserve trailing backslash only for drive roots like C:\
    const normalized = /^[a-zA-Z]:$/.test(winDir) ? `${winDir}\\` : winDir;
    return {
      dirPath: normalized,
      fileName,
      separator: "\\",
      isFileUrl: true,
    };
  }

  // POSIX local path (macOS / Linux)
  return {
    dirPath: dirRaw || "/",
    fileName,
    separator: "/",
    isFileUrl: true,
  };
}

function joinFsPath(dirPath, fileName, sep) {
  if (!dirPath) return fileName;
  const cleanDir = dirPath.endsWith("\\") || dirPath.endsWith("/")
    ? dirPath
    : `${dirPath}${sep}`;
  return `${cleanDir}${fileName}`;
}

function resolveRelativeFsPath(baseDir, relPath, sep) {
  const isUnc = baseDir.startsWith("\\\\");
  const isWinDrive = /^[a-zA-Z]:/.test(baseDir);

  let prefix = "";
  let rest = baseDir;
  if (isUnc) {
    const parts = baseDir.slice(2).split(/[\\/]+/).filter(Boolean);
    prefix = parts.length >= 2 ? `\\\\${parts[0]}\\${parts[1]}` : `\\\\${parts[0] || ""}`;
    rest = parts.slice(2).join("/");
  } else if (isWinDrive) {
    prefix = baseDir.slice(0, 2);
    rest = baseDir.slice(2).replace(/^[\\/]+/, "");
  } else if (baseDir.startsWith("/")) {
    prefix = "";
    rest = baseDir.slice(1);
  }

  const stack = rest.split(/[\\/]+/).filter(Boolean);
  const relSegments = String(relPath || "").split(/[\\/]+/).filter(Boolean);
  for (const seg of relSegments) {
    if (seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(seg);
    }
  }

  if (isUnc || isWinDrive) {
    return stack.length ? `${prefix}\\${stack.join("\\")}` : `${prefix}\\`;
  }
  return `/${stack.join("/")}`;
}

function splitFsFilePath(rawPath) {
  const s = String(rawPath || "").trim();
  const isWin = s.startsWith("\\\\") || /^[a-zA-Z]:[\\/]/.test(s) || s.includes("\\");
  const sep = isWin ? "\\" : "/";
  const normalized = isWin ? s.replace(/\//g, "\\") : s.replace(/\\/g, "/");
  const trailingSep = normalized.endsWith("\\") || normalized.endsWith("/");
  const trimmed = trailingSep ? normalized.replace(/[\\/]+$/, "") : normalized;
  const lastSep = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  const tail = lastSep >= 0 ? trimmed.slice(lastSep + 1) : trimmed;
  const looksLikeJsonFile = !trailingSep && /\.json$/i.test(tail);

  if (looksLikeJsonFile) {
    const dirPart = lastSep >= 0 ? trimmed.slice(0, lastSep) : "";
    return {
      isFile: true,
      dirPath: /^[a-zA-Z]:$/.test(dirPart) ? `${dirPart}\\` : dirPart,
      fileName: tail,
      fullPath: trimmed,
      separator: sep,
    };
  }

  return {
    isFile: false,
    dirPath: /^[a-zA-Z]:$/.test(trimmed) ? `${trimmed}\\` : trimmed,
    fileName: "",
    fullPath: "",
    separator: sep,
  };
}

export function isProjectConfigCustomized(config) {
  const cfg = normalizeProjectConfig(config);
  return Boolean(
    cfg.projectName ||
    cfg.projectNumber ||
    cfg.databasePath ||
    cfg.projectId ||
    cfg.lockToConfiguredProject ||
    (cfg.databaseFileName && cfg.databaseFileName !== DEFAULT_DATABASE_FILENAME)
  );
}

/**
 * Resolve the target database filepath from explicit project config or sibling file:// derivation.
 */
export function resolveTargetDatabasePath(projectConfig, locationHref = "") {
  const cfg = normalizeProjectConfig(projectConfig);
  const derived = deriveLocalDirectoryFromHref(locationHref);
  const isConfigured = isProjectConfigCustomized(cfg);

  if (cfg.databasePath) {
    const raw = cfg.databasePath;
    const isAbsolute = raw.startsWith("\\\\") || /^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith("/");

    if (isAbsolute) {
      const split = splitFsFilePath(raw);
      if (split.isFile) {
        return {
          fullPath: split.fullPath,
          dirPath: split.dirPath,
          fileName: split.fileName,
          source: "configured",
          isConfigured: true,
        };
      }
      const fn = cfg.databaseFileName || DEFAULT_DATABASE_FILENAME;
      return {
        fullPath: joinFsPath(split.dirPath, fn, split.separator),
        dirPath: split.dirPath,
        fileName: fn,
        source: "configured",
        isConfigured: true,
      };
    }

    // Relative databasePath (e.g., "./DO_NOT_DELETE_Log_Data.json" or "../Logs/Data.json")
    if (derived.isFileUrl && derived.dirPath) {
      const resolved = resolveRelativeFsPath(derived.dirPath, raw, derived.separator);
      const split = splitFsFilePath(resolved);
      if (split.isFile) {
        return {
          fullPath: split.fullPath,
          dirPath: split.dirPath,
          fileName: split.fileName,
          source: "configured",
          isConfigured: true,
        };
      }
      const fn = cfg.databaseFileName || DEFAULT_DATABASE_FILENAME;
      return {
        fullPath: joinFsPath(split.dirPath, fn, split.separator),
        dirPath: split.dirPath,
        fileName: fn,
        source: "configured",
        isConfigured: true,
      };
    }

    // Relative path without a file:// base (e.g., http/https)
    const split = splitFsFilePath(raw);
    const fn = split.isFile ? split.fileName : (cfg.databaseFileName || DEFAULT_DATABASE_FILENAME);
    return {
      fullPath: split.isFile ? split.fullPath : joinFsPath(split.dirPath, fn, split.separator),
      dirPath: split.dirPath,
      fileName: fn,
      source: "configured",
      isConfigured: true,
    };
  }

  // No explicit databasePath: auto-derive sibling database file when opened via file://
  if (derived.isFileUrl && derived.dirPath) {
    const fn = cfg.databaseFileName || DEFAULT_DATABASE_FILENAME;
    return {
      fullPath: joinFsPath(derived.dirPath, fn, derived.separator),
      dirPath: derived.dirPath,
      fileName: fn,
      source: "derived",
      isConfigured,
    };
  }

  return {
    fullPath: "",
    dirPath: "",
    fileName: cfg.databaseFileName || DEFAULT_DATABASE_FILENAME,
    source: "none",
    isConfigured,
  };
}

/**
 * Guardrail: detect when a user opens a database file that doesn't match a configured project HTML.
 */
export function checkDatabaseMismatch(projectConfig, loadedData, openedFileName, targetInfo = null) {
  const cfg = normalizeProjectConfig(projectConfig);
  const reasons = [];

  const enforce = cfg.lockToConfiguredProject || Boolean(cfg.projectId) || Boolean(cfg.projectName);
  const loadedProject = loadedData && loadedData.project && typeof loadedData.project === "object"
    ? loadedData.project
    : {};

  if (cfg.projectId && loadedProject.projectId && cfg.projectId !== loadedProject.projectId) {
    const loadedLabel = loadedProject.name ? ` ("${loadedProject.name}")` : "";
    reasons.push(`This database belongs to a different project${loadedLabel}.`);
  } else if (enforce && cfg.projectName && loadedProject.name) {
    const normExpected = cfg.projectName.trim().toLowerCase().replace(/\s+/g, " ");
    const normLoaded = loadedProject.name.trim().toLowerCase().replace(/\s+/g, " ");
    if (normExpected && normLoaded && normExpected !== normLoaded) {
      reasons.push(`Expected project "${cfg.projectName}", but this database is "${loadedProject.name}".`);
    }
  }

  const expectedFileName = (targetInfo && targetInfo.fileName) || cfg.databaseFileName || "";
  const explicitFileExpected = cfg.lockToConfiguredProject
    || Boolean(cfg.databasePath)
    || (cfg.databaseFileName && cfg.databaseFileName !== DEFAULT_DATABASE_FILENAME);
  if (
    explicitFileExpected &&
    expectedFileName &&
    openedFileName &&
    expectedFileName.toLowerCase() !== String(openedFileName).trim().toLowerCase()
  ) {
    reasons.push(`Expected database filename "${expectedFileName}", but opened "${openedFileName}".`);
  }

  return {
    mismatched: reasons.length > 0,
    reasons,
  };
}

/**
 * Build a valid File System Access API picker ID (1-32 chars, [A-Za-z0-9_-]) scoped per project path.
 */
export function buildPickerId(scopeKey) {
  const str = String(scopeKey || "default");
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, "0");
  return `mclogface_${hex}`;
}

/**
 * Suggest a clean filename when exporting a project-configured HTML launcher.
 */
export function buildConfiguredHtmlFilename(projectName, projectNumber, currentHref = "") {
  const derived = deriveLocalDirectoryFromHref(currentHref);
  const currentFile = derived.fileName || "";
  if (
    currentFile &&
    /\.html?$/i.test(currentFile) &&
    !/^Submittal_RFI_Log_Template(_Offline)?\.html?$/i.test(currentFile) &&
    !/^index\.html?$/i.test(currentFile)
  ) {
    return currentFile;
  }

  const clean = s => String(s || "").trim().replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const parts = [clean(projectNumber), clean(projectName)].filter(Boolean);
  if (parts.length) {
    return `${parts.join("_").slice(0, 56)}_Submittal_RFI_Log.html`;
  }
  return "Submittal_RFI_Log.html";
}

/**
 * Update the <meta name="mclogface:..."> tags and <title> inside a pristine HTML snapshot.
 */
export function applyProjectConfigToHtml(pristineHtml, rawConfig) {
  const cfg = normalizeProjectConfig(rawConfig);
  let out = String(pristineHtml || "");

  const metaValues = {
    "mclogface:project-name": cfg.projectName,
    "mclogface:project-number": cfg.projectNumber,
    "mclogface:database-path": cfg.databasePath,
    "mclogface:database-filename": cfg.databaseFileName || DEFAULT_DATABASE_FILENAME,
    "mclogface:project-id": cfg.projectId,
    "mclogface:lock-to-project": cfg.lockToConfiguredProject ? "true" : "false",
  };

  for (const [metaName, value] of Object.entries(metaValues)) {
    const escaped = escapeAttr(value);
    const re = new RegExp(`(<meta\\s+name="${metaName}"\\s+content=")[^"]*("\\s*/?>)`, "i");
    if (re.test(out)) {
      out = out.replace(re, (_, prefix, suffix) => `${prefix}${escaped}${suffix}`);
    } else if (out.includes("</head>")) {
      out = out.replace("</head>", () => `  <meta name="${metaName}" content="${escaped}" />\n</head>`);
    }
  }

  const pageTitle = cfg.projectName
    ? `${cfg.projectName}${cfg.projectNumber ? ` (${cfg.projectNumber})` : ""} — Submittal & RFI Log`
    : "Project Submittal & RFI Log";
  out = out.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeTitle(pageTitle)}</title>`);

  return out;
}

export function generateProjectId() {
  return `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
