# McLogFace

Standalone, zero-backend **Submittal & RFI Log** web application designed for shared Windows/SMB project folders.

Teammates never touch source files, build tools, or Node.js — the entire app compiles into a **single portable HTML file** that opens directly in Microsoft Edge or Google Chrome via `file://`.

---

## Deploying to a Project Server (SMB / Windows)

Copy **only one file** into your project folder on the shared server:

```text
\\Server\Projects\<ProjectFolder>\04_Logs\
├── Submittal_RFI_Log_Template.html   <-- copy from dist/
└── DO_NOT_DELETE_Log_Data.json       <-- created automatically on first run
```

To upgrade an existing project to a newer version, overwrite `Submittal_RFI_Log_Template.html` in place — all project data, shared folder paths, and custom color palettes remain intact in `DO_NOT_DELETE_Log_Data.json`.

---

## Key Features (`v4.0.0`)

- **Universal Multi-Platform PDF Import & Interactive Review Modal:**
  - Built-in parser profiles for **Auto-Detect**, **Procore**, **Autodesk Build / ACC**, **Newforma**, and **Generic Transmittals** (including named-month dates like `May 17, 2026`).
  - Optional side-by-side **Review & Field Mapping Modal** displays extracted fields alongside raw Page 1/2 PDF text, with per-project **Custom Regex Overrides** saved in `DO_NOT_DELETE_Log_Data.json`.
- **Excel-Speed Table UX, Quick Dates & Column Customization:**
  - Press **`t`** in any date cell for today's date (or type **`+14`** / **`-2`** for relative offsets), and navigate vertically across rows with **`Enter` / `Shift+Enter` / `ArrowUp` / `ArrowDown`**.
  - Drag column header edges to resize widths (double-click to reset) and toggle column visibility via the **`Columns`** popover (saved per-device in `localStorage`).
  - Excel-style column header checkbox filters plus **click-and-drag / `Shift+Click` / `Ctrl+Click`** bulk cell selection (`Ctrl+D` Fill Down, `Delete` Clear, `Ctrl+C` TSV Copy, Bulk Edit Fields, Bulk Delete — all with 1-click Undo).
- **Submittal Revision Chains & 1-Click Resubmit Workflow:**
  - Click **Resubmit** on any Submittal (Table or Cards) to auto-increment `Rev` (`000` → `001`), update the submittal number, stamp today's received date, and close the superseded revision (with 1-click Undo).
  - Multi-revision submittals display a clickable **`N revs`** chain badge in Cards View and revision chain tooltips in Table View.
- **Meeting-Ready Data Cards with Inline Quick Controls & Smart Folder Scanner:**
  - Edit **Work Stage**, **Ball in Court**, **Returned to CM**, **Disposition**, and **Remarks** directly on Data Cards without opening a modal.
  - Shared Windows/UNC folder paths (`project.paths`) live in the shared JSON with 3-level deep `Connect Project Root…` auto-discovery and automatic + manual `Refresh Links`.
- **Saved Status Filters, Granular 20-Color Customizer & Shared JSON Locking:**
  - Positive multi-select status toggles + 1-click **`Open Only`** preset persist across sessions in `localStorage`.
  - Bold overdue rows, subtly halftoned completed items, custom inline SVG favicon, Light/Dark header toggle, top-anchored Settings modal, and 20 customizable project colors mirrored in **Landscape PDF** and **Excel (`.xlsx`)** exports.
  - Frictionless returning-user reconnect + 15s heartbeat / 60s stale timeout / `BroadcastChannel` multi-tab guard / revision conflict detection.

---

## Development

Requires **Node.js 22+** (zero external npm packages).

```bash
npm run build   # Builds dist/Submittal_RFI_Log_Template.html
npm test        # Runs all unit and build-integrity tests
npm run check   # Build + test together
```
