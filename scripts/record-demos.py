#!/usr/bin/env python3
"""
Record crisp, repeatable animated GIF demos of McLogFace key features
directly from the live repo-root index.html + demo-data.json.

Usage:
    python3 scripts/record-demos.py
    python3 scripts/record-demos.py --only pdf,columns,settings
    python3 scripts/record-demos.py --captions
"""

import argparse
import functools
import http.server
import io
import os
import socketserver
import threading
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "docs" / "demos"
CHROME_BIN = os.environ.get("CHROME_PATH", "/usr/bin/google-chrome")

VIEWPORT_W = 1120
VIEWPORT_H = 640
CAPTION_H = 38


# ---------------------------------------------------------------------------
# Local static server so index.html can fetch ./demo-data.json cleanly
# ---------------------------------------------------------------------------
class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def start_static_server(directory: Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = ReusableTCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


# ---------------------------------------------------------------------------
# Optional font helper (only used when --captions is explicitly passed)
# ---------------------------------------------------------------------------
def load_font(size: int, bold: bool = False):
    candidates = (
        [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


FONT_BOLD = load_font(14, bold=True)
FONT_TAG = load_font(11, bold=True)


# ---------------------------------------------------------------------------
# In-page synthetic cursor, click ripple & dragged-PDF visual ghost
# ---------------------------------------------------------------------------
CURSOR_INIT_JS = """
() => {
  if (document.getElementById('__demoCursor')) return;
  const style = document.createElement('style');
  style.textContent = `
    .demo-banner { display: none !important; }
    #__demoCursor {
      position: fixed;
      top: 0; left: 0;
      width: 24px; height: 24px;
      pointer-events: none;
      z-index: 999999;
      transform: translate(-100px, -100px);
      filter: drop-shadow(0 2px 3px rgba(15,23,42,0.45));
    }
    .__demoRipple {
      position: fixed;
      width: 28px; height: 28px;
      margin-left: -14px; margin-top: -14px;
      border-radius: 50%;
      border: 2.5px solid #2563EB;
      background: rgba(74, 143, 232, 0.25);
      pointer-events: none;
      z-index: 999998;
      transform: scale(0.35);
      opacity: 0.95;
    }
    #__demoDragChip {
      position: fixed;
      top: 0; left: 0;
      display: none;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 8px;
      background: #FFFFFF;
      border: 1.5px solid #2563EB;
      box-shadow: 0 10px 26px rgba(15,23,42,0.28);
      font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
      font-size: 12.5px;
      font-weight: 700;
      color: #0F172A;
      pointer-events: none;
      z-index: 999997;
      white-space: nowrap;
    }
    #__demoDragChip .pdf-badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      background: #DC2626;
      color: #FFFFFF;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
  `;
  document.head.appendChild(style);

  const cur = document.createElement('div');
  cur.id = '__demoCursor';
  cur.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <path d="M4 2 L4 19 L8.8 14.8 L12 21 L14.4 19.8 L11.2 13.6 L17.5 13.6 Z"
          fill="#FFFFFF" stroke="#0F172A" stroke-width="1.8" stroke-linejoin="round"/>
  </svg>`;
  document.body.appendChild(cur);

  const chip = document.createElement('div');
  chip.id = '__demoDragChip';
  chip.innerHTML = `<span class="pdf-badge">PDF</span><span id="__demoDragName"></span>`;
  document.body.appendChild(chip);

  window.__setDemoCursor = (x, y) => {
    cur.style.transform = `translate(${x - 3}px, ${y - 2}px)`;
    if (chip.style.display === 'flex') {
      chip.style.transform = `translate(${x + 14}px, ${y + 12}px)`;
    }
  };
  window.__setDragChip = (visible, filename) => {
    chip.style.display = visible ? 'flex' : 'none';
    if (filename) document.getElementById('__demoDragName').textContent = filename;
  };
  window.__setDemoRipple = (x, y, scale, opacity) => {
    let r = document.getElementById('__demoRipple');
    if (opacity <= 0) {
      if (r) r.remove();
      return;
    }
    if (!r) {
      r = document.createElement('div');
      r.id = '__demoRipple';
      r.className = '__demoRipple';
      document.body.appendChild(r);
    }
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
    r.style.transform = `scale(${scale})`;
    r.style.opacity = `${opacity}`;
  };
}
"""

# Offline PDF.js shim for recording authentic PDF Drag & Drop + Review Modal
# using McLogFace's real parseWithProfile(), dragOverlay, and pdfReviewModal.
PDFJS_SHIM_JS = """
() => {
  window.pdfjsLib = {
    getDocument({ data }) {
      const raw = new TextDecoder('utf-8').decode(data);
      const pages = raw.split('===PAGE2===').map(s => s.trim());
      return {
        promise: Promise.resolve({
          numPages: pages.length,
          async getPage(num) {
            const text = pages[num - 1] || '';
            const lines = text.split('\\n');
            return {
              async getTextContent() {
                const items = lines.map((str, idx) => ({
                  str,
                  width: str.length * 6,
                  transform: [1, 0, 0, 1, 40, 760 - idx * 16],
                }));
                return { items };
              },
            };
          },
          async destroy() {},
        }),
      };
    },
  };
}
"""


class DemoRecorder:
    def __init__(self, page, title: str, total_steps: int, captions: bool = False):
        self.page = page
        self.title = title
        self.total_steps = total_steps
        self.captions = captions
        self.caption_text = ""
        self.step_idx = 0
        self.frames: list[tuple[Image.Image, int]] = []
        self.cursor_x = VIEWPORT_W * 0.5
        self.cursor_y = VIEWPORT_H * 0.5

    def set_step(self, step_idx: int, caption: str):
        self.step_idx = step_idx
        self.caption_text = caption

    def _compose_frame(self, raw_png: bytes) -> Image.Image:
        img = Image.open(io.BytesIO(raw_png)).convert("RGB")
        if not self.captions:
            return img

        canvas = Image.new("RGB", (VIEWPORT_W, VIEWPORT_H + CAPTION_H), (20, 47, 82))
        canvas.paste(img, (0, 0))
        draw = ImageDraw.Draw(canvas)

        draw.line([(0, VIEWPORT_H), (VIEWPORT_W, VIEWPORT_H)], fill=(74, 143, 232), width=2)

        badge_text = f"STEP {self.step_idx}/{self.total_steps}" if self.step_idx else self.title.upper()
        bbox = draw.textbbox((0, 0), badge_text, font=FONT_TAG)
        bw = (bbox[2] - bbox[0]) + 18
        bh = 22
        bx = 16
        by = VIEWPORT_H + (CAPTION_H - bh) // 2 + 1
        draw.rounded_rectangle([bx, by, bx + bw, by + bh], radius=11, fill=(74, 143, 232))
        draw.text((bx + 9, by + 4), badge_text, font=FONT_TAG, fill=(255, 255, 255))

        tx = bx + bw + 12
        ty = VIEWPORT_H + 10
        draw.text((tx, ty), self.caption_text, font=FONT_BOLD, fill=(248, 250, 252))

        dot_r = 4
        gap = 14
        start_x = VIEWPORT_W - 20 - (self.total_steps - 1) * gap
        cy = VIEWPORT_H + CAPTION_H // 2 + 1
        for i in range(1, self.total_steps + 1):
            cx = start_x + (i - 1) * gap
            color = (74, 143, 232) if i == self.step_idx else ((148, 184, 230) if i < self.step_idx else (60, 88, 124))
            r = dot_r + 1 if i == self.step_idx else dot_r - 1
            draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)

        return canvas

    def snap(self, duration_ms: int = 100):
        raw = self.page.screenshot(type="png")
        frame = self._compose_frame(raw)
        if self.frames:
            prev_img, prev_dur = self.frames[-1]
            diff = ImageChops.difference(prev_img, frame)
            if diff.getbbox() is None:
                self.frames[-1] = (prev_img, prev_dur + duration_ms)
                return
        self.frames.append((frame, duration_ms))

    def move_to(self, x: float, y: float, steps: int = 7, step_ms: int = 45):
        x0, y0 = self.cursor_x, self.cursor_y
        for i in range(1, steps + 1):
            t = i / steps
            ease = 3 * t * t - 2 * t * t * t
            nx = x0 + (x - x0) * ease
            ny = y0 + (y - y0) * ease
            self.page.evaluate("([x, y]) => window.__setDemoCursor(x, y)", [nx, ny])
            self.page.mouse.move(nx, ny)
            self.snap(step_ms)
        self.cursor_x, self.cursor_y = x, y

    def locator_center(self, locator, dx: float = 0, dy: float = 0):
        locator.scroll_into_view_if_needed()
        box = locator.bounding_box()
        if not box:
            raise RuntimeError(f"Element not visible for locator: {locator}")
        return box["x"] + box["width"] / 2 + dx, box["y"] + box["height"] / 2 + dy

    def move_to_locator(self, locator, steps: int = 7, dx: float = 0, dy: float = 0):
        x, y = self.locator_center(locator, dx=dx, dy=dy)
        self.move_to(x, y, steps=steps)
        return x, y

    def click_locator(self, locator, pause_after: int = 750, dx: float = 0, dy: float = 0, move_steps: int = 7):
        x, y = self.move_to_locator(locator, steps=move_steps, dx=dx, dy=dy)
        self.page.evaluate("([x, y]) => window.__setDemoRipple(x, y, 0.55, 0.95)", [x, y])
        self.snap(65)
        self.page.mouse.click(x, y)
        self.page.evaluate("([x, y]) => window.__setDemoRipple(x, y, 1.25, 0.45)", [x, y])
        self.page.wait_for_timeout(80)
        self.snap(75)
        self.page.evaluate("() => window.__setDemoRipple(0, 0, 1, 0)")
        self.page.wait_for_timeout(120)
        self.snap(pause_after)
        return x, y

    def type_text_animated(self, text: str, char_ms: int = 75):
        for ch in text:
            self.page.keyboard.type(ch)
            self.page.wait_for_timeout(20)
            self.snap(char_ms)

    def save_gif(self, out_path: Path):
        if not self.frames:
            raise RuntimeError("No frames captured!")
        out_path.parent.mkdir(parents=True, exist_ok=True)

        # Shared 255-color palette sampled across the clip; index 255 = delta transparency
        n = len(self.frames)
        sample_indices = sorted(set([0, n - 1] + [int(i * (n - 1) / 11) for i in range(12)]))
        sample_imgs = [self.frames[i][0] for i in sample_indices]
        w, h = sample_imgs[0].size
        sheet = Image.new("RGB", (w, h * len(sample_imgs)))
        for idx, simg in enumerate(sample_imgs):
            sheet.paste(simg, (0, idx * h))

        base_pal_img = sheet.quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        raw_pal = list(base_pal_img.getpalette()[: 255 * 3])
        if len(raw_pal) < 255 * 3:
            raw_pal.extend([0] * (255 * 3 - len(raw_pal)))
        raw_pal.extend([255, 0, 255])

        palette_img = Image.new("P", (1, 1))
        palette_img.putpalette(raw_pal)

        quantized = []
        durations = []
        prev_q = None
        transparent_bg = Image.new("P", (w, h), 255)
        transparent_bg.putpalette(raw_pal)

        for frame_img, dur in self.frames:
            q = frame_img.quantize(palette=palette_img, dither=Image.Dither.NONE)
            pixels = q.get_flattened_data() if hasattr(q, "get_flattened_data") else q.getdata()
            if 255 in pixels:
                q = q.point(lambda p: 0 if p == 255 else p)
                q.putpalette(raw_pal)

            if prev_q is None:
                delta = q
            else:
                diff = ImageChops.difference(q, prev_q)
                if diff.getbbox() is None:
                    durations[-1] += max(40, int(dur))
                    continue
                changed_mask = diff.point(lambda p: 255 if p != 0 else 0, mode="1")
                delta = Image.composite(q, transparent_bg, changed_mask)
                delta.putpalette(raw_pal)

            quantized.append(delta)
            durations.append(max(40, int(dur)))
            prev_q = q

        quantized[0].save(
            out_path,
            save_all=True,
            append_images=quantized[1:],
            duration=durations,
            loop=0,
            optimize=True,
            disposal=1,
            transparency=255,
        )
        size_kb = out_path.stat().st_size / 1024
        total_sec = sum(durations) / 1000.0
        print(f"  ✓ {out_path.name}: {len(quantized)} frames, {total_sec:.1f}s, {size_kb:.1f} KB")


# ---------------------------------------------------------------------------
# Page factory
# ---------------------------------------------------------------------------
def open_demo_page(browser, url: str):
    context = browser.new_context(viewport={"width": VIEWPORT_W, "height": VIEWPORT_H})
    page = context.new_page()

    def handle_route(route):
        req_url = route.request.url
        if req_url.startswith("http://127.0.0.1"):
            route.continue_()
        else:
            route.abort()

    page.route("**/*", handle_route)
    page.goto(url, wait_until="domcontentloaded")
    page.wait_for_selector("#tableContainer tbody tr", timeout=10000)
    page.evaluate(CURSOR_INIT_JS)
    page.wait_for_timeout(200)
    return context, page


# ---------------------------------------------------------------------------
# 8 Feature Scenarios
# ---------------------------------------------------------------------------

def record_filtering_and_status(browser, url: str, captions: bool):
    """01. Status chips, Open Only, Excel column checkbox filter, RFIs tab, Dark mode."""
    ctx, page = open_demo_page(browser, url)
    rec = DemoRecorder(page, "Filtering & Views", total_steps=5, captions=captions)

    rec.set_step(1, "Click 'Open Only' to hide completed items")
    rec.snap(1050)
    rec.click_locator(page.locator("#openOnlyBtn"), pause_after=1050)

    rec.set_step(2, "Toggle individual status chips to focus on urgent deadlines")
    rec.click_locator(page.locator('.status-chip[data-kpi="progress"]'), pause_after=400, move_steps=5)
    rec.click_locator(page.locator('.status-chip[data-kpi="open"]'), pause_after=1100, move_steps=5)

    rec.set_step(3, "Restore 'All' and apply Excel checkbox filter on Discipline (MEP & STRUCT)")
    rec.click_locator(page.locator('.status-chip[data-kpi="total"]'), pause_after=600, move_steps=6)
    rec.click_locator(page.locator('button.col-filter-btn[data-filter-col="discipline"]'), pause_after=650, move_steps=6)
    rec.click_locator(page.locator('#cfValueList input[type="checkbox"]').first, pause_after=250, move_steps=5)
    mep_cb = page.locator('#cfValueList label.cf-item', has_text="MEP").locator('input[type="checkbox"]')
    struct_cb = page.locator('#cfValueList label.cf-item', has_text="STRUCT").locator('input[type="checkbox"]')
    rec.click_locator(mep_cb, pause_after=250, move_steps=4)
    rec.click_locator(struct_cb, pause_after=300, move_steps=4)
    rec.click_locator(page.locator("#cfApplyBtn"), pause_after=1150, move_steps=5)

    rec.set_step(4, "Clear filters and switch to RFIs tab")
    rec.click_locator(page.locator("#clearFiltersBtn"), pause_after=650, move_steps=6)
    rec.click_locator(page.locator("#tabRfis"), pause_after=1150, move_steps=6)

    rec.set_step(5, "Toggle Light and Dark mode per device")
    rec.click_locator(page.locator('#themeModeGroup button[data-theme-choice="dark"]'), pause_after=1350, move_steps=7)
    rec.click_locator(page.locator('#themeModeGroup button[data-theme-choice="light"]'), pause_after=850, move_steps=5)

    rec.save_gif(OUT_DIR / "01-filtering-and-status.gif")
    ctx.close()


def record_pdf_drag_drop_review(browser, url: str, captions: bool):
    """02. Drag & drop a PDF cover sheet onto the window -> side-by-side Review Modal -> Add to Log."""
    ctx, page = open_demo_page(browser, url)
    page.evaluate(PDFJS_SHIM_JS)
    rec = DemoRecorder(page, "PDF Drag & Drop", total_steps=4, captions=captions)

    filename = "265100-003-000_Architectural_Lighting_Submittal.pdf"
    pdf_text = (
        "SUBMITTAL TRANSMITTAL COVER SHEET\n"
        "Project: Harborview Civic Pavilion (#2026-0412)\n"
        "From: Pacific Electrical Contractors LLC\n"
        "To: Harborview Design Team (CA)\n"
        "Submittal #: 265100-003-000\n"
        "Spec Section: 26 51 00 - Interior Architectural Lighting\n"
        "Revision: 000\n"
        "Description: Linear Pendant & Recessed Cove LED Luminaires - Cut Sheets & Photometrics\n"
        "Date Received: 12/23/2026\n"
        "Action Requested: Review for conformance with Lighting Schedule Sheet E6.01\n"
        "===PAGE2===\n"
        "FIXTURE SCHEDULE SUMMARY\n"
        "Type A1: 4ft Suspended Linear Direct/Indirect LED, 3000K, 90+ CRI, 0-10V Dimming\n"
        "Type C2: Continuous Asymmetric Wall-Wash Cove Extrusion, Lobby & Auditorium"
    )

    rec.set_step(1, "Drag a PDF from Explorer onto anywhere in the McLogFace window")
    rec.snap(900)

    # Show realistic floating PDF file chip gliding in from top-right + blue dashed drop overlay
    rec.cursor_x, rec.cursor_y = VIEWPORT_W - 60, 120
    page.evaluate("([fn]) => window.__setDragChip(true, fn)", [filename])
    page.evaluate("() => document.getElementById('dragOverlay').classList.add('visible')")
    rec.move_to(VIEWPORT_W * 0.44, VIEWPORT_H * 0.48, steps=9, step_ms=55)
    rec.snap(550)

    # Drop the PDF via real DataTransfer drop event -> triggers handlePdfFiles -> Review Modal
    page.evaluate("() => window.__setDragChip(false)")
    page.evaluate(
        """([fn, text]) => {
          document.getElementById('dragOverlay').classList.remove('visible');
          const dt = new DataTransfer();
          const file = new File([text], fn, { type: 'application/pdf' });
          dt.items.add(file);
          const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
          window.dispatchEvent(ev);
        }""",
        [filename, pdf_text],
    )
    page.wait_for_selector("#pdfReviewModal.open", timeout=8000)
    page.wait_for_timeout(180)

    rec.set_step(2, "Review extracted fields side-by-side against Page 1 & 2 raw PDF text")
    rec.snap(1550)

    rec.set_step(3, "Fill any missing field (e.g., Due Date) and click 'Add to Log'")
    due_input = page.locator("#revField_dueDate")
    rec.click_locator(due_input, pause_after=250, move_steps=7)
    due_input.fill("")
    rec.type_text_animated("01/06/2027", char_ms=70)
    page.wait_for_timeout(150)
    rec.snap(650)

    rec.click_locator(page.locator("#pdfReviewAddBtn"), pause_after=1100, move_steps=7)

    rec.set_step(4, "Row added automatically with inferred Discipline (LTG), Days Left & Undo toast")
    page.evaluate("""() => {
      const wrap = document.getElementById('tableContainer');
      if (wrap) wrap.scrollTop = wrap.scrollHeight;
    }""")
    page.wait_for_timeout(150)
    rec.snap(1650)

    rec.save_gif(OUT_DIR / "02-pdf-drag-drop-review.gif")
    ctx.close()


def record_csv_paste_import(browser, url: str, captions: bool):
    """03. Import existing Excel / Procore log via CSV/TSV paste with auto column mapping."""
    ctx, page = open_demo_page(browser, url)
    rec = DemoRecorder(page, "Excel / CSV Import", total_steps=4, captions=captions)

    rec.set_step(1, "Open 'Import PDF' -> 'Import CSV / Excel...'")
    rec.snap(850)
    rec.click_locator(page.locator("#importPdfBtn"), pause_after=600, move_steps=7)
    rec.click_locator(page.locator("#openCsvImportBtn"), pause_after=750, move_steps=5)

    rec.set_step(2, "Paste rows copied directly from Excel, Procore, or Google Sheets")
    paste_box = page.locator("#csvPasteArea")
    rec.click_locator(paste_box, pause_after=300, move_steps=6)

    sample_tsv = (
        "Submittal #\tSpec Section\tRev\tDescription\tDiscipline\tDue Date\n"
        "075423-001-000\t07 54 23\t000\tTPO Membrane Roofing System & Tapered Insulation\tARCH\t01/08/2027\n"
        "262416-002-000\t26 24 16\t000\tMain Distribution Panelboards & Breaker Coordination\tMEP\t01/05/2027\n"
        "033000-005-000\t03 30 00\t000\tCast-in-Place Concrete Mix Designs (5000 PSI)\tSTRUCT\t01/12/2027"
    )
    paste_box.fill(sample_tsv)
    paste_box.dispatch_event("input")
    page.wait_for_timeout(200)
    rec.snap(1350)

    rec.set_step(3, "Review auto-detected column mappings & duplicate skip, then click 'Import Rows'")
    rec.move_to_locator(page.locator("#csvMappingGrid"), steps=5)
    rec.snap(700)
    rec.click_locator(page.locator("#runCsvImportBtn"), pause_after=1350, move_steps=6)

    rec.set_step(4, "New rows added (duplicate ID skipped automatically) + 1-click Undo")
    page.evaluate("""() => {
      const wrap = document.getElementById('tableContainer');
      if (wrap) wrap.scrollTop = wrap.scrollHeight;
    }""")
    page.wait_for_timeout(150)
    rec.snap(1600)

    rec.save_gif(OUT_DIR / "03-csv-paste-import.gif")
    ctx.close()


def record_quick_dates_and_bulk(browser, url: str, captions: bool):
    """04. Quick date shortcut ('t' -> auto-complete), multi-cell bulk edit, and 1-click Undo."""
    ctx, page = open_demo_page(browser, url)
    rec = DemoRecorder(page, "Quick Dates & Bulk Edit", total_steps=4, captions=captions)

    rec.set_step(1, "Press 't' + Enter in 'Returned to CM' to stamp today & auto-mark Complete")
    rec.snap(1000)

    ret_cell = page.locator('tbody td[data-row-id="sub-demo-04"][data-col-key="returnedToCm"]')
    ret_input = ret_cell.locator("input")
    rec.click_locator(ret_input, pause_after=350, move_steps=7)
    rec.type_text_animated("t", char_ms=260)
    rec.snap(320)
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    rec.snap(1400)

    page.evaluate("() => { const w = document.getElementById('tableContainer'); if (w) w.scrollLeft = 0; }")
    page.wait_for_timeout(120)

    rec.set_step(2, "Drag across multiple cells to open the Floating Bulk Action Bar")
    c1 = page.locator('tbody td[data-row-id="sub-demo-01"][data-col-key="workStage"]')
    c3 = page.locator('tbody td[data-row-id="sub-demo-03"][data-col-key="workStage"]')
    x1, y1 = rec.locator_center(c1, dx=-35)
    x3, y3 = rec.locator_center(c3, dx=-35)
    rec.move_to(x1, y1, steps=7)
    page.mouse.down()
    rec.snap(110)
    rec.move_to(x3, y3, steps=7, step_ms=55)
    page.mouse.up()
    page.wait_for_timeout(180)
    rec.snap(1050)

    rec.set_step(3, "Update all selected cells at once via the inline Bulk Action Bar")
    bulk_sel = page.locator("#bulkInlineEditor select")
    rec.click_locator(bulk_sel, pause_after=250, move_steps=6)
    bulk_sel.select_option("Ready to Return")
    page.wait_for_timeout(120)
    rec.snap(450)
    apply_btn = page.locator("#bulkInlineEditor button", has_text="Apply")
    rec.click_locator(apply_btn, pause_after=1200, move_steps=5)

    rec.set_step(4, "Click Undo (Ctrl+Z) to revert any bulk edit cleanly")
    rec.click_locator(page.locator("#undoBtn"), pause_after=1350, move_steps=7)

    rec.save_gif(OUT_DIR / "04-quick-dates-and-bulk-edit.gif")
    ctx.close()


def record_columns_and_autofit(browser, url: str, captions: bool):
    """05. Show/hide columns via Columns menu, Auto-Fit widths, and Reset/Show All."""
    ctx, page = open_demo_page(browser, url)
    rec = DemoRecorder(page, "Columns & Auto-Fit", total_steps=4, captions=captions)

    rec.set_step(1, "Click 'Columns' to toggle visible table columns")
    rec.snap(950)
    rec.click_locator(page.locator("#columnsMenuBtn"), pause_after=700, move_steps=7)

    rec.set_step(2, "Hide unneeded columns (e.g., Spec Section & Rev) for a cleaner view")
    spec_cb = page.locator('#columnsCheckboxList input[data-col-vis="specSection"]')
    rev_cb = page.locator('#columnsCheckboxList input[data-col-vis="rev"]')
    rec.click_locator(spec_cb, pause_after=350, move_steps=5)
    rec.click_locator(rev_cb, pause_after=550, move_steps=4)

    rec.set_step(3, "Click 'Auto-Fit' to size single-line columns snugly around their data")
    rec.click_locator(page.locator("#columnsAutoFitBtn"), pause_after=950, move_steps=5)
    # Close popover cleanly so the full auto-fitted table is clearly visible
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    rec.snap(1350)
    # Let the Auto-Fit toast clear before reopening Columns so it doesn't overlap the footer buttons
    page.evaluate("() => document.getElementById('toast')?.classList.remove('show')")
    page.wait_for_timeout(120)

    rec.set_step(4, "Re-open 'Columns' anytime to click 'Show All' and 'Reset Widths'")
    rec.click_locator(page.locator("#columnsMenuBtn"), pause_after=450, move_steps=6)
    rec.click_locator(page.locator("#columnsShowAllBtn"), pause_after=450, move_steps=5)
    rec.click_locator(page.locator("#columnsResetWidthsBtn"), pause_after=950, move_steps=4)

    rec.save_gif(OUT_DIR / "05-columns-and-autofit.gif")
    ctx.close()


def record_cards_and_resubmit(browser, url: str, captions: bool):
    """06. Switch to Cards View, inline meeting edit, filter revision chain, 1-Click Resubmit."""
    ctx, page = open_demo_page(browser, url)
    rec = DemoRecorder(page, "Cards & Revision Chains", total_steps=4, captions=captions)

    rec.set_step(1, "Switch from Table to meeting-ready Data Cards")
    rec.snap(900)
    rec.click_locator(page.locator('#viewModeToggle button[data-view="cards"]'), pause_after=1200, move_steps=7)

    rec.set_step(2, "Update Work Stage directly on a card during OAC meetings")
    first_card = page.locator("#cardsContainer .data-card").first
    stage_select = first_card.locator('select[data-card-field="workStage"]')
    rec.click_locator(stage_select, pause_after=250, move_steps=6)
    stage_select.select_option("Ready to Return")
    page.wait_for_timeout(150)
    rec.snap(1100)

    rec.set_step(3, "Click a '2 revs' chain badge to filter to every revision of that submittal")
    rev_badge = page.locator('#cardsContainer button.rev-chain-badge').first
    rec.click_locator(rev_badge, pause_after=1400, move_steps=7)

    rec.set_step(4, "Click 'Resubmit' to auto-increment Rev & close the prior revision")
    resubmit_btn = page.locator('#cardsContainer .data-card button[data-action="resubmit"]').last
    rec.click_locator(resubmit_btn, pause_after=600, move_steps=7)
    page.locator('#cardsContainer .data-card').last.scroll_into_view_if_needed()
    page.wait_for_timeout(180)
    rec.snap(1650)

    rec.save_gif(OUT_DIR / "06-cards-view-and-resubmit.gif")
    ctx.close()


def record_metrics_bottleneck(browser, url: str, captions: bool):
    """07. Turnaround & Bottleneck Metrics modal + click-a-bar to filter live log + Export."""
    ctx, page = open_demo_page(browser, url)
    rec = DemoRecorder(page, "Turnaround Metrics", total_steps=3, captions=captions)

    rec.set_step(1, "Click 'Metrics' to inspect turnaround days, on-time rate & bottlenecks")
    rec.snap(900)
    rec.click_locator(page.locator("#metricsBtn"), pause_after=1550, move_steps=7)

    rec.set_step(2, "Click any bottleneck bar ('Consultant') to filter the live log")
    bar_btn = page.locator('#metricsModalBody button[data-metric-col="ballInCourt"][data-metric-val="Consultant"]')
    rec.move_to_locator(bar_btn, steps=8)
    rec.snap(600)
    rec.click_locator(bar_btn, pause_after=1450, move_steps=2)

    rec.set_step(3, "Click 'Export' to send the filtered consultant list as PDF or Excel")
    rec.click_locator(page.locator("#exportBtn"), pause_after=1550, move_steps=7)

    rec.save_gif(OUT_DIR / "07-metrics-and-export.gif")
    ctx.close()


def record_settings_color_palette(browser, url: str, captions: bool):
    """08. Settings modal: Classic Rows toggle, 20-color Auto-Generate Palette, Dropdown Lists tab."""
    ctx, page = open_demo_page(browser, url)
    rec = DemoRecorder(page, "Settings & Color Palette", total_steps=4, captions=captions)

    rec.set_step(1, "Open 'Settings' to customize row shading, brand colors & dropdown lists")
    rec.snap(900)
    rec.click_locator(page.locator("#settingsBtn"), pause_after=950, move_steps=7)

    rec.set_step(2, "Switch between Clean View and Classic Rows shading")
    rec.click_locator(page.locator('#rowStyleGroup button[data-row-style="classic"]'), pause_after=850, move_steps=6)

    rec.set_step(3, "Enter a Primary Accent hex color and click 'Auto-Generate Palette'")
    hex_input = page.locator("#primaryGenHex")
    rec.click_locator(hex_input, pause_after=250, move_steps=6)
    hex_input.select_text()
    rec.type_text_animated("#0D9488", char_ms=85)
    rec.snap(350)
    rec.click_locator(page.locator("#generatePaletteBtn"), pause_after=1200, move_steps=5)

    # Briefly close Settings so the viewer sees the newly branded live workspace!
    rec.click_locator(page.locator("#closeSettingsBtn"), pause_after=1350, move_steps=6)

    rec.set_step(4, "Customize project Disciplines, Work Stages & Dispositions in Dropdown Lists")
    rec.click_locator(page.locator("#settingsBtn"), pause_after=450, move_steps=6)
    rec.click_locator(page.locator('.settings-tab-btn[data-settings-tab="lists"]'), pause_after=1450, move_steps=6)

    rec.save_gif(OUT_DIR / "08-settings-color-palette.gif")
    ctx.close()


SCENARIOS = {
    "filtering": record_filtering_and_status,
    "pdf": record_pdf_drag_drop_review,
    "csv": record_csv_paste_import,
    "bulk": record_quick_dates_and_bulk,
    "columns": record_columns_and_autofit,
    "cards": record_cards_and_resubmit,
    "metrics": record_metrics_bottleneck,
    "settings": record_settings_color_palette,
}


def main():
    parser = argparse.ArgumentParser(description="Record animated GIFs of McLogFace features.")
    parser.add_argument("--only", help="Comma-separated scenario keys: " + ",".join(SCENARIOS))
    parser.add_argument("--captions", action="store_true", help="Include bottom step caption bar (off by default)")
    args = parser.parse_args()

    selected = list(SCENARIOS.keys())
    if args.only:
        selected = [k.strip() for k in args.only.split(",") if k.strip()]
        unknown = [k for k in selected if k not in SCENARIOS]
        if unknown:
            raise SystemExit(f"Unknown scenario(s): {unknown}. Valid: {list(SCENARIOS)}")

    server, port = start_static_server(ROOT)
    url = f"http://127.0.0.1:{port}/index.html"
    print(f"Serving {ROOT} at {url}")
    print(f"Recording {len(selected)} captionless animated GIF(s) into {OUT_DIR.relative_to(ROOT)}/ ...")

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME_BIN, headless=True)
            for key in selected:
                print(f"→ Recording '{key}'...")
                SCENARIOS[key](browser, url, captions=args.captions)
            browser.close()
    finally:
        server.shutdown()

    print("Done!")


if __name__ == "__main__":
    main()
