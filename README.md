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

To upgrade an existing project to a newer version, overwrite `Submittal_RFI_Log_Template.html` in place — all project data, shared folder paths, and color scheme settings remain intact in `DO_NOT_DELETE_Log_Data.json`. The active version is displayed in the bottom-right footer.

---

## Key Features (`v3.0.0`)

- **Frictionless Startup & Shared JSON Locking:**
  - Returning users with saved initials and a remembered shared JSON file **never see the full startup Connect modal**: if browser write permission is active it auto-reconnects silently; after a full browser restart a slim one-click (or `Enter`) reconnect bar appears at the top.
  - Best-effort lock auto-release on close (`pagehide` / `beforeunload`), edit flush on tab hide, **15s heartbeat / 60s stale timeout**, same-user reclaim with a `BroadcastChannel` multi-tab guard, revision conflict protection, and a serialized unlock queue.
- **Architectural Spec Sheet UI & Unified Settings Panel:**
  - **Light & Dark Mode** (defaults to Light, persisted per-user in `localStorage`).
  - **5 Project Color Schemes** (`Studio Graphite`, `Architectural Steel`, `Studio Terracotta`, `Sage & Pine`, `Drafting Indigo`) stored inside `DO_NOT_DELETE_Log_Data.json` (`project.colorScheme`) so every project has a distinct visual identity shared across teammates.
  - Slim clickable status filter strip, decluttered topbar, sticky table headers **and** sticky first ID column, quiet resting table cells, Comfortable/Compact density, Clean/Classic row shading toggle, guided hover tooltips (`[data-tooltip]`), and an **Overall Settings** modal (`Appearance`, `User & File`, `Folder Links`, `Backups`).
- **Integrated Data Cards View & Live Folder Link Scanner:**
  - Switch between `Table` and `Cards` views on the same live shared JSON.
  - **Shared Windows/UNC Folder Paths** (`project.paths.submittalsRoot` and `project.paths.rfisRoot`) live inside `DO_NOT_DELETE_Log_Data.json` so links stay consistent for all users.
  - **Automatic + Manual `Refresh Links`:** Connect either a single project root folder (auto-detecting Submittals/RFIs subfolders) or separate Submittals and RFIs folders via the File System Access API to recursively match files and workflow stages into `row.files`.
- **Zero-Chrome PDF Cover-Page Importer:** Drag and drop PDFs anywhere onto the window (a clean drop overlay appears only while dragging) or use the compact `Import PDF` button with duplicate resolution and raw text inspector.
- **Landscape PDF & Styled Excel Export:** Exports 8.5"×11" landscape PDFs (with offline print fallback) and `.xlsx` workbooks with dynamic row ranges, live KPI formulas, dropdown validations, and 5-tier conditional formatting.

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
