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

To upgrade an existing project to a newer version, overwrite `Submittal_RFI_Log_Template.html` in place — all project data remains untouched in `DO_NOT_DELETE_Log_Data.json`. The active version is displayed in the bottom-right footer of the sheet.

---

## Key Features

- **Shared JSON Concurrency Locking:** First user holds the edit lock; teammates open in live-polling Read-Only mode. Includes:
  - Best-effort lock auto-release on tab close (`pagehide` / `beforeunload`) and edit flush on tab hide (`visibilitychange`).
  - **15-second heartbeat** and **60-second stale-lock timeout** so ungraceful closes clear quickly.
  - Automatic same-user lock reclaim with a `BroadcastChannel` guard preventing duplicate tabs from silently stealing each other's lock.
  - Revision-based conflict detection preventing silent overwrites after a lock takeover and release.
  - Serialized unlock queue so heartbeats cannot race with `Release Lock`.
- **Persistent User Identity:** Name/initials are stored in both IndexedDB (`SubmittalRfiLogHandles_v1`, global key) and `localStorage` so users aren't repeatedly prompted on startup, with a clickable `User: <Name> · Switch` badge in the top bar.
- **High-Contrast, Readable UI:** WCAG-friendly `#0F172A` / `#334155` / `#475569` ink palette, larger typography (`14px` base / `13.5px` table cells), sticky table headers, in-place inline edits that preserve `Tab` navigation, and a **Clean View / Classic Colors** row toggle.
- **Integrated Data Cards View (`Table / Cards` Switcher):** Switch between spreadsheet table and card views on the same live shared JSON, with status badges, metadata grids, alert remarks, collapsible linked-file subfolders, configurable Windows/UNC/relative folder link presets, `Copy Path` buttons, and a Quick-Edit modal.
- **PDF Cover-Page Importer:** Drag and drop submittal or RFI PDFs to parse fields locally in the browser with duplicate resolution and a raw text inspector drawer. (Flags missing return dates cleanly in Remarks instead of filling invalid dates.)
- **Landscape PDF & Styled Excel Export:** Exports 8.5"×11" landscape PDFs (with offline print fallback) and `.xlsx` workbooks with dynamic row ranges, live KPI formulas, dropdown validations, and 5-tier conditional formatting.
- **Automatic Backups:** Optional timestamped JSON snapshots saved to a user-selected backup folder.

---

## Development

Requires **Node.js 22+** (zero external npm packages).

```bash
# Build single-file dist/Submittal_RFI_Log_Template.html
npm run build

# Run automated unit & build-integrity tests
npm test

# Build and test together
npm run check
```

### Repository Structure

```text
McLogFace/
├── src/
│   ├── styles/
│   │   ├── tokens.css        # High-contrast WCAG palette & design tokens
│   │   └── layout.css        # Layout, sticky table, modals, print styles
│   ├── core/
│   │   ├── config.js         # Constants, columns, lock timings, helpers
│   │   ├── date-status.js    # Strict date validation, 5-tier status & KPIs
│   │   ├── schema.js         # Shared JSON normalization
│   │   ├── lock-logic.js     # Pure lock expiration, reclaim & conflict rules
│   │   └── storage.js        # IndexedDB + localStorage dual persistence
│   ├── parsers/
│   │   └── pdf-parser.js     # Generic cover-page PDF parser
│   ├── exports/
│   │   ├── pdf-export.js     # Landscape jsPDF + offline print export
│   │   └── excel-export.js   # ExcelJS export with dynamic row ceiling
│   ├── template.html         # Single-file HTML shell
│   └── app.js                # State, locking, rendering & event wiring
├── scripts/
│   └── build.mjs             # Zero-dependency single-file bundler & validator
├── tests/                    # Native Node unit & build integrity tests
└── dist/
    └── Submittal_RFI_Log_Template.html   # Ready-to-deploy standalone artifact
```
