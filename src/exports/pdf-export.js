import { SUBMITTAL_COLUMNS, RFI_COLUMNS, STATUS_COLORS, escapeHtml, slugify } from "../core/config.js";
import { computeDaysLeft, formatDaysLeft, computeRowStatus, computeKpis } from "../core/date-status.js";

// =======================================================================
// 7. PDF Export (8.5" x 11" Landscape via jsPDF + Offline Print Fallback)
// =======================================================================
export function exportPdfLandscape({ data, activeTab, scope, rowScope, getExportRows, showToast }) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    showToast("PDF export library is offline — opening browser Print to PDF instead.");
    exportViaBrowserPrint({ data, activeTab, scope, rowScope, getExportRows });
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "in", format: "letter" });
  const todayStr = new Date().toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
  const projName = (data.project.name || "PROJECT").trim();
  const projNum = (data.project.number || "").trim();

  const sections = [];
  if (scope === "both" || scope === "submittals") sections.push("submittals");
  if (scope === "both" || scope === "rfis") sections.push("rfis");

  sections.forEach((tab, sIdx) => {
    if (sIdx > 0) doc.addPage("letter", "landscape");

    const isSub = tab === "submittals";
    const rows = getExportRows(tab, rowScope);
    const kpis = computeKpis(rows);

    // Top Navy Title Banner
    doc.setFillColor(15, 41, 66);
    doc.rect(0.35, 0.32, 10.30, 0.36, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text(`${projName.toUpperCase()}  —  ${isSub ? "SUBMITTAL LOG" : "RFI LOG"}`, 0.48, 0.54);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    const rightMeta = `${projNum ? `Project #: ${projNum}   |   ` : ""}As of ${todayStr}${rowScope === "filtered" && tab === activeTab ? "   (Filtered View)" : ""}`;
    doc.text(rightMeta, 10.52, 0.54, { align: "right" });

    // 6 KPI Summary Boxes
    const kpiDefs = [
      { label: "TOTAL ITEMS", value: kpis.total, bg: [241, 245, 249], ink: [15, 23, 42] },
      { label: "COMPLETE", value: kpis.complete, bg: STATUS_COLORS.complete.bg, ink: STATUS_COLORS.complete.text },
      { label: "OVERDUE", value: kpis.overdue, bg: STATUS_COLORS.overdue.bg, ink: STATUS_COLORS.overdue.text },
      { label: "DUE SOON (<=3D)", value: kpis.soon, bg: STATUS_COLORS.soon.bg, ink: STATUS_COLORS.soon.text },
      { label: "IN PROGRESS", value: kpis.progress, bg: STATUS_COLORS.progress.bg, ink: STATUS_COLORS.progress.text },
      { label: "OPEN", value: kpis.open, bg: STATUS_COLORS.open.bg, ink: STATUS_COLORS.open.text },
    ];
    const gap = 0.06;
    const boxW = (10.30 - gap * 5) / 6;
    kpiDefs.forEach((k, i) => {
      const x = 0.35 + i * (boxW + gap);
      doc.setFillColor(...k.bg);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.006);
      doc.rect(x, 0.74, boxW, 0.38, "FD");
      doc.setTextColor(...k.ink);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.2);
      doc.text(k.label, x + boxW / 2, 0.87, { align: "center" });
      doc.setFontSize(10.5);
      doc.text(String(k.value), x + boxW / 2, 1.05, { align: "center" });
    });

    const head = isSub
      ? [["Submittal #", "Spec", "Rev", "Description", "Discipline", "Work Stage", "Ball in Court", "Rec'd CM", "Due Date", "Days Left", "Fwd Cons.", "Rec'd Cons.", "Ret. to CM", "Disposition", "Remarks"]]
      : [["RFI #", "Subject / Description", "Discipline", "Work Stage", "Ball in Court", "Rec'd CM", "Due Date", "Days Left", "Fwd Cons.", "Rec'd Cons.", "Ret. to CM", "Remarks"]];

    const colStyles = isSub ? {
      0:  { cellWidth: 0.84, halign: "center", fontStyle: "bold" },
      1:  { cellWidth: 0.54, halign: "center" },
      2:  { cellWidth: 0.32, halign: "center" },
      3:  { cellWidth: 1.66, halign: "left" },
      4:  { cellWidth: 0.62, halign: "center" },
      5:  { cellWidth: 0.66, halign: "center" },
      6:  { cellWidth: 0.54, halign: "center" },
      7:  { cellWidth: 0.60, halign: "center" },
      8:  { cellWidth: 0.60, halign: "center" },
      9:  { cellWidth: 0.48, halign: "center", fontStyle: "bold" },
      10: { cellWidth: 0.58, halign: "center" },
      11: { cellWidth: 0.58, halign: "center" },
      12: { cellWidth: 0.58, halign: "center" },
      13: { cellWidth: 0.72, halign: "center" },
      14: { cellWidth: 0.98, halign: "left" },
    } : {
      0:  { cellWidth: 0.58, halign: "center", fontStyle: "bold" },
      1:  { cellWidth: 2.28, halign: "left" },
      2:  { cellWidth: 0.68, halign: "center" },
      3:  { cellWidth: 0.74, halign: "center" },
      4:  { cellWidth: 0.62, halign: "center" },
      5:  { cellWidth: 0.66, halign: "center" },
      6:  { cellWidth: 0.64, halign: "center" },
      7:  { cellWidth: 0.54, halign: "center", fontStyle: "bold" },
      8:  { cellWidth: 0.66, halign: "center" },
      9:  { cellWidth: 0.66, halign: "center" },
      10: { cellWidth: 0.66, halign: "center" },
      11: { cellWidth: 1.58, halign: "left" },
    };

    const rowStatuses = rows.map(r => computeRowStatus(r));
    const body = rows.length ? rows.map(r => {
      const dStr = formatDaysLeft(computeDaysLeft(r));
      if (isSub) {
        return [
          r.submittalNo, r.specSection, r.rev, r.description, r.discipline,
          r.workStage, r.ballInCourt, r.receivedFromCm, r.dueDate, dStr,
          r.fwdConsultant, r.recdConsultant, r.returnedToCm, r.disposition, r.remarks,
        ];
      }
      return [
        r.rfiNo, r.subject, r.discipline, r.workStage, r.ballInCourt,
        r.receivedFromCm, r.dueDate, dStr, r.fwdConsultant, r.recdConsultant,
        r.returnedToCm, r.remarks,
      ];
    }) : [[{ content: `No ${isSub ? "submittals" : "RFIs"} recorded.`, colSpan: head[0].length, styles: { halign: "center", textColor: [71, 85, 105] } }]];

    doc.autoTable({
      startY: 1.20,
      margin: { left: 0.35, right: 0.35, top: 0.40, bottom: 0.40 },
      tableWidth: 10.30,
      head,
      body,
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: isSub ? 6.6 : 7.2,
        cellPadding: { top: 0.045, right: 0.04, bottom: 0.045, left: 0.04 },
        lineColor: [203, 213, 225],
        lineWidth: 0.006,
        valign: "middle",
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: [30, 58, 95],
        textColor: [255, 255, 255],
        fontStyle: "bold",
        halign: "center",
        fontSize: isSub ? 6.5 : 7.0,
      },
      columnStyles: colStyles,
      didParseCell: cellData => {
        if (cellData.section === "body" && rows.length) {
          const st = rowStatuses[cellData.row.index] || "open";
          const c = STATUS_COLORS[st];
          cellData.cell.styles.fillColor = c.bg;
          cellData.cell.styles.textColor = c.text;
        }
      },
    });
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.006);
    doc.line(0.35, 8.18, 10.65, 8.18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${projName}${projNum ? ` (${projNum})` : ""}  ·  Priority: Complete > Overdue > Due Soon (<=3d) > In Progress > Open`,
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

export function exportViaBrowserPrint({ data, scope, rowScope, getExportRows }) {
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
    const ths = cols.map(c => `<th>${escapeHtml(c.label)}</th>`).join("");
    const trs = rows.map(r => {
      const st = computeRowStatus(r);
      const c = STATUS_COLORS[st];
      const bg = `rgb(${c.bg.join(",")})`;
      const fg = `rgb(${c.text.join(",")})`;
      const tds = cols.map((col, idx) => {
        const val = col.type === "computed" ? formatDaysLeft(computeDaysLeft(r)) : (r[col.key] || "");
        const cls = `${col.alignLeft ? "l" : "c"}${(idx === 0 || col.type === "computed") ? " b" : ""}`;
        return `<td class="${cls}">${escapeHtml(val)}</td>`;
      }).join("");
      return `<tr style="background:${bg};color:${fg};">${tds}</tr>`;
    }).join("");

    return `
      <div class="print-section">
        <div class="print-banner">
          <h1>${escapeHtml(projName.toUpperCase())} — ${isSub ? "SUBMITTAL LOG" : "RFI LOG"}</h1>
          <span>${projNum ? `Project #: ${escapeHtml(projNum)} | ` : ""}As of ${todayStr}</span>
        </div>
        <div class="print-kpis">
          <div class="print-kpi" style="background:#F1F5F9;color:#0F172A;"><div class="print-kpi-lbl">Total</div><div class="print-kpi-val">${kpis.total}</div></div>
          <div class="print-kpi" style="background:#DCFCE7;color:#14532D;"><div class="print-kpi-lbl">Complete</div><div class="print-kpi-val">${kpis.complete}</div></div>
          <div class="print-kpi" style="background:#FEE2E2;color:#7F1D1D;"><div class="print-kpi-lbl">Overdue</div><div class="print-kpi-val">${kpis.overdue}</div></div>
          <div class="print-kpi" style="background:#FEF3C7;color:#78350F;"><div class="print-kpi-lbl">Due Soon (&le;3d)</div><div class="print-kpi-val">${kpis.soon}</div></div>
          <div class="print-kpi" style="background:#DBEAFE;color:#1E3A8A;"><div class="print-kpi-lbl">In Progress</div><div class="print-kpi-val">${kpis.progress}</div></div>
          <div class="print-kpi" style="background:#F1F5F9;color:#1E293B;"><div class="print-kpi-lbl">Open</div><div class="print-kpi-val">${kpis.open}</div></div>
        </div>
        <table class="print-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
      </div>`;
  }).join("");

  window.print();
}
