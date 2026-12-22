import { DISCIPLINES, WORK_STAGES, BALL_IN_COURT, DISPOSITIONS, STATUS_COLORS, slugify } from "../core/config.js";
import { parseUtcDate } from "../core/date-status.js";

// =======================================================================
// 8. Styled Excel Export (.xlsx via ExcelJS — Dynamic Row Ceiling)
// =======================================================================
export function estimateRowHeight(textsWithWidths) {
  let maxLines = 1;
  for (const [txt, colW] of textsWithWidths) {
    if (!txt) continue;
    const charsPerLine = Math.max(12, Math.floor(colW * 0.88));
    const lines = String(txt).split(/\r?\n/).reduce((acc, part) => acc + Math.max(1, Math.ceil(part.length / charsPerLine)), 0);
    if (lines > maxLines) maxLines = lines;
  }
  return maxLines <= 1 ? 24 : Math.round(24 + (maxLines - 1) * 14.5);
}

export async function exportExcelWorkbook({ data, userName, scope, rowScope, getExportRows, showToast }) {
  if (!window.ExcelJS) {
    showToast("Excel export library could not load (check internet access).");
    return;
  }

  const wb = new window.ExcelJS.Workbook();
  wb.creator = userName || "Submittal & RFI Log";
  wb.created = new Date();
  const projName = (data.project.name || "PROJECT").trim();
  const projNum = (data.project.number || "").trim();
  const thinBorder = { style: "thin", color: { argb: "FFCBD5E1" } };
  const cellBorder = { top: thinBorder, left: thinBorder, bottom: thinBorder, right: thinBorder };

  const buildSheet = tab => {
    const isSub = tab === "submittals";
    const rows = getExportRows(tab, rowScope);
    const maxRow = Math.max(200, 6 + rows.length + 100);

    const ws = wb.addWorksheet(isSub ? "Submittals" : "RFIs", {
      views: [{ state: "frozen", ySplit: 6 }],
      pageSetup: {
        paperSize: 1,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
      },
    });

    const lastColLetter = isSub ? "O" : "L";
    const colWidths = isSub
      ? [18, 13, 7, 38, 14, 17, 14, 15, 13, 12, 16, 17, 15, 22, 42]
      : [12, 44, 14, 17, 14, 15, 13, 12, 16, 17, 15, 48];
    colWidths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

    // Row 1: Title Banner
    ws.mergeCells(`A1:${lastColLetter}1`);
    const r1 = ws.getCell("A1");
    r1.value = `${projName.toUpperCase()}${projNum ? ` (${projNum})` : ""} — ${isSub ? "PROJECT SUBMITTAL LOG" : "PROJECT RFI LOG"}`;
    r1.font = { name: "Calibri", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
    r1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2942" } };
    r1.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 30;

    // Row 2: Priority Note
    ws.mergeCells(`A2:${lastColLetter}2`);
    const r2 = ws.getCell("A2");
    r2.value = "Auto Color Priority:  Complete (Returned Date)  >  Overdue (Past Due)  >  Due Soon (≤ 3 Days)  >  In Progress (Work Stage)  >  Open";
    r2.font = { name: "Calibri", size: 9.5, italic: true, color: { argb: "FF334155" } };
    r2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    r2.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(2).height = 20;

    // Rows 3–4: KPI Summary Cards (dynamic range through maxRow)
    const retCol = isSub ? "M" : "K";
    const dueCol = isSub ? "I" : "G";
    const stgCol = isSub ? "F" : "D";
    const kpiDefs = [
      { c1: "A", c2: "B", lbl: "TOTAL ITEMS", f: `COUNTA(A7:A${maxRow})`, bg: "FF1E3A5F", fg: "FFFFFFFF", vbg: "FFF1F5F9", vfg: "FF0F172A" },
      { c1: "C", c2: "D", lbl: "COMPLETE (Returned)", f: `COUNTA(${retCol}7:${retCol}${maxRow})`, bg: "FFDCFCE7", fg: "FF14532D", vbg: "FFDCFCE7", vfg: "FF14532D" },
      { c1: "E", c2: "F", lbl: "OVERDUE (Past Due)", f: `COUNTIFS(${retCol}7:${retCol}${maxRow},"",${dueCol}7:${dueCol}${maxRow},">"&0,${dueCol}7:${dueCol}${maxRow},"<"&TODAY())`, bg: "FFFEE2E2", fg: "FF7F1D1D", vbg: "FFFEE2E2", vfg: "FF7F1D1D" },
      { c1: "G", c2: "H", lbl: "DUE SOON (≤ 3 Days)", f: `COUNTIFS(${retCol}7:${retCol}${maxRow},"",${dueCol}7:${dueCol}${maxRow},">="&TODAY(),${dueCol}7:${dueCol}${maxRow},"<="&TODAY()+3)`, bg: "FFFEF3C7", fg: "FF78350F", vbg: "FFFEF3C7", vfg: "FF78350F" },
      { c1: "I", c2: "J", lbl: "IN PROGRESS (Active)", f: `SUMPRODUCT((A7:A${maxRow}<>"")*(${retCol}7:${retCol}${maxRow}="")*((${stgCol}7:${stgCol}${maxRow}="In Progress")+(${stgCol}7:${stgCol}${maxRow}="With Consultant")+(${stgCol}7:${stgCol}${maxRow}="Ready to Return")>0)*((${dueCol}7:${dueCol}${maxRow}="")+(${dueCol}7:${dueCol}${maxRow}>TODAY()+3)>0))`, bg: "FFDBEAFE", fg: "FF1E3A8A", vbg: "FFDBEAFE", vfg: "FF1E3A8A" },
      { c1: "K", c2: "L", lbl: "OPEN (Not Started)", f: `MAX(0,A4-C4-E4-G4-I4)`, bg: "FFF1F5F9", fg: "FF1E293B", vbg: "FFF1F5F9", vfg: "FF1E293B" },
    ];
    ws.getRow(3).height = 18;
    ws.getRow(4).height = 26;
    ws.getRow(5).height = 8;

    kpiDefs.forEach(k => {
      ws.mergeCells(`${k.c1}3:${k.c2}3`);
      ws.mergeCells(`${k.c1}4:${k.c2}4`);
      const cLbl = ws.getCell(`${k.c1}3`);
      cLbl.value = k.lbl;
      cLbl.font = { name: "Calibri", size: 9, bold: true, color: { argb: k.fg } };
      cLbl.fill = { type: "pattern", pattern: "solid", fgColor: { argb: k.bg } };
      cLbl.alignment = { vertical: "middle", horizontal: "center" };
      cLbl.border = cellBorder;

      const cVal = ws.getCell(`${k.c1}4`);
      cVal.value = { formula: k.f };
      cVal.font = { name: "Calibri", size: 14, bold: true, color: { argb: k.vfg } };
      cVal.fill = { type: "pattern", pattern: "solid", fgColor: { argb: k.vbg } };
      cVal.alignment = { vertical: "middle", horizontal: "center" };
      cVal.border = cellBorder;
    });

    // Row 6: Table Headers
    const headers = isSub
      ? ["Submittal #", "Spec Section", "Rev", "Description", "Discipline", "Work Stage", "Ball in Court", "Received from CM", "Due Date", "Days Left", "Fwd to Consultant", "Rec'd from Consultant", "Returned to CM", "Disposition", "Remarks"]
      : ["RFI #", "Subject / Description", "Discipline", "Work Stage", "Ball in Court", "Received from CM", "Due Date", "Days Left", "Fwd to Consultant", "Rec'd from Consultant", "Returned to CM", "Remarks"];
    const hdrRow = ws.getRow(6);
    hdrRow.height = 30;
    headers.forEach((h, idx) => {
      const cell = hdrRow.getCell(idx + 1);
      cell.value = h;
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = cellBorder;
    });

    const dateVal = s => {
      const d = parseUtcDate(s);
      return d ? d : (s || null);
    };

    rows.forEach((r, idx) => {
      const rowNum = 7 + idx;
      const wsRow = ws.getRow(rowNum);
      const vals = isSub ? [
        r.submittalNo || null,
        r.specSection || null,
        r.rev || null,
        r.description || null,
        r.discipline || null,
        r.workStage || null,
        r.ballInCourt || null,
        dateVal(r.receivedFromCm),
        dateVal(r.dueDate),
        { formula: `IF(OR(M${rowNum}<>"",NOT(ISNUMBER(I${rowNum}))),"",I${rowNum}-TODAY())` },
        dateVal(r.fwdConsultant),
        dateVal(r.recdConsultant),
        dateVal(r.returnedToCm),
        r.disposition || null,
        r.remarks || null,
      ] : [
        r.rfiNo || null,
        r.subject || null,
        r.discipline || null,
        r.workStage || null,
        r.ballInCourt || null,
        dateVal(r.receivedFromCm),
        dateVal(r.dueDate),
        { formula: `IF(OR(K${rowNum}<>"",NOT(ISNUMBER(G${rowNum}))),"",G${rowNum}-TODAY())` },
        dateVal(r.fwdConsultant),
        dateVal(r.recdConsultant),
        dateVal(r.returnedToCm),
        r.remarks || null,
      ];

      const leftCols = isSub ? new Set([4, 15]) : new Set([2, 12]);
      const textCols = isSub ? new Set([1, 2, 3]) : new Set([1]);
      const dateCols = isSub ? new Set([8, 9, 11, 12, 13]) : new Set([6, 7, 9, 10, 11]);
      const dlCol = isSub ? 10 : 8;

      vals.forEach((v, cIdx) => {
        const colIdx = cIdx + 1;
        const cell = wsRow.getCell(colIdx);
        cell.value = v;
        cell.font = { name: "Calibri", size: 10, bold: colIdx === dlCol };
        cell.alignment = {
          vertical: "middle",
          horizontal: leftCols.has(colIdx) ? "left" : "center",
          wrapText: leftCols.has(colIdx),
        };
        cell.border = cellBorder;
        if (textCols.has(colIdx)) cell.numFmt = "@";
        else if (dateCols.has(colIdx)) cell.numFmt = "mm/dd/yyyy";
        else if (colIdx === dlCol) cell.numFmt = '0" d";-0" d";"Due Today";""';
      });

      wsRow.height = isSub
        ? estimateRowHeight([[r.description, 38], [r.remarks, 42]])
        : estimateRowHeight([[r.subject, 44], [r.remarks, 48]]);
    });

    ws.autoFilter = `A6:${lastColLetter}${Math.max(7, 6 + rows.length)}`;

    // Dropdown validations dynamically sized to maxRow
    const addListVal = (colLetter, items) => {
      const listFormula = `"${items.filter(Boolean).join(",")}"`;
      for (let r = 7; r <= maxRow; r++) {
        ws.getCell(`${colLetter}${r}`).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [listFormula],
        };
      }
    };
    if (isSub) {
      addListVal("E", DISCIPLINES);
      addListVal("F", WORK_STAGES);
      addListVal("G", BALL_IN_COURT);
      addListVal("N", DISPOSITIONS);
    } else {
      addListVal("C", DISCIPLINES);
      addListVal("D", WORK_STAGES);
      addListVal("E", BALL_IN_COURT);
    }

    // 5-tier conditional formatting dynamically sized to maxRow
    const descCol = isSub ? "$D7" : "$B7";
    const cfRules = [
      { p: 1, f: `AND(OR($A7<>"",${descCol}<>""),$${retCol}7<>"")`, st: STATUS_COLORS.complete },
      { p: 2, f: `AND(OR($A7<>"",${descCol}<>""),$${retCol}7="",ISNUMBER($${dueCol}7),TODAY()>$${dueCol}7)`, st: STATUS_COLORS.overdue },
      { p: 3, f: `AND(OR($A7<>"",${descCol}<>""),$${retCol}7="",ISNUMBER($${dueCol}7),($${dueCol}7-TODAY())<=3)`, st: STATUS_COLORS.soon },
      { p: 4, f: `AND(OR($A7<>"",${descCol}<>""),$${retCol}7="",OR($${stgCol}7="In Progress",$${stgCol}7="With Consultant",$${stgCol}7="Ready to Return"))`, st: STATUS_COLORS.progress },
      { p: 5, f: `AND(OR($A7<>"",${descCol}<>""),$${retCol}7="")`, st: STATUS_COLORS.open },
    ];
    ws.addConditionalFormatting({
      ref: `A7:${lastColLetter}${maxRow}`,
      rules: cfRules.map(rule => ({
        type: "expression",
        priority: rule.p,
        formulae: [rule.f],
        style: {
          fill: { type: "pattern", pattern: "solid", bgColor: { argb: rule.st.hexBg }, fgColor: { argb: rule.st.hexBg } },
          font: { color: { argb: rule.st.hexText } },
        },
      })),
    });
  };

  if (scope === "both" || scope === "submittals") buildSheet("submittals");
  if (scope === "both" || scope === "rfis") buildSheet("rfis");

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const scopeSlug = scope === "both" ? "Submittal_and_RFI_Log" : (scope === "submittals" ? "Submittal_Log" : "RFI_Log");
  const outName = `${slugify(projName)}_${scopeSlug}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.href = url;
  a.download = outName;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported Excel workbook: ${outName}`);
}
