# McLogFace User Guide (`v4.1.6`)

**Standalone Submittal & RFI Log for Construction Administration Teams**

McLogFace is a zero-install, browser-based Submittal and RFI tracking log built for shared Windows/SMB project folders. There is no cloud account, no server software to maintain, and no spreadsheet corruption — your entire team opens a single HTML file in Microsoft Edge or Google Chrome, and all updates save directly into one shared project database file with built-in multi-user edit locking.

> **Interactive Sandbox:** Want to explore safely before touching a live project? Try the live demo at [https://burnished-edge.github.io/McLogFace/](https://burnished-edge.github.io/McLogFace/) — all edits stay local to your browser tab.

---

## Table of Contents

1. [New to Construction Administration? Start Here](#1-new-to-construction-administration-start-here)
2. [Setup & Installation on a Project Server](#2-setup--installation-on-a-project-server)
3. [Workspace Tour & Status Color System](#3-workspace-tour--status-color-system)
4. [Connecting, Multi-User Locking & Saving Safely](#4-connecting-multi-user-locking--saving-safely)
5. [Importing PDFs by Drag & Drop (All Outcomes)](#5-importing-pdfs-by-drag--drop-all-outcomes)
6. [Importing an Existing Excel / CSV Log](#6-importing-an-existing-excel--csv-log)
7. [Daily Editing in Table View (Excel-Speed Tips)](#7-daily-editing-in-table-view-excel-speed-tips)
8. [Submittal Revision Chains & 1-Click Resubmit](#8-submittal-revision-chains--1-click-resubmit)
9. [Meeting-Ready Data Cards & Live Project Folder Links](#9-meeting-ready-data-cards--live-project-folder-links)
10. [Turnaround Metrics & Exporting Reports (PDF / Excel)](#10-turnaround-metrics--exporting-reports-pdf--excel)
11. [Settings, Custom Lists, Branding & Automatic Backups](#11-settings-custom-lists-branding--automatic-backups)
12. [Troubleshooting & Frequently Asked Questions](#12-troubleshooting--frequently-asked-questions)
13. [Quick-Reference Keyboard & Date Shortcuts](#13-quick-reference-keyboard--date-shortcuts)

---

## 1. New to Construction Administration? Start Here

If this is your first project handling **Construction Administration (CA)**, here is what the two tabs in McLogFace track and why every date matters.

### Submittals vs. RFIs

| Log Tab | What It Is | Why We Track It | Typical Lifecycle |
| :--- | :--- | :--- | :--- |
| **Submittals** | Product data sheets, shop drawings, samples, and calculations submitted by the General Contractor (GC) or Construction Manager (CM) *before* buying or installing materials. | Confirms proposed materials match the drawings and specifications. Late reviews delay fabrication and site delivery. | Received from CM → Forwarded to Consultant (if MEP/Struct/etc.) → Consultant Returns Markup → Architect Stamps **Disposition** → Returned to CM → *(If Revise & Resubmit, creates Rev `001`)*. |
| **RFIs** *(Requests for Information)* | Formal written questions from the contractor asking for clarification on drawings, specifications, or unforeseen field conditions. | Unanswered RFIs can stall field crews or trigger cost/schedule claims. | Received from CM → Forwarded to Consultant (if needed) → Architect Drafts Response → Returned to CM → Marked **Closed**. |

### Plain-English Guide to Log Columns

* **`Submittal #` / `RFI #`** — The unique tracking identifier (for example, `237313-001-000` using CSI spec section + item number + revision, or `RFI 014`).
* **`Spec Section`** *(Submittals)* — The 6-digit CSI MasterFormat specification section (e.g., `09 51 00` for Acoustical Ceilings, `23 73 13` for Air Handling Units).
* **`Rev`** *(Submittals)* — Revision number. Initial submissions are typically `000` (or `0`). Each resubmission increments (`001`, `002`, etc.).
* **`Disc.` (Discipline)** — Which engineering or design trade owns the technical review:
  * `ARCH` Architectural · `STRUCT` Structural · `MEP` Mechanical / Electrical / Plumbing · `LTG` Lighting · `CIV` Civil · `LAND` Landscape · `FA` Fire Alarm · `FP` Fire Protection / Sprinklers · `OTHER` Specialty *(customizable per project in Settings)*.
* **`Work Stage`** — Internal review progress: `Not Started`, `In Progress`, `Ready to Return`, or `On Hold`.
* **`Ball in Court`** — Who currently holds the action item (`Architect`, `Consultant`, `CM`, `Owner`, or `Closed`).
* **`Rec'd from CM`** — Date the design team received the package from the Construction Manager / General Contractor.
* **`Due Date`** — Contractual deadline to return the reviewed submittal or RFI response.
* **`Days Left`** — Calculated automatically from `Due Date` minus today (clears automatically once `Returned to CM` is filled in). Negative numbers (e.g., `-4 d`) mean the item is overdue.
* **`Fwd to Consultant` / `Rec'd Consultant`** — Tracks when an item was sent out to a sub-consultant (e.g., Structural or MEP) and when they sent comments back. Used by **Metrics** to calculate average consultant turnaround.
* **`Returned to CM`** — Date the finalized review or response was officially returned. **Entering a date here automatically marks the item `Complete`.**
* **`Disposition`** *(Submittals)* — The formal review action stamped on the submittal:
  * **Pending** — Still under review.
  * **No Exceptions Taken** — Accepted as submitted; contractor may proceed.
  * **Make Corrections Noted** — Accepted *provided* the contractor incorporates minor redline notes (no resubmittal required).
  * **Revise & Resubmit** — Not accepted; contractor must fix issues and submit the next revision (`Rev 001`).
  * **Rejected** — Does not meet contract requirements; must submit an entirely compliant product.
  * **For Record Only** — Informational submittal (e.g., warranties, closeout manuals, certificates).

---

## 2. Setup & Installation on a Project Server

### Browser Requirements

* **Required for Live Editing & Saving:** **Desktop Microsoft Edge** or **Google Chrome** (uses the browser's File System Access API to read/write the shared database directly on your network drive).
  * **Important Windows Tip:** For editing, open the project HTML via a **mapped network drive letter** (e.g. `X:\Projects\...`) or a local copy on your PC — Chrome/Edge restrict direct file writes when an HTML file is opened from a `\\Server\Share\...` UNC path (though Read-Only mode still works automatically).
* **Firefox, Safari, or Mobile Browsers:** Can open a database file in **Read-Only / Preview mode** and export PDF/Excel, but cannot save changes back to the shared server file.

### Recommended Project Server Folder Structure

Copy **two files** into your project's shared log folder so both the live application and this PDF guide are immediately visible to everyone on the team:

```text
\\Server\Projects\<ProjectName>\04_Logs\
├── Submittal_RFI_Log_Template.html   <-- Double-click to open McLogFace in Edge/Chrome
├── McLogFace_User_Guide.pdf          <-- Printable user guide right beside the app
└── DO_NOT_DELETE_Log_Data.json       <-- Shared database (created automatically on first setup)
```

> **Tip:** Never delete, rename, or move `DO_NOT_DELETE_Log_Data.json` while the project is active — it stores every submittal, RFI, custom color palette, custom dropdown list, shared folder path, and custom PDF parser rule.

### First-Time Setup (Project Manager / CA Lead)

Perform these steps **once** when starting a new project:

1. Download `Submittal_RFI_Log_Template.html` and `McLogFace_User_Guide.pdf` from the project's [GitHub Releases](https://github.com/burnished-edge/McLogFace/releases/latest) (or copy them from your firm's CA template folder) into your project's `04_Logs\` folder.
2. Double-click `Submittal_RFI_Log_Template.html` to open it in **Microsoft Edge** or **Google Chrome**.
3. In the **Connect Shared Project Log** modal:
   * Enter **Your Name or Initials** (e.g., `Alex M.`).
   * Click **Create New Blank Database** and save `DO_NOT_DELETE_Log_Data.json` in the same `04_Logs\` folder.
4. Click the project title at top-left to type your **Project Name** and **Proj. No.** — these save automatically and appear on every PDF and Excel export.
5. *(Recommended — Per-Project HTML Launcher)* Open **Settings → User & File → Per-Project HTML Launcher**, verify the prefilled database filepath (use a UNC path like `\\Server\Projects\...\DO_NOT_DELETE_Log_Data.json` if teammates map different drive letters, or leave blank to auto-detect the sibling file), keep **Lock HTML to this project** checked, and click **Save Configured Project HTML…** into your `04_Logs\` folder. This embeds your project name and database filepath into the HTML file, hides *Create New Blank Database* for teammates, and warns if someone accidentally picks a different project's database. *(Power users can also edit the `<meta name="mclogface:...">` lines at the top of the HTML file in Notepad.)*
6. *(Recommended)* Open **Settings → Folder Links** to set your shared UNC paths (`\\Server\Projects\...`) and **Settings → Dropdown Lists** if your project uses extra disciplines or consultant names.
7. *(Recommended)* Open **Settings → Backups & Offline** and choose a `Backups\` subfolder for automatic timestamped recovery snapshots.

### Joining an Existing Project (Teammates)

If `DO_NOT_DELETE_Log_Data.json` already exists in the project folder:

1. Double-click the project's HTML file in Edge or Chrome.
2. Enter **Your Name or Initials** (saved on your computer so you won't be asked again) — or skip straight to **Open Database (Read-Only)** if you only need to view or export.
3. Connect to the database with **zero folder browsing** using any of these options:
   * **Drag & Drop:** Drag `DO_NOT_DELETE_Log_Data.json` straight from the open project folder window onto the **Connect Shared Project Log** popup.
   * **Auto-Copied Path (`Ctrl+V` → `Enter`):** Click **Open Existing Shared Database** (or **Open Database (Read-Only)**) — McLogFace automatically copies the full database filepath to your clipboard, so you just press **`Ctrl+V`** then **`Enter`** in the Windows file dialog.
4. Approve the browser's one-time *"Save changes to DO_NOT_DELETE_Log_Data.json?"* prompt when editing. *(If write access isn't granted, McLogFace automatically falls back to live Read-Only mode with a 1-click **Enable Editing** button in the banner.)*
5. On future visits, McLogFace remembers both your name and the database — the **Connect Shared Project Log** popup opens automatically with **`Reconnect Database: <Project Name>`** focused on top so you can click it (or press `Enter`) to resume in one step.

### Upgrading & Air-Gapped / Offline Environments

* **Upgrading McLogFace:** Replace the project HTML file with the newer version (and re-run **Settings → User & File → Save Configured Project HTML…** if you use a locked per-project launcher). All project data and settings remain untouched in `DO_NOT_DELETE_Log_Data.json`.
* **Working Without Internet (Air-Gapped Sites):** Core editing, shared database locking, CSV/Excel paste import, and **Print / PDF (Offline)** work 100% offline. Standard templates load PDF.js, jsPDF, and ExcelJS from CDN; if your office or jobsite trailer has no internet access, deploy `Submittal_RFI_Log_Template_Offline.html` (generated via `npm run build:offline`), which embeds all libraries directly inside the HTML file.

---

## 3. Workspace Tour & Status Color System

![McLogFace Workspace Overview](./images/01-workspace-overview.svg)

| Callout | UI Element | What It Does |
| :---: | :--- | :--- |
| **①** | **Project Title & `Proj. No.`** | Click directly in the header to edit the project name and number (saved in shared database and printed on exports). |
| **②** | **Session / Edit Lock Pill** | Shows your live connection status (`Editing`, `Read-Only`, or `Lock Conflict`) and last save time. Click it to **Release Lock** or **Switch Database…**. |
| **③** | **Topbar Controls** | Switch **Light / Dark** theme (per device), **`+ Add`** a blank row, open **`Import PDF`** (also contains CSV/Excel import), **`Export`** PDF/Excel, or open **`Settings`**. |
| **④** | **Status Filter Chips** | Positive multi-select counters for every status tier plus **`All`** and **`Open Only`**. Your active filter choice saves automatically on your device. |
| **⑤** | **Submittals / RFIs Tabs** | Switch between the Submittals log and RFIs log. Badges show total items in each log. |
| **⑥** | **Workspace Toolbar** | **Undo / Redo** (25 steps), **`Table` / `Cards`** view switch, instant **Search**, **`Columns`** visibility & Auto-Fit menu, and **`Metrics`** turnaround dashboard. |
| **⑦** | **Clean-View Left Color Band** | In **Clean View** (default), each row displays an `8px` status color band on the left edge so table text stays crisp black/dark. Switch to **Classic Rows** (full tinted rows) in **Settings → Appearance & Colors**. |
| **⑧** | **Auto-Computed `Days Left`** | Live countdown badge computed from `Due Date`. Overdue rows appear **bold**; completed rows appear softly halftoned so open work stands out. |

### How Status Colors Are Determined Automatically

McLogFace evaluates every row automatically using this priority order:

| Priority | Status | Color Cue | Rule |
| :---: | :--- | :--- | :--- |
| 1 | **Complete** | Green (`#B9E8CA`) · Halftoned row | `Returned to CM` contains a date (automatically overrides due date). |
| 2 | **Overdue** | Red (`#F7BABA`) · **Bold row** | Not returned yet and `Due Date` is in the past (`Days Left < 0`). |
| 3 | **Due Soon** | Yellow (`#FCF2CF`) | Not returned yet and due today or within 3 calendar days (`0 ≤ Days Left ≤ 3`). |
| 4 | **In Progress** | Blue (`#B5DDF5`) | Not overdue/soon, and `Work Stage` is `In Progress`, `With Consultant`, or `Ready to Return`. |
| 5 | **Open** | Slate (`#D4DDE8`) | Not started yet (`Not Started`, `On Hold`, or blank `Work Stage`). |

> **Tip — Using the Status Strip:** Click **`Open Only`** for a 1-click daily view that hides completed items. Click individual status pills (for example, **Overdue** + **Due Soon**) to focus on urgent deadlines only. Click **`All`** to restore every status.

<!-- pdf-omit -->
![Interactive Status Filtering, Column Checkboxes, RFIs & Dark Mode](./demos/01-filtering-and-status.gif)

---

## 4. Connecting, Multi-User Locking & Saving Safely

Because McLogFace runs directly against a shared network database file (`DO_NOT_DELETE_Log_Data.json`), it uses an automatic **single-writer edit lock** so two teammates never overwrite each other's changes.

![Connecting Shared Database & Multi-User Lock States](./images/02-connect-and-locking.svg)

* **① Drag & Drop Database Connect:** Drag `DO_NOT_DELETE_Log_Data.json` straight from the open project folder window onto the dashed drop zone to connect with zero folder browsing.
* **② Open Existing Shared Database (Auto-Copied Path):** Clicking this automatically copies the target database filepath shown above to your clipboard so you can press **`Ctrl+V`** then **`Enter`** in the Windows file dialog. If nobody else is editing, you receive the green **Editing** lock immediately; if someone else is editing (or if browser/folder write access isn't granted), McLogFace automatically falls back to live **Read-Only** mode with a 1-click **Enable Editing** button. *(Use **Create new blank database…** only when setting up a brand-new project log for the first time.)*
* **Open Database (Read-Only):** Opens the live database strictly for viewing, filtering, and PDF/Excel export without requesting write permission or holding the edit lock.
* **③ Returning Users — 1-Click Reconnect:** Each time you reopen McLogFace, the **Connect Shared Project Log** modal opens automatically with **`Reconnect Database: <Project Name>`** focused on top (and if dismissed, a slim 1-click reconnect bar stays at the top of the window) — click it or press **`Enter`** to resume editing.
* **④ Editing Mode (Green Pill):** Your edits auto-save 450 ms after you stop typing. A background heartbeat refreshes your lock every **15 seconds**. When finished, click the green pill → **Release Lock** (or simply close the browser tab, which releases the lock automatically).
* **⑤ Read-Only Mode (Amber Banner):** Shows who currently holds the lock (or why the session is read-only). You can still filter, search, inspect Cards, and export PDF/Excel while the log auto-refreshes from disk every **10 seconds**.
  * Once the active editor releases the lock — or if their browser crashed and the lock expires after **60 seconds** idle — the banner switches to **Claim Edit Lock**.
  * **Force Takeover:** Use *only* if a teammate stepped away leaving their browser open. Confirming takeover claims the lock and blocks their stale tab from overwriting your work.
* **⑥ Lock Conflict (Red Banner):** If network lag or a force-takeover caused another session to save newer changes while you were editing, McLogFace pauses saving so nothing is silently overwritten. Click **Save My Copy as Backup** if you want to keep a backup copy of your unsaved edits, then click **Reload Latest From Server**.

> **Multi-Tab Guard:** If you accidentally open the same project log in two browser tabs on your own computer, McLogFace detects your active tab via `BroadcastChannel` and opens the second tab as **Read-Only** so you cannot overwrite yourself.

---

## 5. Importing PDFs by Drag & Drop (All Outcomes)

You can drag one or multiple `.pdf` files from Windows Explorer directly onto **anywhere** in the McLogFace window (or click **Import PDF → Choose PDF Files…** in the top header).

All PDF text extraction happens **100% locally in your browser** using PDF.js (reading Pages 1 and 2). No files are uploaded to external servers.

Before dropping files, you can optionally click **Import PDF** in the header to configure:
* **Routing Mode:** `Auto` (detects Submittal vs. RFI automatically), `Submittal`, or `RFI`.
* **Parser Profile** *(Shared Database)*: `Auto-Detect (Universal)` (recommended), `Procore`, `Autodesk Build / ACC`, `Newforma / Info Exchange`, or `Generic Transmittal`.
* **`Review extracted fields before adding`** *(This Device — **checked ON by default**)*:
  * **Unchecked:** Cleanly parsed PDFs drop straight into the log with **zero modal clicks** (Outcome 1 below).
  * **Checked (default):** Opens the side-by-side **Review Imported PDF** modal for every dropped PDF so you can verify or fill in missing fields before adding (Outcome 2 below).

---

### Outcome 1: Clean Auto-Parse — No Further User Input Needed

When dropping standard cover sheets exported from **Procore**, **Autodesk Build / ACC**, **Newforma / Info Exchange**, or structured **CM Transmittals** (with **Review extracted fields before adding** unchecked for rapid batch intake):

![PDF Drag and Drop Outcome 1: Clean Auto-Parse](./images/03-pdf-drag-drop-clean.svg)

1. **① Instant Drop Setting:** In the **Import PDF** popover, uncheck **Review extracted fields before adding** when you trust your project's standard platform cover sheets and want zero-click intake.
2. **② Drag & Drop Anywhere:** Drag one or more PDFs onto the window; the blue dashed **Drop Submittal or RFI PDFs to Import** overlay appears and a thin progress bar slides across the top while Pages 1–2 are parsed.
3. **③ Automatic Row Creation:** McLogFace automatically routes the item to **Submittals** or **RFIs**, extracts the ID, formats the 6-digit CSI Spec Section, extracts the Revision, infers the **Discipline** from the spec division or keywords, normalizes dates (including named-month dates like `May 17, 2026`), computes `Days Left`, tags the source platform in `Remarks`, and auto-saves to the shared database.
4. **④ Confirmation Toast & Undo:** A dark confirmation toast summarizes what was imported (e.g., `PDF Import: 1 submittal added.`). If you ever drop the wrong file, press **`Ctrl+Z`** (or click **Undo**) to revert the entire import in one click.

> **Note when the Review checkbox is left ON (default):** Clean Procore / ACC / Newforma PDFs still auto-fill all fields accurately inside the Review modal — simply glance at them and click **Add to Log** (or **Import All Remaining** during a multi-PDF drop) with no typing needed.

---

### Outcome 2: Generic, Non-Standard, or Scanned PDF — User Input Needed

Many subcontractors and smaller GCs send custom Word/Excel cover letters, non-standard transmittals, or flat scanned PDFs whose labels don't match Procore/ACC/Newforma. With **Review extracted fields before adding** enabled (the default), McLogFace opens the side-by-side **Review Imported PDF** modal so you can quickly complete any missing fields while looking directly at the PDF's text:

<!-- pdf-svg: ./images/04-pdf-drag-drop-generic.svg -->
![PDF Drag and Drop Outcome 2: Generic PDF Review Modal](./demos/02-pdf-drag-drop-review.gif)

1. **① Platform Detection & Log Type:** The badge shows **`Detected: Generic`** (meaning no major platform signature was matched). If McLogFace guessed the wrong tab, click **Submittal | RFI** at top-left to switch — all fields immediately re-parse for that log type.
2. **② Verify & Fill Missing Fields:** Review the left-hand form. Any field the generic cover sheet didn't label in a standard way (such as `Submittal #`, `Spec Section`, or `Due Date`) will appear blank or fall back to the filename for `Description`. Fill in the missing details directly (date fields accept shortcuts like `t` for today or `+14` for 14 days from today).
3. **③ Side-by-Side Raw PDF Text (Page 1 & 2):** Read or copy exact IDs, spec sections, and dates from the monospace raw-text panel on the right without needing to open Adobe Acrobat.
   * **Scanned / Image-Only PDFs:** If a PDF was scanned without OCR (no selectable text), the right panel displays `(No text)`. Simply enter the item's fields on the left and click **Add to Log**.
4. **④ Optional — Teach McLogFace a Recurring GC Cover Sheet (`Custom Field Regex Overrides`):** If the General Contractor uses the same custom cover sheet on all 100+ submittals, expand **Custom Field Regex Overrides**, enter a capture-group pattern (for example, `Package\s*ID:\s*([A-Z0-9\-]+)`), and click **Re-Parse & Save Rules**. Those rules save into `DO_NOT_DELETE_Log_Data.json` so future drops from that GC parse automatically for your whole team.
5. **⑤ Finish or Batch-Continue:** Click **Add to Log** to import this item, **Skip File** to ignore it, **Import All Remaining** (visible on multi-file drops) to accept the remaining queue without further prompts, or **`×`** to cancel the rest of the batch.

---

### Outcome 3: Existing Log Item Found — Duplicate Resolution

Whether you used instant drop (Outcome 1) or confirmed the Review modal (Outcome 2), if the incoming PDF's **Submittal #** or **RFI #** already exists in the log, McLogFace pauses and asks how to handle it so your existing work is never overwritten:

![PDF Drag and Drop Outcome 3: Duplicate Resolution](./images/05-pdf-drag-drop-duplicate.svg)

* **① `Fill Blank Fields Only` (Recommended for Updates):** Safely populates any *empty* dates or descriptions from the PDF and attaches the new PDF filename to the item's linked files — without touching your existing `Work Stage`, `Ball in Court`, `Remarks`, or dates.
* **② `Add as New Row`:** Appends a separate row — useful when a contractor submits a second package using the same ID.
* **③ `Skip PDF`:** Leaves the existing row untouched and moves on to the next dropped PDF.

### Helpful PDF Filename Hints & Text Inspector

* **Automatic Stage Detection from Filenames:** Including `WORK`, `REVIEWED`, or `RESPONSE` at the end of a PDF filename (e.g., `RFI_012_RESPONSE.pdf` or `095100-001-000_REVIEWED.pdf`) automatically sets `Work Stage` (`In Progress` / `Ready to Return`) and checks for a response date on RFI responses.
* **PDF Text Inspector Drawer:** Any item imported during your current browser session displays a small **page icon** in its Actions column (and on its Data Card). Click it anytime to re-open the extracted Page 1 & 2 text in a slide-out drawer.

---

## 6. Importing an Existing Excel / CSV Log

Migrating a project that already started in Excel, Procore, or Google Sheets takes less than a minute:

<!-- pdf-omit -->
![Importing an Existing Excel or CSV Log via Paste](./demos/03-csv-paste-import.gif)

1. Click **Import PDF** in the top header, then click **`Import CSV / Excel…`** at the bottom of the popover.
2. Select the **Target Log** (`Submittals` or `RFIs`).
3. Either click **`Choose .csv / .tsv File…`** OR copy cells directly from Excel / Google Sheets (including the header row) and paste them into the text area (**④** in the Settings & CSV diagram in Section 11).
4. Review the **Column Mapping (Auto-Detected)** grid (**⑤**) — adjust any dropdown or set unwanted columns to `— Skip Column —`.
5. Keep **`Skip items whose Submittal # / RFI # already exists`** checked to avoid duplicates, then click **Import Rows**.
6. Missing disciplines are inferred automatically, dates normalize to `MM/DD/YYYY`, and the entire import can be undone in 1 click via **Undo** (`Ctrl+Z`).

---

## 7. Daily Editing in Table View (Excel-Speed Tips)

Table View is built to feel as fast as a desktop spreadsheet while preventing formatting errors.

<!-- pdf-svg: ./images/06-table-editing-and-bulk.svg -->
![Excel-Speed Table Editing, Filters & Bulk Actions](./demos/04-quick-dates-and-bulk-edit.gif)

### Fast Navigation & Quick Dates

* **Quick Date Shortcuts (④):** Click any date cell (`Rec'd from CM`, `Due Date`, `Fwd to Consultant`, `Rec'd Consultant`, `Returned to CM`):
  * Press **`t`** (or type `today`) → stamps today's date (`MM/DD/YYYY`).
  * Type **`+14`** or **`-2`** and press `Enter` → calculates a date relative to today (great for 14-day review turnarounds!).
  * Shorthand like `5/9/26` or `2026-05-09` automatically normalizes to `05/09/2026`.
* **Excel Vertical Navigation:** Press **`Enter`** to move down one row in the same column, **`Shift+Enter`** to move up, or use **`ArrowUp` / `ArrowDown`**. Inside multi-line text cells (`Description`, `Remarks`), press **`Shift+Enter`** or **`Alt+Enter`** to insert a line break.
* **Auto-Close on Return:** Typing a date into `Returned to CM` automatically marks the row **Complete** and switches `Ball in Court` from `Architect` to `Closed`.

### Sorting, Column Filters & Resizing

* **Sort:** Click any column header title to sort ascending (`▲`) or descending (`▼`).
* **Excel Checkbox Filters (②):** Click the **funnel icon** on any column header to filter by exact checked values, search values, or sort A→Z / Z→A. Active column filters highlight the funnel icon in blue and show a **`Clear Filters`** button in the toolbar.
* **Column Widths & Visibility (①):**
  * Drag the right edge of any column header to resize it; **double-click** a border to auto-fit that single column.
  * Click **`Columns`** in the toolbar to show/hide columns, click **`Auto-Fit`** to size single-line columns snugly (keeping `Remarks` flexible), or **`Reset Widths`** to restore defaults. Column widths and hidden columns save per device.

<!-- pdf-omit -->
![Column Visibility, Auto-Fit & Reset Widths](./demos/05-columns-and-autofit.gif)

### Multi-Cell & Multi-Row Bulk Editing

* **Select a Cell Range (③):** Click and drag across multiple cells, **`Shift+Click`** to extend a range, or **`Ctrl+Click`** (`Cmd+Click` on Mac) to pick non-adjacent cells.
* **Select Whole Rows:** Check the boxes in the far-left gutter (supports **`Shift+Click`** range selection and the header **Select All** checkbox).
* **Floating Bulk Action Bar (⑥):** Appears automatically at the bottom of the screen when 2+ cells or 1+ rows are selected:
  * **Single-column inline editor:** Pick a dropdown value (e.g., `Consultant`) or type a value/date and click **Apply**.
  * **`Fill Down` (`Ctrl+D`):** Copies the top selected cell's value into every selected cell beneath it.
  * **`Clear Cells` (`Delete` / `Backspace`):** Clears all selected cells.
  * **`Ctrl+C`:** Copies the selected cells as tab-separated text ready to paste straight into Excel.
  * **`Edit Fields…`:** Updates any column across all checked rows at once.
  * **`Delete Rows`:** Deletes all checked rows (reversible with 1-click Undo).
* **Global 25-Step Undo / Redo:** Click **`↶` / `↷`** in the toolbar or press **`Ctrl+Z` / `Ctrl+Y`** (`Ctrl+Shift+Z`) anytime outside a text field.

---

## 8. Submittal Revision Chains & 1-Click Resubmit

When a submittal receives **Revise & Resubmit** or **Rejected** and the contractor sends a revised package, use the **1-Click Resubmit** workflow instead of duplicating and manually editing fields:

1. In **Table View**, click the circular **`↻` Resubmit** icon (**⑤** in the Table Editing diagram) in the row's Actions column — or in **Cards View**, click the **`Resubmit`** button (**⑤** in the Cards View diagram).
2. McLogFace automatically:
   * Increments `Rev` (e.g., `000` → `001`, or `A` → `B`) and updates `Submittal #` (e.g., `095100-001-000` → `095100-001-001`), avoiding collisions with any existing revisions.
   * Stamps today's date in `Rec'd from CM`, sets `Work Stage` to `Not Started`, `Ball in Court` to `Architect`, `Disposition` to `Pending`, and notes `Resubmittal of Rev 000` in `Remarks`.
   * Closes the superseded prior row (`Ball in Court` → `Closed`, stamps `Returned to CM` if blank, and appends `Superseded by Rev 001`).
3. **Viewing Revision History:**
   * In **Table View**, hover over the `Rev` cell to see the full chain tooltip (`2 revisions in chain (Rev 000 → Rev 001)`).
   * In **Cards View**, click the **`2 revs`** pill (**②** below) in the card header to filter instantly to every revision of that submittal.

---

## 9. Meeting-Ready Data Cards & Live Project Folder Links

Switch from **Table** to **Cards** in the sheet toolbar during weekly OAC (Owner-Architect-Contractor) meetings for a clean, readable layout with direct links to the underlying PDFs on your server.

<!-- pdf-svg: ./images/07-cards-view-and-files.svg -->
![Meeting-Ready Data Cards and Live Folder Links](./demos/06-cards-view-and-resubmit.gif)

### Inline Meeting Edits

* **③ Quick Controls & Live Remarks:** While holding the edit lock, update **Work Stage**, **Ball in Court**, **Returned to CM** (supports pressing **`t`** for today), **Disposition**, and **Remarks** right on the card without opening any dialog.
* **⑤ Full Edit & Resubmit:** Click **`Edit`** to modify all fields in a form modal, **`Resubmit`** to create the next revision, or use the **Duplicate** / **Delete** icons on the right.
* **Card Color Mode:** Switch between **Status Header** (colored top band, white card body — shown above) and **Full Card Color** under **Settings → Appearance & Colors**.

### Connecting Project Folders & Auto-Linking Files

McLogFace can scan your project's Submittals and RFIs server folders and attach matching files directly to each card:

1. Click **`Folder Settings…`** in the Cards toolbar (or open **Settings → Folder Links**).
2. Set your **Shared Base Folder Paths** (`Submittals Root Folder Path` and `RFIs Root Folder Path`).
   * **Best Practice:** Use **UNC network paths** (e.g., `\\Server\Projects\Harborview\Submittals\`) instead of mapped drive letters (`T:\...`) so links work identically for every teammate even if their PC maps different drive letters.
3. Under **Automatic & Manual Folder Scanner**, click **`Connect Project Root…`** and pick your project's CA folder. McLogFace searches up to **3 levels deep** to auto-locate `Submittals` and `RFIs` folders (or scans the chosen folder directly if both live together). You can also connect them independently via **`Submittals Folder…`** and **`RFIs Folder…`**.
4. Click **`Refresh Links`** (**①**) anytime new PDFs arrive on the server. Matched file paths save into `DO_NOT_DELETE_Log_Data.json` so even teammates who haven't connected the scanner still see every linked file.

### How Files Are Matched & Stage-Tagged

* **Matching Rule:** A file attaches to a Submittal if its path or filename contains the `Submittal #` (longest/most specific ID wins so `Rev 001` files match `Rev 001`, not `Rev 000`). RFIs match either the exact `RFI #` or normalized RFI number (e.g., `RFI 004` matches `RFI-4_Question.pdf` or a working folder named `RFI 04`).
* **Automatic Workflow Stage Tags:** Folder names automatically classify files into color-coded badges:
  * `1-Received` → **Received from CM** (and `Done` subfolder → **Received (Done)**)
  * `2-Working` → **Working Folder** (working subfolders with **4+ files** automatically collapse into an expandable drawer; click **`Expand Subfolders`** in the Cards toolbar to toggle all at once)
  * `Consultant` / `Received from MEP` → **Consultant**
  * `3-Returned` / `Response` → **Returned to CM**
* **Opening vs. Copying File Paths (④):** Click any filename to open it in a new browser tab, or click **`Copy`** to copy its full Windows/UNC path so you can paste it straight into File Explorer (`Win+E`), `Win+R`, or an email.

---

## 10. Turnaround Metrics & Exporting Reports (PDF / Excel)

<!-- pdf-svg: ./images/08-metrics-and-export.svg -->
![Turnaround Metrics and Export Modal](./demos/07-metrics-and-export.gif)

### Turnaround & Bottleneck Metrics (`Metrics`)

Click **`Metrics`** in the toolbar to audit review health for the active tab (Submittals or RFIs):

* **① KPI Summary Cards:**
  * **Avg Total Turnaround:** Average calendar days from `Rec'd from CM` to `Returned to CM`.
  * **Avg Consultant Review:** Average calendar days from `Fwd to Consultant` to `Rec'd Consultant`.
  * **On-Time Return Rate:** Percentage of completed items returned on or before their `Due Date`.
  * **Open / Overdue:** Total open items, late count, and count due within 3 days.
* **② Clickable Bottleneck Bars:** Shows open items (blue) and overdue items (red) grouped by **Ball in Court** and **Discipline**. **Click any bar** to close the modal and immediately filter your live log to those open items (great for sending a quick follow-up list to a consultant!).

### Exporting to Landscape PDF or Excel (`.xlsx`)

Click **`Export`** in the top header to distribute weekly meeting logs:

* **③ Format:**
  * **PDF (`8.5" × 11"` Landscape):** Uses your project's custom color palette, title banner, status summary strip, and active **Clean** or **Classic** row shading.
  * **Excel Workbook (`.xlsx`):** Generates a styled spreadsheet with your custom project colors, **live Excel formulas** for KPIs and `Days Left`, real Excel date cells, dropdown data validations matching your project's custom lists, and conditional formatting.
* **Sections & Row Scope:** Export **Both** logs (separate PDF pages / Excel tabs), **Submittals Only**, or **RFIs Only**. When filters are active, choose **All Rows** or **Current Filtered View Only**.
* **④ Visible Columns Only:** Check **`Use currently visible columns only`** (auto-checked whenever you have hidden columns) to omit hidden columns from the export.
* **⑤ Offline Print Fallback (`Print / PDF (Offline)`):** Works 100% without internet by formatting a clean landscape print layout using your browser's built-in **Save as PDF** dialog.

---

## 11. Settings, Custom Lists, Branding & Automatic Backups

<!-- pdf-svg: ./images/09-settings-and-csv.svg -->
![Settings Modal and CSV/Excel Paste Import](./demos/08-settings-color-palette.gif)

Notice the scope badge next to each setting (**②**):
* **`Shared Database`** — Stored inside `DO_NOT_DELETE_Log_Data.json` so **every teammate** sees the same branding, dropdown lists, and folder paths (requires holding the edit lock to change).
* **`This Device`** — Stored locally in your browser so you can adjust personal viewing preferences without affecting anyone else.

### Overview of the 5 Settings Tabs (①)

1. **Appearance & Colors:**
   * *Card Status Color Coding* (`Shared Database`): **Status Header** vs. **Full Card Color**.
   * *Table Row Shading & Density* (`This Device`): **Clean View** (8px color band) vs. **Classic Rows** (full-row shading), and **Comfortable** vs. **Compact** row height.
   * *Granular Project Color Palette* (`Shared Database`): Pick a **Primary Accent** and click **Auto-Generate Palette** to create a coordinated Light or Dark palette (switch modes via the header `Light | Dark` toggle first), then fine-tune any of the **20 individual colors** by picker or hex code. Exports automatically match your custom palette.
2. **Dropdown Lists (`Shared Database`):**
   * Customize **Disciplines**, **Ball in Court**, **Work Stages**, and **Submittal Dispositions** (one option per line). Existing values on rows are always preserved, and Excel exports enforce your custom lists automatically.
3. **User & File:**
   * Update **Your Name or Initials** (`This Device`), inspect the connected database status, **Release Edit Lock**, or **Open / Create Another Database…**.
4. **Folder Links:**
   * Configure shared Windows/UNC root paths (`Shared Database`) and connect the local folder scanner (**③**, `This Device`).
5. **Backups & Offline:**
   * **Automatic Backup Snapshots:** Click **`Choose Backup Folder…`** to write timestamped recovery backup files (`BACKUP_<Project>_YYYY-MM-DD_HH-MM-SS.json`) on your schedule (**On Connect + Every 15 min**, **30 min**, **Every Save**, or **Manual Only**). Snapshots are only written when edits occurred.
   * **Restore Backup…:** Safely rolls the shared log back to any snapshot — and automatically saves a `pre-restore` safety snapshot of the current log first if your backup folder is connected.
   * **Offline & Library Readiness:** Live status readout showing whether PDF.js, jsPDF, ExcelJS, and offline core features are currently loaded.

---

## 12. Troubleshooting & Frequently Asked Questions

| Symptom / Error | Likely Cause | How to Fix It |
| :--- | :--- | :--- |
| **"Direct saving requires Desktop Microsoft Edge or Google Chrome"** or opens in Preview Only | You opened the HTML in Firefox, Safari, or a mobile browser (which lack the File System Access API). | Open `Submittal_RFI_Log_Template.html` in **Desktop Microsoft Edge** or **Google Chrome**. |
| **Opens in Read-Only ("No Write Access" / "UNC Path")** or **"Auto-save failed — check server network connection"** | Browser write prompt was dismissed, the HTML was opened from a `\\Server\...` UNC path instead of a mapped drive letter, VPN dropped, or your Windows account only has read-only access to `04_Logs\`. | Click **Enable Editing** in the amber banner to retry write access. If opened via `\\Server\...`, reopen through a mapped drive letter (`X:\...`) or a local Desktop copy. Check **Settings → User & File** for the exact browser diagnostic message and confirm you can create/edit files in `04_Logs\` via Windows Explorer. |
| **Log is stuck in Read-Only mode under a teammate's name** | Teammate still has the tab open, or closed their laptop without closing the tab. | If their laptop went offline, the lock expires automatically after **60 seconds** and switches to **Claim Edit Lock**. If they left their tab open while away, check with them and click **Force Takeover**. |
| **Red "Edit Lock Conflict" banner appears** | Another session saved newer changes (for example, after a Force Takeover or network drop). | Click **Save My Copy as Backup** if you made edits you want to reference, then click **Reload Latest From Server** so nobody's changes are lost. |
| **Dropping a PDF didn't open the Review Modal** *(or opened it when you wanted instant drop)* | The **`Review extracted fields before adding`** checkbox in the **Import PDF** popover controls whether every PDF stops for review. | Click **Import PDF** in the top header and check (for manual review of generic PDFs) or uncheck (for hands-free drop of Procore/ACC/Newforma PDFs) **Review extracted fields before adding**. |
| **Review Modal shows `(No text)` on Page 1 & 2** | The PDF is a scanned image without an embedded text (OCR) layer. | Type the item's fields into the left side of the Review Modal and click **Add to Log** (or run OCR in Bluebeam/Acrobat before importing). |
| **PDF import fails with `"PDF.js not loaded"` or Excel export fails offline** | The standard HTML template loads PDF.js, jsPDF, and ExcelJS from a CDN, and your computer is offline or behind a strict firewall. | Check **Settings → Backups & Offline** to verify library status. For PDF export, use **Print / PDF (Offline)**. For full offline PDF import & `.xlsx` export, deploy `Submittal_RFI_Log_Template_Offline.html` (`npm run build:offline`). |
| **Clicking a linked PDF on a Data Card doesn't open (or is blocked by Edge/Chrome)** | Corporate Chrome/Edge security policies often block direct `file://` navigation to UNC network paths (`\\Server\...`). | Click the **`Copy`** button beside the filename on the card, press **`Win+R`** (or paste into Windows Explorer's address bar), and press `Enter` to open the file directly. |
| **Folder Scanner says `0 files matched`** | File names or parent folders don't contain the exact `Submittal #` or `RFI #` entered in the log, or you selected the wrong root folder. | Verify your files include the Submittal # (e.g., `095100-001-000_Ceiling.pdf`) or RFI # (`RFI_012.pdf`), and reconnect the folder via **Settings → Folder Links**. |
| **Rows look "missing" after entering a `Returned to CM` date or switching projects** | **`Open Only`** or a column/status filter is active, hiding completed or non-matching rows. | Check the Status Filter Strip (click **`All`**) and click **`Clear Filters`** in the toolbar. Also confirm you're on the right tab (**Submittals** vs. **RFIs**). |
| **`Days Left` is blank for an open item** | `Due Date` is empty or typed in an unrecognized format (e.g., `TBD` or `5/32/2026`). | Enter a valid date as `MM/DD/YYYY`, or use quick shortcuts like `t` or `+14`. |
| **Accidentally deleted rows or bulk-edited the wrong column** | Unintended bulk edit or delete. | Immediately press **`Ctrl+Z`** (or click **Undo** in the toolbar / toast) — up to **25 steps** are stored in memory. For older mistakes, restore a timestamped snapshot under **Settings → Backups & Offline → Restore Backup…**. |

---

## 13. Quick-Reference Keyboard & Date Shortcuts

| Action | Shortcut / Input | Where It Works |
| :--- | :--- | :--- |
| **Stamp today's date** | Type `t` or `today` | Any date cell (Table or Cards) |
| **Relative date offset** | Type `+14` or `-2` + `Enter` | Any date cell |
| **Move down / up in same column** | `Enter` / `Shift+Enter` or `↑` / `↓` | Table cells |
| **New line inside Description / Remarks** | `Shift+Enter` or `Alt+Enter` | Multi-line text cells |
| **Undo / Redo (25 steps)** | `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | Anywhere (outside active typing) |
| **Select cell range** | Click + drag, or `Shift+Click` | Table View (Edit mode) |
| **Toggle individual cells** | `Ctrl+Click` (`Cmd+Click`) | Table View (Edit mode) |
| **Fill Down top cell into selection** | `Ctrl+D` | 2+ selected cells |
| **Clear selected cells** | `Delete` or `Backspace` | 2+ selected cells |
| **Copy selected cells for Excel** | `Ctrl+C` | 2+ selected cells |
| **Auto-fit a single column width** | Double-click column header right border | Table header |
| **Quick-reconnect returning user** | Press `Enter` (when Connect modal or Reconnect Bar is shown) | Startup Connect Modal / Reconnect Bar |
| **Close modal / popover / clear selection** | `Esc` | Anywhere |
