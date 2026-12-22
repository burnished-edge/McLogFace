import { SUBMITTAL_COLUMNS, RFI_COLUMNS, escapeHtml, slugify } from "../core/config.js";
import { computeDaysLeft, formatDaysLeft, computeRowStatus, computeKpis, isDatePlaceholder } from "../core/date-status.js";
import { resolvePaletteForTheme, hexToRgb } from "../core/palette.js";

// =======================================================================
// 7. PDF Export (Matches Custom Project Palette, Hierarchy & Row Shading)
// =======================================================================
function getPdfStatusStyle(pal, status) {
  switch (status) {
    case "complete": return { bg: hexToRgb(pal.statusCompleteBg), ink: hexToRgb(pal.statusCompleteInk), hexBg: pal.statusCompleteBg, hexInk: pal.statusCompleteInk };
    case "overdue":  return { bg: hexToRgb(pal.statusOverdueBg),  ink: hexToRgb(pal.statusOverdueInk),  hexBg: pal.statusOverdueBg,  hexInk: pal.statusOverdueInk };
    case "soon":     return { bg: hexToRgb(pal.statusSoonBg),     ink: hexToRgb(pal.statusSoonInk),     hexBg: pal.statusSoonBg,     hexInk: pal.statusSoonInk };
    case "progress": return { bg: hexToRgb(pal.statusProgressBg), ink: hexToRgb(pal.statusProgressInk), hexBg: pal.statusProgressBg, hexInk: pal.statusProgressInk };
    default:         return { bg: hexToRgb(pal.statusOpenBg),     ink: hexToRgb(pal.statusOpenInk),     hexBg: pal.statusOpenBg,     hexInk: pal.statusOpenInk };
  }
}

export function exportPdfLandscape({ data, activeTab, scope, rowScope, rowStyle = "clean", getExportRows, showToast }) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    showToast("PDF export library is offline — opening browser Print to PDF instead.");
    exportViaBrowserPrint({ data, activeTab, scope, rowScope, rowStyle, getExportRows });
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

    const head = isSub
      ? [["Submittal #", "Spec", "Rev", "Description", "Discipline", "Work Stage", "Ball in Court", "Rec'd CM", "Due Date", "Days Left", "Fwd Cons.", "Rec'd Cons.", "Ret. to CM", "Disposition", "Remarks"]]
      : [["RFI #", "Subject / Description", "Discipline", "Work Stage", "Ball in Court", "Rec'd CM", "Due Date", "Days Left", "Fwd Cons.", "Rec'd Cons.", "Ret. to CM", "Remarks"]];

    const colStyles = isSub ? {
      0:  { cellWidth: 0.84, halign: "left",   fontStyle: "bold" },
      1:  { cellWidth: 0.54, halign: "left" },
      2:  { cellWidth: 0.32, halign: "center" },
      3:  { cellWidth: 1.66, halign: "left" },
      4:  { cellWidth: 0.62, halign: "left" },
      5:  { cellWidth: 0.66, halign: "left" },
      6:  { cellWidth: 0.54, halign: "left" },
      7:  { cellWidth: 0.60, halign: "left" },
      8:  { cellWidth: 0.60, halign: "left" },
      9:  { cellWidth: 0.48, halign: "center", fontStyle: "bold" },
      10: { cellWidth: 0.58, halign: "left" },
      11: { cellWidth: 0.58, halign: "left" },
      12: { cellWidth: 0.58, halign: "left" },
      13: { cellWidth: 0.72, halign: "left" },
      14: { cellWidth: 0.98, halign: "left" },
    } : {
      0:  { cellWidth: 0.58, halign: "left",   fontStyle: "bold" },
      1:  { cellWidth: 2.28, halign: "left" },
      2:  { cellWidth: 0.68, halign: "left" },
      3:  { cellWidth: 0.74, halign: "left" },
      4:  { cellWidth: 0.62, halign: "left" },
      5:  { cellWidth: 0.66, halign: "left" },
      6:  { cellWidth: 0.64, halign: "left" },
      7:  { cellWidth: 0.54, halign: "center", fontStyle: "bold" },
      8:  { cellWidth: 0.66, halign: "left" },
      9:  { cellWidth: 0.66, halign: "left" },
      10: { cellWidth: 0.66, halign: "left" },
      11: { cellWidth: 1.58, halign: "left" },
    };

    const daysColIdx = isSub ? 9 : 7;
    const rowStatuses = rows.map(r => computeRowStatus(r));
    const cleanDate = v => (isDatePlaceholder(v) ? "--" : (v || ""));
    const body = rows.length ? rows.map(r => {
      const dStr = formatDaysLeft(computeDaysLeft(r));
      if (isSub) {
        return [
          r.submittalNo, r.specSection, r.rev, r.description, r.discipline,
          r.workStage, r.ballInCourt, cleanDate(r.receivedFromCm), cleanDate(r.dueDate), dStr,
          cleanDate(r.fwdConsultant), cleanDate(r.recdConsultant), cleanDate(r.returnedToCm), r.disposition, r.remarks,
        ];
      }
      return [
        r.rfiNo, r.subject, r.discipline, r.workStage, r.ballInCourt,
        cleanDate(r.receivedFromCm), cleanDate(r.dueDate), dStr, cleanDate(r.fwdConsultant), cleanDate(r.recdConsultant),
        cleanDate(r.returnedToCm), r.remarks,
      ];
    }) : [[{ content: `No ${isSub ? "submittals" : "RFIs"} recorded.`, colSpan: head[0].length, styles: { halign: "center", textColor: textMutedRgb } }]];

    doc.autoTable({
      startY: 1.18,
      margin: { left: 0.35, right: 0.35, top: 0.40, bottom: 0.42 },
      tableWidth: 10.30,
      head,
      body,
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: isSub ? 6.7 : 7.3,
        cellPadding: { top: 0.048, right: 0.045, bottom: 0.048, left: 0.045 },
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
        fontSize: isSub ? 6.6 : 7.1,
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
            // Clean View: crisp white/zebra rows + high-contrast status fill on Days Left & Item #
            // Closed (complete) rows use muted body ink so open & urgent items stand out
            cellData.cell.styles.fillColor = cellData.row.index % 2 === 1 ? [248, 250, 252] : [255, 255, 255];
            cellData.cell.styles.textColor = st === "complete" ? textMutedRgb : textPrimaryRgb;
            if (cellData.column.index === daysColIdx || cellData.column.index === 0) {
              cellData.cell.styles.fillColor = c.bg;
              cellData.cell.styles.textColor = c.ink;
            }
          }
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

export function exportViaBrowserPrint({ data, scope, rowScope, rowStyle = "clean", getExportRows }) {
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
    const cols = isSub ? SUBMITTAL_COLUMNS : RFI_COLUMNS;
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
        const highlight = rowStyle !== "classic" && (idx === 0 || col.type === "computed");
        const cellBg = highlight ? c.hexBg : rowBg;
        const cellFg = highlight ? c.hexInk : rowFg;
        const cls = `${col.type === "computed" || col.key === "rev" ? "c" : "l"}${(idx === 0 || col.type === "computed") ? " b" : ""}`;
        return `<td class="${cls}" style="background:${cellBg};color:${cellFg};border:0.5pt solid ${pal.borderColor};">${escapeHtml(val)}</td>`;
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
