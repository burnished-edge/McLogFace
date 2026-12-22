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

## Key Features (`v3.1.0`)

- **Strong Visual Hierarchy & Granular 20-Color Customizer:**
  - Bold title header banner, high-contrast canvas-to-card separation, prominent Data Card status header bands (or optional Full Card Color tint), and restrained inline remarks notes.
  - **Light & Dark Mode** (defaults to Light, persisted per-user in `localStorage`).
  - **20 Customizable Colors** (Brand & Headers, Surfaces & Text, and all 5 Status Fill/Text pairs) saved in `DO_NOT_DELETE_Log_Data.json` (`project.palette`) with a **Primary Accent → Auto-Generate Complementary Palette** workflow plus per-color picker popouts and `#HEX` inputs.
- **Excel-Style Column Header Checkbox Filters:**
  - Every table column header includes a filter funnel popover with quick sort, value search, `(Select All)`, `(Blanks)`, and per-value counts (accessible from Cards view too via `Filter Columns…`).
- **Excel-Style Bulk Selection & Bulk Editing:**
  - Select multiple cells via **click-and-drag**, **`Shift+Click`** range selection, or **`Ctrl/Cmd+Click`** toggles, or select whole rows via the sticky checkbox gutter.
  - Floating Bulk Edit Bar supports single-column inline updates, **`Ctrl+D` Fill Down**, **`Delete` Clear Cells**, **`Ctrl+C` TSV Copy**, multi-row **Bulk Edit Fields**, and **Bulk Delete** — all with **1-click Undo**.
- **Frictionless Startup & Shared JSON Locking:**
  - Returning users skip the full Connect modal (silent auto-reconnect when permission is granted, or a slim one-click/`Enter` reconnect bar after browser restart).
  - 15s heartbeat / 60s stale timeout, `pagehide`/`beforeunload` best-effort unlock, same-user reclaim with `BroadcastChannel` multi-tab guard, revision conflict guard, and serialized unlock queue.
- **Integrated Data Cards & Smart Folder Link Scanner:**
  - Shared Windows/UNC folder paths (`project.paths`) live in the shared JSON.
  - `Connect Project Root…` searches up to 3 levels deep for `Submittals`/`RFIs` folders (or scans the chosen folder directly for both if flat/combined), alongside separate `Submittals Folder…` and `RFIs Folder…` buttons and automatic + manual `Refresh Links`.
- **Palette-Synced PDF & Excel Exports:**
  - Landscape PDF, offline Print, and styled `.xlsx` exports all dynamically adopt your project's custom colors, title hierarchy, status strip, and active Clean/Classic row shading.

---

## Development

Requires **Node.js 22+** (zero external npm packages).

```bash
npm run build   # Builds dist/Submittal_RFI_Log_Template.html
npm test        # Runs all unit and build-integrity tests
npm run check   # Build + test together
```
