import { SUBMITTAL_COLUMNS, RFI_COLUMNS, escapeHtml, slugify } from "../core/config.js";
import { computeDaysLeft, formatDaysLeft, computeRowStatus, computeKpis, isDatePlaceholder } from "../core/date-status.js";
import { resolvePaletteForTheme, hexToRgb } from "../core/palette.js";

// =======================================================================
// 7. PDF Export (Matches Custom Palette, Visible Columns & Row Shading)
// =======================================================================
const PDF_COL_META = {
  submittalNo:    { label: "Submittal #",   weight: 0.88, align: "left",   bold: true },
  rfiNo:          { label: "RFI #",         weight: 0.62, align: "left",   bold: true },
  specSection:    { label: "Spec",          weight: 0.50, align: "left" },
  rev:            { label: "Rev",           weight: 0.30, align: "center" },
  description:    { label: "Description",   weight: 1.50, align: "left" },
  subject:        { label: "Subject / Description", weight: 2.30, align: "left" },
  discipline:     { label: "Disc.",         weight: 0.44, align: "left" },
  workStage:      { label: "Work Stage",    weight: 0.64, align: "left" },
  ballInCourt:    { label: "Ball in Court", weight: 0.72, align: "left" },
  receivedFromCm: { label: "Rec'd from CM", weight: 0.59, align: "left" },
  dueDate:        { label: "Due Date",      weight: 0.59, align: "left" },
  daysLeft:       { label: "Days Left",     weight: 0.46, align: "center", bold: true },
  fwdConsultant:  { label: "Fwd Cons.",     weight: 0.59, align: "left" },
  recdConsultant: { label: "Rec'd Cons.",   weight: 0.59, align: "left" },
  returnedToCm:   { label: "Ret. to CM",    weight: 0.59, align: "left" },
  disposition:    { label: "Disposition",   weight: 0.68, align: "left" },
  remarks:        { label: "Remarks",       weight: 1.24, align: "left" },
};

function getPdfStatusStyle(pal, status) {
  switch (status) {
    case "complete": return { bg: hexToRgb(pal.statusCompleteBg), ink: hexToRgb(pal.statusCompleteInk), hexBg: pal.statusCompleteBg, hexInk: pal.statusCompleteInk };
    case "overdue":  return { bg: hexToRgb(pal.statusOverdueBg),  ink: hexToRgb(pal.statusOverdueInk),  hexBg: pal.statusOverdueBg,  hexInk: pal.statusOverdueInk };
    case "soon":     return { bg: hexToRgb(pal.statusSoonBg),     ink: hexToRgb(pal.statusSoonInk),     hexBg: pal.statusSoonBg,     hexInk: pal.statusSoonInk };
    case "progress": return { bg: hexToRgb(pal.statusProgressBg), ink: hexToRgb(pal.statusProgressInk), hexBg: pal.statusProgressBg, hexInk: pal.statusProgressInk };
    default:         return { bg: hexToRgb(pal.statusOpenBg),     ink: hexToRgb(pal.statusOpenInk),     hexBg: pal.statusOpenBg,     hexInk: pal.statusOpenInk };
  }
}

export function exportPdfLandscape({ data, activeTab, scope, rowScope, rowStyle = "clean", getExportRows, getExportColumns, showToast }) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    showToast("PDF export library is offline — opening browser Print to PDF instead.");
    exportViaBrowserPrint({ data, scope, rowScope, rowStyle, getExportRows, getExportColumns });
    return;
  }

  const pal = resolvePaletteForTheme(data.project.palette, "light");
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "in", format: "letter" });
  const todayStr = new Date().toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
  const projName = (data.project.name || "PROJECT").trim();
  const projNum = (data.project.number || "").trim();

  const headerBgRgb = hexToRgb(pal.headerBg);
  const headerTextRgb = hexToRgb(pal.headerText);
  const tableHeadBgRgb = hexToRgb(pal.tableHeaderBg);
  const tableHeadTextRgb = hexToRgb(pal.tableHeaderText);
  const borderRgb = hexToRgb(pal.borderColor);
  const textPrimaryRgb = hexToRgb(pal.textPrimary);
  const textMutedRgb = hexToRgb(pal.textMuted);

  const sections = [];
  if (scope === "both" || scope === "submittals") sections.push("submittals");
  if (scope === "both" || scope === "rfis") sections.push("rfis");

  sections.forEach((tab, sIdx) => {
    if (sIdx > 0) doc.addPage("letter", "landscape");

    const isSub = tab === "submittals";
    const rows = getExportRows(tab, rowScope);
    const cols = typeof getExportColumns === "function"
      ? getExportColumns(tab)
      : (isSub ? SUBMITTAL_COLUMNS : RFI_COLUMNS);
    const kpis = computeKpis(rows);

    // Strong Title Banner matching UI header hierarchy
    doc.setFillColor(...headerBgRgb);
    doc.rect(0.35, 0.30, 10.30, 0.44, "F");
    doc.setTextColor(...headerTextRgb);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(`${projName}  —  ${isSub ? "Submittal Log" : "RFI Log"}`, 0.48, 0.56);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    const rightMeta = `${projNum ? `Proj. No. ${projNum}   |   ` : ""}As of ${todayStr}${rowScope === "filtered" && tab === activeTab ? "   (Filtered)" : ""}`;
    doc.text(rightMeta, 10.52, 0.56, { align: "right" });

    // Slim Status Summary Strip matching UI status chips
    const chipDefs = [
      { label: "ALL ITEMS",   value: kpis.total,    bg: [241, 244, 248], ink: textPrimaryRgb },
      { label: "OVERDUE",     value: kpis.overdue,  ...getPdfStatusStyle(pal, "overdue") },
      { label: "DUE SOON",    value: kpis.soon,     ...getPdfStatusStyle(pal, "soon") },
      { label: "IN PROGRESS", value: kpis.progress, ...getPdfStatusStyle(pal, "progress") },
      { label: "OPEN",        value: kpis.open,     ...getPdfStatusStyle(pal, "open") },
      { label: "COMPLETE",    value: kpis.complete, ...getPdfStatusStyle(pal, "complete") },
    ];
    const gap = 0.06;
    const chipW = (10.30 - gap * 5) / 6;
    chipDefs.forEach((k, i) => {
      const x = 0.35 + i * (chipW + gap);
      doc.setFillColor(...k.bg);
      doc.setDrawColor(...(i === 0 ? borderRgb : k.ink));
      doc.setLineWidth(0.008);
      doc.roundedRect(x, 0.80, chipW, 0.30, 0.03, 0.03, "FD");
      doc.setTextColor(...k.ink);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      doc.text(k.label, x + 0.09, 0.98);
      doc.setFontSize(9.5);
      doc.text(String(k.value), x + chipW - 0.09, 0.99, { align: "right" });
    });

    // Proportionally distribute 10.30in across the active exported columns
    const head = [cols.map(c => (PDF_COL_META[c.key] ? PDF_COL_META[c.key].label : c.label))];
    const totalWeight = cols.reduce((acc, c) => acc + (PDF_COL_META[c.key]?.weight || 0.7), 0) || 1;
    const colStyles = {};
    cols.forEach((c, i) => {
      const meta = PDF_COL_META[c.key] || { weight: 0.7, align: "left", bold: false };
      colStyles[i] = {
        cellWidth: +(10.30 * (meta.weight / totalWeight)).toFixed(3),
        halign: meta.align || "left",
        ...(meta.bold ? { fontStyle: "bold" } : {}),
      };
    });

    const daysColIdx = cols.findIndex(c => c.key === "daysLeft");
    const rowStatuses = rows.map(r => computeRowStatus(r));
    const cleanDate = v => (isDatePlaceholder(v) ? "--" : (v || ""));
    const body = rows.length ? rows.map(r => {
      const dStr = formatDaysLeft(computeDaysLeft(r));
      return cols.map(c => {
        if (c.type === "computed") return dStr;
        if (c.type === "date") return cleanDate(r[c.key]);
        return r[c.key] || "";
      });
    }) : [[{ content: `No ${isSub ? "submittals" : "RFIs"} recorded.`, colSpan: head[0].length, styles: { halign: "center", textColor: textMutedRgb } }]];

    const baseFont = cols.length <= 10 ? 7.6 : (isSub ? 6.7 : 7.3);

    doc.autoTable({
      startY: 1.18,
      margin: { left: 0.35, right: 0.35, top: 0.40, bottom: 0.42 },
      tableWidth: 10.30,
      head,
      body,
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: baseFont,
        cellPadding: { top: 0.046, right: 0.036, bottom: 0.046, left: 0.036 },
        lineColor: borderRgb,
        lineWidth: 0.006,
        valign: "middle",
        overflow: "linebreak",
        textColor: textPrimaryRgb,
      },
      headStyles: {
        fillColor: tableHeadBgRgb,
        textColor: tableHeadTextRgb,
        fontStyle: "bold",
        halign: "left",
        fontSize: Math.max(6.4, baseFont - 0.15),
      },
      columnStyles: colStyles,
      didParseCell: cellData => {
        if (cellData.section === "body" && rows.length) {
          const st = rowStatuses[cellData.row.index] || "open";
          const c = getPdfStatusStyle(pal, st);
          if (rowStyle === "classic") {
            cellData.cell.styles.fillColor = c.bg;
            cellData.cell.styles.textColor = c.ink;
          } else {
            cellData.cell.styles.fillColor = cellData.row.index % 2 === 1 ? [248, 250, 252] : [255, 255, 255];
            cellData.cell.styles.textColor = st === "complete" ? textMutedRgb : textPrimaryRgb;
            if (cellData.column.index === 0) {
              cellData.cell.styles.cellPadding = { top: 0.046, right: 0.036, bottom: 0.046, left: 0.095 };
            } else if (cellData.column.index === daysColIdx) {
              cellData.cell.styles.fillColor = c.bg;
              cellData.cell.styles.textColor = c.ink;
            }
          }
          if (st === "overdue") {
            cellData.cell.styles.fontStyle = "bold";
          }
        }
      },
      didDrawCell: cellData => {
        if (rowStyle !== "classic" && cellData.section === "body" && rows.length && cellData.column.index === 0) {
          const st = rowStatuses[cellData.row.index] || "open";
          const c = getPdfStatusStyle(pal, st);
          doc.setFillColor(...c.ink);
          doc.rect(cellData.cell.x, cellData.cell.y, 0.052, cellData.cell.height, "F");
        }
      },
    });
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...borderRgb);
    doc.setLineWidth(0.006);
    doc.line(0.35, 8.18, 10.65, 8.18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...textMutedRgb);
    doc.text(
      `${projName}${projNum ? ` (Proj. No. ${projNum})` : ""}  ·  Priority: Complete > Overdue > Due Soon (<=3d) > In Progress > Open`,
      0.35,
      8.32
    );
    doc.text(`Page ${p} of ${totalPages}`, 10.65, 8.32, { align: "right" });
  }

  const scopeSlug = scope === "both" ? "Submittal_and_RFI_Log" : (scope === "submittals" ? "Submittal_Log" : "RFI_Log");
  const outName = `${slugify(projName)}_${scopeSlug}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(outName);
  showToast(`Exported PDF: ${outName}`);
}

export function exportViaBrowserPrint({ data, scope, rowScope, rowStyle = "clean", getExportRows, getExportColumns }) {
  const pal = resolvePaletteForTheme(data.project.palette, "light");
  const root = document.getElementById("printRoot");
  const todayStr = new Date().toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
  const projName = (data.project.name || "PROJECT").trim();
  const projNum = (data.project.number || "").trim();
  const sections = [];
  if (scope === "both" || scope === "submittals") sections.push("submittals");
  if (scope === "both" || scope === "rfis") sections.push("rfis");

  root.innerHTML = sections.map(tab => {
    const isSub = tab === "submittals";
    const rows = getExportRows(tab, rowScope);
    const kpis = computeKpis(rows);
    const cols = typeof getExportColumns === "function"
      ? getExportColumns(tab)
      : (isSub ? SUBMITTAL_COLUMNS : RFI_COLUMNS);
    const ths = cols.map(c =>
      `<th style="background:${pal.tableHeaderBg};color:${pal.tableHeaderText};border:0.5pt solid ${pal.borderColor};">${escapeHtml(c.label)}</th>`
    ).join("");

    const trs = rows.map((r, rIdx) => {
      const st = computeRowStatus(r);
      const c = getPdfStatusStyle(pal, st);
      const rowBg = rowStyle === "classic" ? c.hexBg : (rIdx % 2 === 1 ? "#F8FAFC" : "#FFFFFF");
      const rowFg = rowStyle === "classic" ? c.hexInk : (st === "complete" ? pal.textMuted : pal.textPrimary);

      const tds = cols.map((col, idx) => {
        const rawVal = r[col.key] || "";
        const val = col.type === "computed"
          ? formatDaysLeft(computeDaysLeft(r))
          : (col.type === "date" && isDatePlaceholder(rawVal) ? "--" : rawVal);
        const isCleanId = rowStyle !== "classic" && idx === 0;
        const isCleanDays = rowStyle !== "classic" && col.type === "computed";
        const cellBg = isCleanDays ? c.hexBg : rowBg;
        const cellFg = isCleanDays ? c.hexInk : rowFg;
        const bandStyle = isCleanId ? `border-left:4pt solid ${c.hexInk};padding-left:6pt;` : "";
        const cls = `${col.type === "computed" || col.key === "rev" ? "c" : "l"}${(idx === 0 || col.type === "computed" || st === "overdue") ? " b" : ""}`;
        return `<td class="${cls}" style="background:${cellBg};color:${cellFg};border:0.5pt solid ${pal.borderColor};${bandStyle}">${escapeHtml(val)}</td>`;
      }).join("");
      return `<tr${st === "complete" ? ' style="opacity:0.7;"' : ""}>${tds}</tr>`;
    }).join("");

    return `
      <div class="print-section">
        <div class="print-banner" style="background:${pal.headerBg};color:${pal.headerText};">
          <h1>${escapeHtml(projName)} — ${isSub ? "Submittal Log" : "RFI Log"}</h1>
          <span>${projNum ? `Proj. No. ${escapeHtml(projNum)} | ` : ""}As of ${todayStr}</span>
        </div>
        <div class="print-strip">
          <div class="print-chip" style="background:#F1F4F8;color:${pal.textPrimary};border:0.75pt solid ${pal.borderColor};"><span>ALL</span><span class="print-chip-val">${kpis.total}</span></div>
          <div class="print-chip" style="background:${pal.statusOverdueBg};color:${pal.statusOverdueInk};border:0.75pt solid ${pal.statusOverdueInk};"><span>OVERDUE</span><span class="print-chip-val">${kpis.overdue}</span></div>
          <div class="print-chip" style="background:${pal.statusSoonBg};color:${pal.statusSoonInk};border:0.75pt solid ${pal.statusSoonInk};"><span>DUE SOON</span><span class="print-chip-val">${kpis.soon}</span></div>
          <div class="print-chip" style="background:${pal.statusProgressBg};color:${pal.statusProgressInk};border:0.75pt solid ${pal.statusProgressInk};"><span>IN PROGRESS</span><span class="print-chip-val">${kpis.progress}</span></div>
          <div class="print-chip" style="background:${pal.statusOpenBg};color:${pal.statusOpenInk};border:0.75pt solid ${pal.statusOpenInk};"><span>OPEN</span><span class="print-chip-val">${kpis.open}</span></div>
          <div class="print-chip" style="background:${pal.statusCompleteBg};color:${pal.statusCompleteInk};border:0.75pt solid ${pal.statusCompleteInk};"><span>COMPLETE</span><span class="print-chip-val">${kpis.complete}</span></div>
        </div>
        <table class="print-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
      </div>`;
  }).join("");

  window.print();
}
