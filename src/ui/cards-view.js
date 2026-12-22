import { escapeHtml, DEFAULT_PROJECT_LISTS } from "../core/config.js";
import { computeDaysLeft, computeRowStatus, isDatePlaceholder } from "../core/date-status.js";
import { buildHref, buildDisplayPath } from "../core/paths.js";
import { getSubmittalBaseKey, getRevisionChain } from "../core/revisions.js";

// =======================================================================
// Data Cards View Renderer — Inline Quick Controls, Revision Chains & Remarks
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
      <button class="copy-btn" type="button" data-action="copy-path" data-path="${escapeHtml(disp)}" data-tooltip="Copy full Windows or network path">Copy</button>
    </li>`;
}

function renderSelectOptions(options, currentVal, includeBlank = false) {
  const list = includeBlank ? ["", ...options.filter(Boolean)] : [...options];
  if (currentVal && !list.includes(currentVal)) list.push(currentVal);
  return list.map(o =>
    `<option value="${escapeHtml(o)}"${currentVal === o ? " selected" : ""}>${escapeHtml(o || "—")}</option>`
  ).join("");
}

export function renderDataCards({
  rows,
  allTabRows = null,
  activeTab,
  canEdit,
  subBase,
  rfiBase,
  subfoldersExpanded,
  cardColorMode = "header",
  projectLists = null,
  rawTextCache,
}) {
  const isSub = activeTab === "submittals";
  const baseRaw = isSub ? subBase : rfiBase;
  const fullList = Array.isArray(allTabRows) ? allTabRows : rows;
  const lists = projectLists || DEFAULT_PROJECT_LISTS;

  const cardsHtml = rows.map(row => {
    const st = getCardStatusBadge(row);
    const num = (isSub ? row.submittalNo : row.rfiNo) || "(No #)";
    const title = (isSub ? row.description : row.subject) || "(No description)";
    const hasAlertRemark = /ADDENDUM|URGENT|STILL NEED TO ADD|Needs Return Date/i.test(row.remarks || "");
    const files = Array.isArray(row.files) ? row.files : [];
    const hasRaw = Boolean(rawTextCache && rawTextCache[row.id]);
    const chain = isSub ? getRevisionChain(row, fullList) : [];
    const baseKey = isSub ? getSubmittalBaseKey(row) : "";

    const primaryFiles = files.filter(f => f.stageCls !== "stage-subfolder");
    const subFolderFiles = files.filter(f => f.stageCls === "stage-subfolder");

    let filesHtml = "";
    if (!files.length) {
      filesHtml = `<div class="card-files-empty">No linked files yet. Use Refresh Links to scan connected project folders.</div>`;
    } else {
      if (primaryFiles.length) {
        filesHtml += `<ul class="file-list">${primaryFiles.map(f => renderCardFileRow(f, baseRaw)).join("")}</ul>`;
      }
      if (subFolderFiles.length) {
        const folderName = subFolderFiles[0].stage || "Working Subfolder";
        if (subFolderFiles.length <= 3) {
          filesHtml += `<ul class="file-list" style="margin-top:4px;">${subFolderFiles.map(f => renderCardFileRow(f, baseRaw)).join("")}</ul>`;
        } else {
          filesHtml += `
            <details class="sub-group"${subfoldersExpanded ? " open" : ""}>
              <summary>
                <span>${escapeHtml(folderName)}</span>
                <span>${subFolderFiles.length} files</span>
              </summary>
              <ul class="file-list">${subFolderFiles.map(f => renderCardFileRow(f, baseRaw)).join("")}</ul>
            </details>`;
        }
      }
    }

    // In edit mode, Work Stage / Ball in Court / Returned / Disposition live in inline quick controls below
    const facts = canEdit
      ? [
          ["Discipline", row.discipline, false],
          ["Received", row.receivedFromCm, false],
          ["Due Date", row.dueDate, st.key === "overdue"],
          ["Fwd Cons.", row.fwdConsultant, false],
          ["Rec'd Cons.", row.recdConsultant, false],
        ].filter(([, val]) => val && String(val).trim() !== "" && !isDatePlaceholder(val))
      : [
          ["Discipline", row.discipline, false],
          ["Ball in Court", row.ballInCourt, false],
          ["Work Stage", row.workStage || (row.ballInCourt === "Closed" ? "Closed" : ""), false],
          ["Received", row.receivedFromCm, false],
          ["Due Date", row.dueDate, st.key === "overdue"],
          ["Returned", row.returnedToCm, false],
          ["Fwd Cons.", row.fwdConsultant, false],
          ["Rec'd Cons.", row.recdConsultant, false],
          ...(isSub ? [["Disposition", row.disposition, false]] : []),
        ].filter(([, val]) => val && String(val).trim() !== "" && !isDatePlaceholder(val));

    const retVal = isDatePlaceholder(row.returnedToCm) ? "" : (row.returnedToCm || "");
    const quickControlsHtml = canEdit ? `
      <div class="card-quick-grid">
        <label class="card-quick-field">
          <span class="fact-label">Work Stage</span>
          <select class="card-quick-select" data-card-field="workStage" data-id="${escapeHtml(row.id)}" aria-label="Work Stage for ${escapeHtml(num)}">
            ${renderSelectOptions(lists.workStages, row.workStage || "", true)}
          </select>
        </label>
        <label class="card-quick-field">
          <span class="fact-label">Ball in Court</span>
          <select class="card-quick-select" data-card-field="ballInCourt" data-id="${escapeHtml(row.id)}" aria-label="Ball in Court for ${escapeHtml(num)}">
            ${renderSelectOptions(lists.ballInCourt, row.ballInCourt || "Architect", false)}
          </select>
        </label>
        <label class="card-quick-field">
          <span class="fact-label">Returned to CM</span>
          <input class="card-date-input date-input" type="text" value="${escapeHtml(retVal)}" placeholder="--" data-card-field="returnedToCm" data-id="${escapeHtml(row.id)}" aria-label="Returned to CM for ${escapeHtml(num)}" autocomplete="off" spellcheck="false" data-tooltip="Type MM/DD/YYYY or 't' for today" />
        </label>
        ${isSub ? `
        <label class="card-quick-field">
          <span class="fact-label">Disposition</span>
          <select class="card-quick-select" data-card-field="disposition" data-id="${escapeHtml(row.id)}" aria-label="Disposition for ${escapeHtml(num)}">
            ${renderSelectOptions(lists.dispositions, row.disposition || "", true)}
          </select>
        </label>` : ""}
      </div>` : "";

    const specBadge = isSub && (row.specSection || row.rev)
      ? `<span class="spec-pill">${row.specSection ? escapeHtml(row.specSection) : ""}${row.specSection && row.rev ? " · " : ""}${row.rev ? `Rev ${escapeHtml(row.rev)}` : ""}</span>`
      : "";

    const chainBadge = isSub && chain.length > 1
      ? `<button type="button" class="rev-chain-badge" data-action="filter-chain" data-base-key="${escapeHtml(baseKey)}" data-tooltip="Filter to all ${chain.length} revisions of ${escapeHtml(baseKey)}">${chain.length} revs</button>`
      : "";

    return `
      <article class="data-card" data-id="${escapeHtml(row.id)}" data-status="${st.key}">
        <div class="card-status-band">
          <div class="card-id-group">
            <span class="item-number">${escapeHtml(num)}</span>
            ${specBadge}
            ${chainBadge}
          </div>
          <span class="card-status-label">${escapeHtml(st.label)}</span>
        </div>

        <div class="card-body">
          <h3 class="card-title">${escapeHtml(title)}</h3>

          ${facts.length ? `
            <div class="card-facts">
              ${facts.map(([lbl, val, isOverdue]) => `
                <div class="fact-item">
                  <span class="fact-label">${escapeHtml(lbl)}</span>
                  <span class="fact-val${isOverdue ? " overdue-date" : ""}">${escapeHtml(val)}</span>
                </div>`).join("")}
            </div>` : ""}

          ${quickControlsHtml}

          ${(canEdit || row.remarks) ? `
            <div class="card-remarks">
              <div class="card-remarks-head">
                <span class="fact-label">Remarks</span>
                ${hasAlertRemark ? `<span class="card-remarks-flag">Note</span>` : ""}
              </div>
              <textarea class="card-remarks-input" rows="1" data-card-remarks-id="${escapeHtml(row.id)}" placeholder="${canEdit ? "Add remarks…" : ""}" aria-label="Remarks for ${escapeHtml(num)}"${canEdit ? "" : " disabled"}>${escapeHtml(row.remarks || "")}</textarea>
            </div>` : ""}

          <div class="card-files">
            <div class="files-header">
              <span>Linked Files</span>
              <span>${files.length}</span>
            </div>
            ${filesHtml}
          </div>
        </div>

        <div class="card-actions">
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="${escapeHtml(row.id)}"${canEdit ? "" : " disabled"} data-tooltip="Edit all fields in modal">Edit</button>
            ${isSub ? `<button type="button" class="btn btn-ghost btn-sm" data-action="resubmit" data-id="${escapeHtml(row.id)}"${canEdit ? "" : " disabled"} data-tooltip="Create next Revision (auto-increments Rev &amp; closes this superseded rev)">Resubmit</button>` : ""}
          </div>
          <div class="card-actions-right">
            ${hasRaw ? `<button type="button" class="icon-btn" data-action="inspect" data-id="${escapeHtml(row.id)}" aria-label="Inspect imported PDF text" data-tooltip="Inspect imported PDF text">
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            </button>` : ""}
            <button type="button" class="icon-btn" data-action="duplicate" data-id="${escapeHtml(row.id)}" aria-label="Duplicate item"${canEdit ? "" : " disabled"} data-tooltip="Duplicate item">
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete" data-id="${escapeHtml(row.id)}" aria-label="Delete item"${canEdit ? "" : " disabled"} data-tooltip="Delete item (with Undo)">
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
            </button>
          </div>
        </div>
      </article>`;
  }).join("");

  const modeCls = cardColorMode === "full" ? " full-card-color" : "";
  return `<div class="cards-grid${modeCls}">${cardsHtml}</div>`;
}
