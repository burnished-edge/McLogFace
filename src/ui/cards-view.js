import { escapeHtml } from "../core/config.js";
import { computeDaysLeft, computeRowStatus } from "../core/date-status.js";
import { buildHref, buildDisplayPath } from "../core/paths.js";

// =======================================================================
// Data Cards View Renderer (Pure HTML Generation)
// =======================================================================
export function getCardStatusBadge(row, referenceDate = null) {
  const key = computeRowStatus(row, referenceDate);
  const days = computeDaysLeft(row, referenceDate);
  let label;
  if (key === "complete") {
    label = "Complete";
  } else if (key === "overdue") {
    label = days !== null ? `Overdue (${Math.abs(days)}d)` : "Overdue";
  } else if (key === "soon") {
    label = days === 0 ? "Due Today" : `Due in ${days}d`;
  } else if (key === "progress") {
    label = row.workStage || "In Progress";
  } else {
    label = row.workStage || "Open";
  }
  return { key, cls: `st-${key}`, label };
}

function renderCardFileRow(fileObj, baseRaw) {
  const relPath = fileObj.path || fileObj.name || "";
  const href = buildHref(baseRaw, relPath);
  const disp = buildDisplayPath(baseRaw, relPath);
  const label = fileObj.name || relPath.split(/[\\/]/).pop() || "File";
  const stage = fileObj.stage || "Linked File";
  const stageCls = fileObj.stageCls || "stage-received";

  return `
    <li class="file-item" title="${escapeHtml(disp)}">
      <span class="stage-tag ${escapeHtml(stageCls)}">${escapeHtml(stage)}</span>
      <a class="file-link" href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(label)}</a>
      <button class="copy-btn" type="button" data-action="copy-path" data-path="${escapeHtml(disp)}">Copy Path</button>
    </li>`;
}

export function renderDataCards({
  rows,
  activeTab,
  canEdit,
  subBase,
  rfiBase,
  subfoldersExpanded,
  rawTextCache,
}) {
  const isSub = activeTab === "submittals";
  const baseRaw = isSub ? subBase : rfiBase;

  const cardsHtml = rows.map(row => {
    const st = getCardStatusBadge(row);
    const num = (isSub ? row.submittalNo : row.rfiNo) || "(No #)";
    const title = (isSub ? row.description : row.subject) || "(No description)";
    const hasAlertRemark = /ADDENDUM|URGENT|STILL NEED TO ADD|Needs Return Date/i.test(row.remarks || "");
    const files = Array.isArray(row.files) ? row.files : [];
    const hasRaw = Boolean(rawTextCache && rawTextCache[row.id]);

    const primaryFiles = files.filter(f => f.stageCls !== "stage-subfolder");
    const subFolderFiles = files.filter(f => f.stageCls === "stage-subfolder");

    let filesHtml = "";
    if (!files.length) {
      filesHtml = `<div class="card-files-empty">No linked project files yet.</div>`;
    } else {
      if (primaryFiles.length) {
        filesHtml += `<ul class="file-list">${primaryFiles.map(f => renderCardFileRow(f, baseRaw)).join("")}</ul>`;
      }
      if (subFolderFiles.length) {
        const folderName = subFolderFiles[0].stage || "Working Subfolder";
        if (subFolderFiles.length <= 3) {
          filesHtml += `<ul class="file-list" style="margin-top:6px;">${subFolderFiles.map(f => renderCardFileRow(f, baseRaw)).join("")}</ul>`;
        } else {
          filesHtml += `
            <details class="sub-group"${subfoldersExpanded ? " open" : ""}>
              <summary>
                <span>Working Subfolder: ${escapeHtml(folderName)}</span>
                <span>${subFolderFiles.length} files</span>
              </summary>
              <ul class="file-list">${subFolderFiles.map(f => renderCardFileRow(f, baseRaw)).join("")}</ul>
            </details>`;
        }
      }
    }

    const metaCells = isSub
      ? [
          ["Discipline", row.discipline, false],
          ["Ball in Court", row.ballInCourt, false],
          ["Work Stage", row.workStage || (row.ballInCourt === "Closed" ? "Closed" : ""), false],
          ["Received from CM", row.receivedFromCm, false],
          ["Due Date", row.dueDate, st.key === "overdue"],
          ["Returned to CM", row.returnedToCm, false],
          ["Fwd Consultant", row.fwdConsultant, false],
          ["Rec'd Consultant", row.recdConsultant, false],
          ["Disposition", row.disposition, false],
        ]
      : [
          ["Discipline", row.discipline, false],
          ["Ball in Court", row.ballInCourt, false],
          ["Work Stage", row.workStage || (row.ballInCourt === "Closed" ? "Closed" : ""), false],
          ["Received from CM", row.receivedFromCm, false],
          ["Due Date", row.dueDate, st.key === "overdue"],
          ["Returned to CM", row.returnedToCm, false],
          ["Fwd Consultant", row.fwdConsultant, false],
          ["Rec'd Consultant", row.recdConsultant, false],
          ["Log ID", row.id, false],
        ];

    const specBadge = isSub && (row.specSection || row.rev)
      ? `<span class="spec-pill">${row.specSection ? `Spec ${escapeHtml(row.specSection)}` : ""}${row.specSection && row.rev ? " &bull; " : ""}${row.rev ? `Rev ${escapeHtml(row.rev)}` : ""}</span>`
      : "";

    return `
      <article class="data-card ${st.cls}" data-id="${escapeHtml(row.id)}">
        <div class="card-top">
          <div class="card-top-row">
            <div class="card-id-group">
              <span class="type-pill ${isSub ? "sub" : "rfi"}">${isSub ? "Submittal" : "RFI"}</span>
              <span class="item-number">${escapeHtml(num)}</span>
              ${specBadge}
            </div>
            <span class="status-badge ${st.cls}">${escapeHtml(st.label)}</span>
          </div>
          <h3 class="card-title">${escapeHtml(title)}</h3>
        </div>

        <div class="card-meta">
          ${metaCells.map(([lbl, val, isOverdue]) => `
            <div class="meta-cell">
              <div class="meta-label">${escapeHtml(lbl)}</div>
              <div class="meta-val${!val ? " empty" : ""}${isOverdue ? " overdue-date" : ""}" title="${escapeHtml(val || "—")}">${escapeHtml(val || "—")}</div>
            </div>`).join("")}
        </div>

        ${row.remarks ? `
          <div class="card-remarks${hasAlertRemark ? " alert-note" : ""}">
            <strong>Remarks:</strong> ${escapeHtml(row.remarks)}
          </div>` : ""}

        <div class="card-files">
          <div class="files-header">
            <span>Linked Project Files</span>
            <span>${files.length} file${files.length === 1 ? "" : "s"}</span>
          </div>
          ${filesHtml}
        </div>

        <div class="card-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="${escapeHtml(row.id)}"${canEdit ? "" : " disabled"}>Edit</button>
          ${hasRaw ? `<button type="button" class="btn btn-ghost btn-sm" data-action="inspect" data-id="${escapeHtml(row.id)}">Inspect PDF</button>` : ""}
          <button type="button" class="btn btn-ghost btn-sm" data-action="duplicate" data-id="${escapeHtml(row.id)}"${canEdit ? "" : " disabled"}>Duplicate</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-id="${escapeHtml(row.id)}"${canEdit ? "" : " disabled"}>Delete</button>
        </div>
      </article>`;
  }).join("");

  return `<div class="cards-grid">${cardsHtml}</div>`;
}
