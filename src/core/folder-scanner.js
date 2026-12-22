// =======================================================================
// Live Folder Link Scanner & Stage Classifier (Pure + FileSystemDir Walker)
// =======================================================================
export function shouldIgnoreFile(name) {
  const n = String(name || "").trim();
  if (!n) return true;
  if (n.startsWith(".") || n.startsWith("~$")) return true;
  if (/^(thumbs\.db|desktop\.ini|do_not_delete_log_data\.json)$/i.test(n)) return true;
  return false;
}

export function inferFileStage(relPath) {
  const normalized = String(relPath || "").replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  const dirs = parts.slice(0, -1);
  const folder = dirs.join("/");
  const lowerFolder = folder.toLowerCase();
  const topDir = (dirs[0] || "").toLowerCase();
  const lastDir = dirs[dirs.length - 1] || "";

  if (/(?:^|\/)(?:3[-_\s]*)?(?:returned|response)/i.test(lowerFolder)) {
    return { folder, stage: lastDir.replace(/^\d+[-_\s]*/, "") || "Returned to CM", stageCls: "stage-returned", order: 4 };
  }
  if (/(?:received\s+from\s+(?:mep|consultant|struct|elec|mech|civil|fire)|consultant)/i.test(lowerFolder)) {
    return { folder, stage: lastDir || "Consultant", stageCls: "stage-mep", order: 3 };
  }
  if (/(?:^|\/)(?:1[-_\s]*)?received/i.test(topDir)) {
    if (/(?:^|\/)done(?:$|\/)/i.test(lowerFolder)) {
      return { folder, stage: "Received (Done)", stageCls: "stage-received-done", order: 1 };
    }
    return { folder, stage: "Received from CM", stageCls: "stage-received", order: 0 };
  }
  if (/(?:^|\/)(?:2[-_\s]*)?working/i.test(topDir)) {
    if (dirs.length >= 2) {
      return { folder, stage: lastDir, stageCls: "stage-subfolder", order: 3 };
    }
    return { folder, stage: "Working Folder", stageCls: "stage-working", order: 2 };
  }
  if (dirs.length >= 2) {
    return { folder, stage: lastDir, stageCls: "stage-subfolder", order: 3 };
  }
  return { folder, stage: lastDir || "Project File", stageCls: "stage-received", order: 0 };
}

function normalizeRfiNum(str) {
  const m = String(str || "").match(/(?:^|[^a-z0-9])rfi[\s_-]*0*(\d+)(?!\d)/i);
  return m ? parseInt(m[1], 10) : null;
}

export function matchRowForFilePath(relPath, rows, kind) {
  const cleanPath = String(relPath || "").replace(/\\/g, "/");
  const lowerPath = cleanPath.toLowerCase();

  if (kind === "submittals") {
    // Prefer longest submittalNo match first so rev-specific IDs beat prefixes
    const candidates = rows
      .filter(r => r.submittalNo && String(r.submittalNo).trim().length >= 3)
      .sort((a, b) => String(b.submittalNo).trim().length - String(a.submittalNo).trim().length);

    for (const r of candidates) {
      const token = String(r.submittalNo).trim().toLowerCase();
      if (lowerPath.includes(token)) return r;
    }
    return null;
  }

  // RFIs: match exact rfiNo token OR normalized RFI integer across filename or working subfolder
  for (const r of rows) {
    const rawNo = String(r.rfiNo || "").trim();
    if (!rawNo) continue;
    if (lowerPath.includes(rawNo.toLowerCase())) return r;
    const rowNum = normalizeRfiNum(rawNo) ?? (/^\d+$/.test(rawNo) ? parseInt(rawNo, 10) : null);
    if (rowNum !== null) {
      const pathNum = normalizeRfiNum(cleanPath);
      if (pathNum !== null && pathNum === rowNum) return r;
    }
  }
  return null;
}

export function mergeScannedFilesIntoRows(rows, scannedPaths, kind) {
  const buckets = new Map();
  let matchedFiles = 0;
  let unmatchedFiles = 0;

  for (const rawPath of scannedPaths) {
    const cleanPath = String(rawPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
    const name = cleanPath.split("/").pop() || "";
    if (shouldIgnoreFile(name)) continue;

    const row = matchRowForFilePath(cleanPath, rows, kind);
    if (!row) {
      unmatchedFiles += 1;
      continue;
    }

    const stageInfo = inferFileStage(cleanPath);
    const entry = {
      path: cleanPath,
      name,
      folder: stageInfo.folder,
      stage: stageInfo.stage,
      stageCls: stageInfo.stageCls,
      order: stageInfo.order,
    };

    if (!buckets.has(row.id)) buckets.set(row.id, []);
    buckets.get(row.id).push(entry);
    matchedFiles += 1;
  }

  let updatedRows = 0;
  for (const row of rows) {
    const found = buckets.get(row.id) || [];
    found.sort((a, b) => (a.order - b.order) || a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" }));
    if (found.length > 0 || scannedPaths.length > 0) {
      const prevJson = JSON.stringify(row.files || []);
      const nextJson = JSON.stringify(found);
      if (prevJson !== nextJson) {
        row.files = found;
        updatedRows += 1;
      }
    }
  }

  return { matchedFiles, updatedRows, unmatchedFiles };
}

export async function walkDirectoryHandle(dirHandle, prefix = "") {
  const out = [];
  if (!dirHandle || typeof dirHandle.entries !== "function") return out;

  for await (const [name, handle] of dirHandle.entries()) {
    if (shouldIgnoreFile(name)) continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === "file") {
      out.push(rel);
    } else if (handle.kind === "directory") {
      const nested = await walkDirectoryHandle(handle, rel);
      for (const item of nested) out.push(item);
    }
  }
  return out;
}

export async function resolveRootSubfolders(rootHandle, maxDepth = 3) {
  let subHandle = null;
  let rfiHandle = null;
  let subRelPath = "";
  let rfiRelPath = "";
  if (!rootHandle || typeof rootHandle.entries !== "function") {
    return { subHandle, rfiHandle, subRelPath, rfiRelPath, usedRootFallback: false };
  }

  async function scan(dir, depth, prefix) {
    if (depth > maxDepth || (subHandle && rfiHandle)) return;
    const nestedDirs = [];
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind !== "directory" || shouldIgnoreFile(name)) continue;
      if (/^(?:backup|backups|archive|old|superseded|node_modules|\.git)$/i.test(name)) continue;
      const rel = prefix ? `${prefix}/${name}` : name;
      if (!subHandle && /submittal/i.test(name)) {
        subHandle = handle;
        subRelPath = rel;
      } else if (!rfiHandle && /(?:^|[^a-z])rfis?(?:$|[^a-z])/i.test(name)) {
        rfiHandle = handle;
        rfiRelPath = rel;
      } else {
        nestedDirs.push({ handle, rel });
      }
    }
    for (const next of nestedDirs) {
      if (subHandle && rfiHandle) break;
      await scan(next.handle, depth + 1, next.rel);
    }
  }

  await scan(rootHandle, 1, "");

  // If neither dedicated subfolder was found, fall back to scanning the chosen root folder directly
  // so flat/combined project folders still match Submittals and RFIs seamlessly.
  if (!subHandle && !rfiHandle) {
    return {
      subHandle: rootHandle,
      rfiHandle: rootHandle,
      subRelPath: "",
      rfiRelPath: "",
      usedRootFallback: true,
    };
  }
  return { subHandle, rfiHandle, subRelPath, rfiRelPath, usedRootFallback: false };
}
