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

## Key Features (`v3.3.0`)

- **Refined Visual Hierarchy, Typography & Granular 20-Color Customizer:**
  - Clean Helvetica/Arial typography, custom inline SVG favicon, bold title header banner with labeled `Proj. No.` field, upper-right Light/Dark toggle right next to `+ Add`, and top-anchored Settings modal that never jumps when switching tabs.
  - **20 Customizable Colors** (Brand & Headers, Surfaces & Text, and all 5 Status Fill/Text pairs) saved in `DO_NOT_DELETE_Log_Data.json` (`project.palette`) with a **Primary Accent → Auto-Generate Complementary Palette** workflow plus per-color picker popouts and `#HEX` inputs.
- **Halftoned Closed Items, Bold Overdue Rows & Positive Multi-Select Status Toggles:**
  - Overdue rows render bold in Table View while completed (closed) items are subtly halftoned and desaturated (snapping to full clarity on hover/focus). In Full Card Color mode, all card text matches the corresponding status ink color.
  - Quiet `--` date cells expand to `MM/DD/YYYY` only while focused; `13px` Days Left pills match adjacent cells.
  - Status toggles (`All`, `Overdue`, `Due Soon`, `In Progress`, `Open`, `Complete`) act as both the live legend and positive multi-select filter controls.
- **Excel-Style Column Header Checkbox Filters & Bulk Editing:**
  - Every table column header includes a filter funnel popover with quick sort, value search, `(Select All)`, `(Blanks)`, and per-value counts (accessible from Cards view too via `Filter Columns…`).
  - Select multiple cells via **click-and-drag**, **`Shift+Click`** range selection, or **`Ctrl/Cmd+Click`** toggles, or select whole rows via the sticky checkbox gutter. Floating Bulk Edit Bar supports inline single-column edits, **`Ctrl+D` Fill Down**, **`Delete` Clear Cells**, **`Ctrl+C` TSV Copy**, multi-row **Bulk Edit Fields**, and **Bulk Delete** — all with **1-click Undo**.
- **Integrated Data Cards with Inline Editable Remarks & Smart Folder Scanner:**
  - Edit item **Remarks** directly inside any Data Card without opening a modal.
  - Shared Windows/UNC folder paths (`project.paths`) live in the shared JSON. `Connect Project Root…` searches up to 3 levels deep for `Submittals`/`RFIs` folders (or scans the chosen folder directly for both if flat/combined), alongside separate folder pickers and automatic + manual `Refresh Links`.
- **Frictionless Startup & Shared JSON Locking:**
  - Returning users skip the full Connect modal (silent auto-reconnect when permission is granted, or a slim one-click/`Enter` reconnect bar after browser restart).
  - 15s heartbeat / 60s stale timeout, `pagehide`/`beforeunload` best-effort unlock, same-user reclaim with `BroadcastChannel` multi-tab guard, revision conflict guard, and serialized unlock queue.
- **Palette-Synced PDF & Excel Exports:**
  - Landscape PDF, offline Print, and styled `.xlsx` exports dynamically adopt your project's custom colors, title hierarchy, status strip borders, muted closed items, and active Clean/Classic row shading.

---

## Development

Requires **Node.js 22+** (zero external npm packages).

```bash
npm run build   # Builds dist/Submittal_RFI_Log_Template.html
npm test        # Runs all unit and build-integrity tests
npm run check   # Build + test together
```
