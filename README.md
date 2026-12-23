# McLogFace

Standalone, zero-backend **Submittal & RFI Log** web application designed for shared Windows/SMB project folders.

> **Try the Live Demo:** [https://burnished-edge.github.io/McLogFace/](https://burnished-edge.github.io/McLogFace/) *(interactive sample project — visit [Releases](https://github.com/burnished-edge/McLogFace/releases/latest) to download the standalone HTML template for your own projects)*

Teammates never touch source files, build tools, or Node.js — the entire app compiles into a **single portable HTML file** that opens directly in Microsoft Edge or Google Chrome via `file://`.

> **User Documentation:** Read the illustrated [**McLogFace User Guide**](docs/USER_GUIDE.md) *(includes Construction Administration primer, setup, all PDF drag-and-drop outcomes, and troubleshooting)* or copy the printable [**`McLogFace_User_Guide.pdf`**](dist/McLogFace_User_Guide.pdf) straight onto your project server beside the app.

---

## Deploying to a Project Server (SMB / Windows)

Copy **two files** from `dist/` into your project folder on the shared server so both the app and the printable user guide are immediately visible to teammates:

```text
\\Server\Projects\<ProjectFolder>\04_Logs\
├── Submittal_RFI_Log_Template.html   <-- copy from dist/
├── McLogFace_User_Guide.pdf          <-- copy from dist/ (printable team guide)
└── DO_NOT_DELETE_Log_Data.json       <-- created automatically on first run
```

To upgrade an existing project to a newer version, overwrite `Submittal_RFI_Log_Template.html` in place — all project data, shared folder paths, and custom color palettes remain intact in `DO_NOT_DELETE_Log_Data.json`.

---

## Key Features (`v4.1.5`)

- **Per-Project HTML Launcher & Zero-Navigation First Connect:**
  - Automatically derives the sibling database filepath when opened via `file://` (or reads editable `<meta name="mclogface:...">` tags at the top of the HTML) — clicking **Open Existing Shared Database** copies the full path automatically (`Ctrl+V` → `Enter`), or teammates can **drag & drop `DO_NOT_DELETE_Log_Data.json`** straight onto the Connect popup.
  - Export a pre-configured, locked HTML file per project via **Settings → User & File → Save Configured Project HTML…** (embeds project name, filepath, hides *Create New Blank Database*, and warns if a mismatched database is selected).
- **CSV & Excel Paste Onboarding (`Import CSV / Excel`):**
  - Paste rows directly from Excel, Procore, or Google Sheets (or upload a `.csv`/`.tsv` file), review auto-mapped columns, skip duplicate IDs automatically, and import into Submittals or RFIs with 1-click Undo.
- **Turnaround & Bottleneck Metrics (`Metrics`):**
  - View **Avg Total Turnaround**, **Avg Consultant Review**, **On-Time Return Rate %**, and **Open / Overdue** breakdowns by **Ball in Court** and **Discipline** — click any bar to immediately filter the log to that bottleneck.
- **Global 25-Step Undo / Redo & Customizable Project Dropdown Lists:**
  - Toolbar **Undo / Redo** buttons plus `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) cover cell edits, bulk edits, Fill Down, row add/delete/duplicate/resubmit, card quick edits, PDF imports, and CSV imports.
  - Customize **Disciplines**, **Work Stages**, **Ball in Court**, and **Dispositions** per project under **Settings → Dropdown Lists** (saved in shared JSON and enforced in Excel validations).
- **Universal Multi-Platform PDF Import & Interactive Review Modal:**
  - Built-in parser profiles for **Auto-Detect**, **Procore**, **Autodesk Build / ACC**, **Newforma**, and **Generic Transmittals** (including named-month dates like `May 17, 2026`).
  - Optional side-by-side **Review & Field Mapping Modal** displays extracted fields alongside raw Page 1/2 PDF text, with per-project **Custom Regex Overrides** saved in `DO_NOT_DELETE_Log_Data.json`.
- **Excel-Speed Table UX, Quick Dates, Column Customization & Visible-Column Exports:**
  - Press **`t`** in any date cell for today's date (or type **`+14`** / **`-2`** for relative offsets), and navigate vertically across rows with **`Enter` / `Shift+Enter` / `ArrowUp` / `ArrowDown`**.
  - Drag column header edges to resize widths (double-click to reset), toggle column visibility via **`Columns`** (including **Auto-Fit** and flexible **Remarks**), and choose **"Use currently visible columns only"** in **Landscape PDF**, **Excel (`.xlsx`)**, and **Offline Print** exports.
  - Excel-style column header checkbox filters plus **click-and-drag / `Shift+Click` / `Ctrl+Click`** bulk cell selection (`Ctrl+D` Fill Down, `Delete` Clear, `Ctrl+C` TSV Copy, Bulk Edit Fields, Bulk Delete).
- **Submittal Revision Chains & 1-Click Resubmit Workflow:**
  - Click **Resubmit** on any Submittal (Table or Cards) to auto-increment `Rev` (`000` → `001`), update the submittal number, stamp today's received date, and close the superseded revision.
  - Multi-revision submittals display a clickable **`N revs`** chain badge in Cards View and revision chain tooltips in Table View.
- **Meeting-Ready Data Cards, Granular 20-Color Customizer, Offline Readiness & Shared JSON Locking:**
  - Edit **Work Stage**, **Ball in Court**, **Returned to CM**, **Disposition**, and **Remarks** directly on Data Cards; shared Windows/UNC folder paths (`project.paths`) with 3-level deep `Connect Project Root…` auto-discovery.
  - Positive multi-select status toggles + **`Open Only`** preset persist in `localStorage`; bold overdue rows, subtly halftoned completed items, `8px` Clean View left status accent bands, custom inline SVG favicon, Light/Dark header toggle, and 20 customizable project colors.
  - Live library readiness readout in **Settings → Backups & Offline** plus `npm run build:offline` for fully air-gapped networks.
  - Frictionless returning-user reconnect + 15s heartbeat / 60s stale timeout / `BroadcastChannel` multi-tab guard / revision conflict detection.

---

## Development

Requires **Node.js 22+** (zero external npm packages).

```bash
npm run build         # Builds dist/Submittal_RFI_Log_Template.html (standalone template)
npm run build:demo    # Builds repo-root index.html linked to demo-data.json (GitHub Pages demo)
npm run build:offline # Bundles PDF.js, jsPDF & ExcelJS locally into dist/Submittal_RFI_Log_Template_Offline.html
npm run build:docs    # Exports docs/USER_GUIDE.md + SVG UI diagrams to dist/McLogFace_User_Guide.pdf
npm test              # Runs all unit and build-integrity tests
npm run check         # Build + test together
```
