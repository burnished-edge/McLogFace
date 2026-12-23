import { SUBMITTAL_COLUMNS, RFI_COLUMNS, DEFAULT_PROJECT_LISTS, slugify } from "../core/config.js";
import { parseUtcDate, computeDaysLeft, computeKpis, isDatePlaceholder } from "../core/date-status.js";
import { resolvePaletteForTheme, hexToArgb } from "../core/palette.js";

// =======================================================================
// 8. Styled Excel Export (.xlsx via ExcelJS — Custom Palette, Lists & Visible Cols)
// =======================================================================
const XLSX_COL_WIDTHS = {
  submittalNo: 18, rfiNo: 12, specSection: 13, rev: 7,
  description: 38, subject: 44, discipline: 10, workStage: 16,
  ballInCourt: 15, receivedFromCm: 13, dueDate: 13, daysLeft: 12,
  fwdConsultant: 13, recdConsultant: 13, returnedToCm: 13,
  disposition: 22, remarks: 48,
};

function colIndexToLetter(idx) {
  let n = idx;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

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

export async function exportExcelWorkbook({ data, userName, scope, rowScope, getExportRows, getExportColumns, showToast }) {
  if (!window.ExcelJS) {
    showToast("Excel export library could not load (check internet access or build offline bundle).");
    return;
  }

  const pal = resolvePaletteForTheme(data.project.palette, "light");
  const lists = (data.project && data.project.lists) || DEFAULT_PROJECT_LISTS;
  const wb = new window.ExcelJS.Workbook();
  wb.creator = userName || "Submittal & RFI Log";
  wb.created = new Date();
  const projName = (data.project.name || "PROJECT").trim();
  const projNum = (data.project.number || "").trim();
  const thinBorder = { style: "thin", color: { argb: hexToArgb(pal.borderColor) } };
  const cellBorder = { top: thinBorder, left: thinBorder, bottom: thinBorder, right: thinBorder };

  const buildSheet = tab => {
    const isSub = tab === "submittals";
    const rows = getExportRows(tab, rowScope);
    const cols = typeof getExportColumns === "function"
      ? getExportColumns(tab)
      : (isSub ? SUBMITTAL_COLUMNS : RFI_COLUMNS);
    const maxRow = Math.max(200, 6 + rows.length + 100);
    const kpis = computeKpis(rows);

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

    const colLetterByKey = {};
    cols.forEach((c, i) => {
      const idx = i + 1;
      colLetterByKey[c.key] = colIndexToLetter(idx);
      ws.getColumn(idx).width = XLSX_COL_WIDTHS[c.key] || 16;
    });

    const totalCols = Math.max(cols.length, 6);
    const lastColLetter = colIndexToLetter(totalCols);

    // Row 1: Title Banner
    ws.mergeCells(`A1:${lastColLetter}1`);
    const r1 = ws.getCell("A1");
    r1.value = `${projName.toUpperCase()}${projNum ? ` (Proj. No. ${projNum})` : ""} — ${isSub ? "PROJECT SUBMITTAL LOG" : "PROJECT RFI LOG"}`;
    r1.font = { name: "Calibri", size: 15, bold: true, color: { argb: hexToArgb(pal.headerText) } };
    r1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: hexToArgb(pal.headerBg) } };
    r1.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 32;

    // Row 2: Priority Note
    ws.mergeCells(`A2:${lastColLetter}2`);
    const r2 = ws.getCell("A2");
    r2.value = "Auto Color Priority:  Complete (Returned Date)  >  Overdue (Past Due)  >  Due Soon (≤ 3 Days)  >  In Progress (Work Stage)  >  Open";
    r2.font = { name: "Calibri", size: 9.5, italic: true, color: { argb: hexToArgb(pal.textMuted) } };
    r2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F4F8" } };
    r2.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(2).height = 20;

    // Rows 3–4: KPI Summary Cards (live formulas when required columns exist, static fallback otherwise)
    const idCol = "A";
    const descCol = colLetterByKey[isSub ? "description" : "subject"];
    const retCol = colLetterByKey.returnedToCm;
    const dueCol = colLetterByKey.dueDate;
    const stgCol = colLetterByKey.workStage;
    const hasFormulaCols = Boolean(retCol && dueCol && stgCol);
    const rowNonEmptyExpr = descCol
      ? `((${idCol}7:${idCol}${maxRow}<>"")+(${descCol}7:${descCol}${maxRow}<>"")>0)`
      : `(${idCol}7:${idCol}${maxRow}<>"")`;

    const kpiSpan = totalCols >= 12 ? 2 : 1;
    const kpiDefs = [
      { lbl: "TOTAL ITEMS",          v: hasFormulaCols ? { formula: `SUMPRODUCT(${rowNonEmptyExpr}*1)` } : kpis.total, bg: hexToArgb(pal.tableHeaderBg), fg: hexToArgb(pal.tableHeaderText), vbg: "FFF1F4F8", vfg: hexToArgb(pal.textPrimary) },
      { lbl: "COMPLETE (Returned)",  v: hasFormulaCols ? { formula: `COUNTA(${retCol}7:${retCol}${maxRow})` } : kpis.complete, bg: hexToArgb(pal.statusCompleteBg), fg: hexToArgb(pal.statusCompleteInk), vbg: hexToArgb(pal.statusCompleteBg), vfg: hexToArgb(pal.statusCompleteInk) },
      { lbl: "OVERDUE (Past Due)",   v: hasFormulaCols ? { formula: `COUNTIFS(${retCol}7:${retCol}${maxRow},"",${dueCol}7:${dueCol}${maxRow},">"&0,${dueCol}7:${dueCol}${maxRow},"<"&TODAY())` } : kpis.overdue, bg: hexToArgb(pal.statusOverdueBg), fg: hexToArgb(pal.statusOverdueInk), vbg: hexToArgb(pal.statusOverdueBg), vfg: hexToArgb(pal.statusOverdueInk) },
      { lbl: "DUE SOON (≤ 3 Days)",  v: hasFormulaCols ? { formula: `COUNTIFS(${retCol}7:${retCol}${maxRow},"",${dueCol}7:${dueCol}${maxRow},">="&TODAY(),${dueCol}7:${dueCol}${maxRow},"<="&TODAY()+3)` } : kpis.soon, bg: hexToArgb(pal.statusSoonBg), fg: hexToArgb(pal.statusSoonInk), vbg: hexToArgb(pal.statusSoonBg), vfg: hexToArgb(pal.statusSoonInk) },
      { lbl: "IN PROGRESS (Active)", v: hasFormulaCols ? { formula: `SUMPRODUCT((${rowNonEmptyExpr}*(${retCol}7:${retCol}${maxRow}="")*((${stgCol}7:${stgCol}${maxRow}="In Progress")+(${stgCol}7:${stgCol}${maxRow}="With Consultant")+(${stgCol}7:${stgCol}${maxRow}="Ready to Return")>0)*((${dueCol}7:${dueCol}${maxRow}="")+(${dueCol}7:${dueCol}${maxRow}>TODAY()+3)>0)))` } : kpis.progress, bg: hexToArgb(pal.statusProgressBg), fg: hexToArgb(pal.statusProgressInk), vbg: hexToArgb(pal.statusProgressBg), vfg: hexToArgb(pal.statusProgressInk) },
      { lbl: "OPEN (Not Started)",   v: hasFormulaCols ? { formula: `MAX(0,${colIndexToLetter(1)}4-${colIndexToLetter(1 + kpiSpan)}4-${colIndexToLetter(1 + kpiSpan * 2)}4-${colIndexToLetter(1 + kpiSpan * 3)}4-${colIndexToLetter(1 + kpiSpan * 4)}4)` } : kpis.open, bg: hexToArgb(pal.statusOpenBg), fg: hexToArgb(pal.statusOpenInk), vbg: hexToArgb(pal.statusOpenBg), vfg: hexToArgb(pal.statusOpenInk) },
    ];
    ws.getRow(3).height = 18;
    ws.getRow(4).height = 26;
    ws.getRow(5).height = 8;

    kpiDefs.forEach((k, i) => {
      const startIdx = 1 + i * kpiSpan;
      const endIdx = startIdx + kpiSpan - 1;
      const c1 = colIndexToLetter(startIdx);
      const c2 = colIndexToLetter(endIdx);
      if (kpiSpan > 1) {
        ws.mergeCells(`${c1}3:${c2}3`);
        ws.mergeCells(`${c1}4:${c2}4`);
      }
      const cLbl = ws.getCell(`${c1}3`);
      cLbl.value = k.lbl;
      cLbl.font = { name: "Calibri", size: 9, bold: true, color: { argb: k.fg } };
      cLbl.fill = { type: "pattern", pattern: "solid", fgColor: { argb: k.bg } };
      cLbl.alignment = { vertical: "middle", horizontal: "center" };
      cLbl.border = cellBorder;

      const cVal = ws.getCell(`${c1}4`);
      cVal.value = k.v;
      cVal.font = { name: "Calibri", size: 14, bold: true, color: { argb: k.vfg } };
      cVal.fill = { type: "pattern", pattern: "solid", fgColor: { argb: k.vbg } };
      cVal.alignment = { vertical: "middle", horizontal: "center" };
      cVal.border = cellBorder;
    });

    // Row 6: Table Headers
    const hdrRow = ws.getRow(6);
    hdrRow.height = 30;
    cols.forEach((c, idx) => {
      const cell = hdrRow.getCell(idx + 1);
      cell.value = c.label;
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: hexToArgb(pal.tableHeaderText) } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: hexToArgb(pal.tableHeaderBg) } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = cellBorder;
    });

    const dateVal = s => {
      if (isDatePlaceholder(s)) return null;
      const d = parseUtcDate(s);
      return d ? d : (s || null);
    };

    const textKeys = new Set(["submittalNo", "rfiNo", "specSection", "rev"]);
    const leftKeys = new Set(["description", "subject", "remarks"]);

    rows.forEach((r, idx) => {
      const rowNum = 7 + idx;
      const wsRow = ws.getRow(rowNum);
      const wrapChecks = [];

      cols.forEach((col, cIdx) => {
        const colIdx = cIdx + 1;
        const cell = wsRow.getCell(colIdx);

        if (col.type === "computed") {
          if (dueCol && retCol) {
            cell.value = { formula: `IF(OR(${retCol}${rowNum}<>"",NOT(ISNUMBER(${dueCol}${rowNum}))),"",${dueCol}${rowNum}-TODAY())` };
          } else {
            const d = computeDaysLeft(r);
            cell.value = d === null ? null : d;
          }
          cell.numFmt = '0" d";-0" d";"Due Today";""';
        } else if (col.type === "date") {
          cell.value = dateVal(r[col.key]);
          cell.numFmt = "mm/dd/yyyy";
        } else {
          cell.value = r[col.key] || null;
          if (textKeys.has(col.key)) cell.numFmt = "@";
        }

        const isLeft = leftKeys.has(col.key);
        cell.font = { name: "Calibri", size: 10, bold: col.type === "computed" };
        cell.alignment = {
          vertical: "middle",
          horizontal: isLeft ? "left" : "center",
          wrapText: isLeft,
        };
        cell.border = cellBorder;
        if (isLeft && r[col.key]) {
          wrapChecks.push([r[col.key], XLSX_COL_WIDTHS[col.key] || 36]);
        }
      });

      wsRow.height = estimateRowHeight(wrapChecks);
    });

    ws.autoFilter = `A6:${colIndexToLetter(cols.length)}${Math.max(7, 6 + rows.length)}`;

    // Dynamic Data Validations matching custom project lists
    const addListVal = (colLetter, items) => {
      if (!colLetter || !Array.isArray(items) || !items.length) return;
      const joined = items.filter(Boolean).join(",");
      if (!joined || joined.length > 240) return; // Excel inline list limit is 255 chars
      const listFormula = `"${joined}"`;
      for (let r = 7; r <= maxRow; r++) {
        ws.getCell(`${colLetter}${r}`).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [listFormula],
        };
      }
    };
    addListVal(colLetterByKey.discipline, lists.disciplines);
    addListVal(colLetterByKey.workStage, lists.workStages);
    addListVal(colLetterByKey.ballInCourt, lists.ballInCourt);
    if (isSub) addListVal(colLetterByKey.disposition, lists.dispositions);

    // Dynamic Conditional Formatting (only when status-driving columns are exported)
    if (hasFormulaCols) {
      const nonEmptyRow = descCol ? `OR($A7<>"",$${descCol}7<>"")` : `$A7<>""`;
      const cfRules = [
        { p: 1, f: `AND(${nonEmptyRow},$${retCol}7<>"")`, bg: hexToArgb(pal.statusCompleteBg), fg: hexToArgb(pal.statusCompleteInk) },
        { p: 2, f: `AND(${nonEmptyRow},$${retCol}7="",ISNUMBER($${dueCol}7),TODAY()>$${dueCol}7)`, bg: hexToArgb(pal.statusOverdueBg), fg: hexToArgb(pal.statusOverdueInk) },
        { p: 3, f: `AND(${nonEmptyRow},$${retCol}7="",ISNUMBER($${dueCol}7),($${dueCol}7-TODAY())<=3)`, bg: hexToArgb(pal.statusSoonBg), fg: hexToArgb(pal.statusSoonInk) },
        { p: 4, f: `AND(${nonEmptyRow},$${retCol}7="",OR($${stgCol}7="In Progress",$${stgCol}7="With Consultant",$${stgCol}7="Ready to Return"))`, bg: hexToArgb(pal.statusProgressBg), fg: hexToArgb(pal.statusProgressInk) },
        { p: 5, f: `AND(${nonEmptyRow},$${retCol}7="")`, bg: hexToArgb(pal.statusOpenBg), fg: hexToArgb(pal.statusOpenInk) },
      ];
      ws.addConditionalFormatting({
        ref: `A7:${colIndexToLetter(cols.length)}${maxRow}`,
        rules: cfRules.map(rule => ({
          type: "expression",
          priority: rule.p,
          formulae: [rule.f],
          style: {
            fill: { type: "pattern", pattern: "solid", bgColor: { argb: rule.bg }, fgColor: { argb: rule.bg } },
            font: { color: { argb: rule.fg } },
          },
        })),
      });
    }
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
