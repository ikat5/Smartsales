# DESIGN: the final design decisions

> **Superseded on 21 Dec 2026 by [`SALESGATE.md`](SALESGATE.md) ([ADR-0001](../adr/0001-salesgate-dual-theme-replaces-brand-blue.md)).** Sections 1, 2, 4 and 5 below are history. Section 3's usability rules still bind, and SALESGATE.md section 11 restates them.

The source of truth for the UI overhaul. `DESIGN_SYSTEM.md` is the brief with the starting values; where the two differ, this file wins. Written in Phase 0 on 20 Dec 2026 against `main` at `6bd2808`. Later sessions add rules at the end (section 7), each with its reason.

---

## 1. Point of view

**The plan, in plain sight.** Every screen shows the answer first, the status second, the detail third. One signature moment (the isometric journey on the home page) and quiet precision everywhere else. The full brief is `DESIGN_SYSTEM.md` sections 1 and 5; those rules apply unchanged.

## 2. Final tokens

Checked against the code: the brand values below are identical to the `teal-*` remap in `frontend/src/app/globals.css`, so `teal-*` and `brand-*` draw the same colour and pages can move over one PR at a time. `teal-*` stays.

```css
@theme {
  --font-sans: var(--font-inter), var(--font-bengali), ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;

  --color-brand-50: #eef3ff;  --color-brand-100: #dce6fe; --color-brand-200: #b9cdfd;
  --color-brand-300: #8eaefa; --color-brand-400: #5f8af2; --color-brand-500: #3c6ee9;
  --color-brand-600: #2f5fdc; --color-brand-700: #1d4ed8; --color-brand-800: #0b2a9c;
  --color-brand-900: #061a78; --color-brand-950: #020a3f;

  --color-marigold-300: #fde047; --color-marigold-400: #facc15;

  --color-good-50: #ecfdf5;    --color-good-700: #047857;
  --color-watch-50: #fffbeb;   --color-watch-700: #b45309;
  --color-problem-50: #fef2f2; --color-problem-700: #b91c1c; --color-problem-600: #dc2626;
  --color-info-50: #f0f9ff;    --color-info-700: #0369a1;

  --color-page: #f4f6fb;  /* already the body background in layout.tsx (bg-[#f4f6fb]) */
  --color-line: #e2e8f0;

  --shadow-card: 0 1px 2px rgb(15 23 42 / 0.06), 0 2px 8px rgb(15 23 42 / 0.04);
  --shadow-raised: 0 1px 2px rgb(15 23 42 / 0.08), 0 8px 24px rgb(15 23 42 / 0.08);
  --shadow-overlay: 0 12px 40px rgb(2 10 63 / 0.18);

  --radius-card: 1rem;
  --radius-control: 0.5rem;

  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
}
```

Type ramp, spacing, focus ring and text-colour rules: `DESIGN_SYSTEM.md` sections 2 and 3, unchanged. Motion budget: `DESIGN_SYSTEM.md` section 7, unchanged. Component map: `DESIGN_SYSTEM.md` section 4, unchanged.

## 3. Decisions Phase 0 added or changed

Each comes from the before screenshots (`.design/shots/before/`, local only) or from reading the code.

1. **Bengali digits stay static.** In Bangla, SR and dealer pages print Bengali digits (`৳১,৬২৪` in the dealer inbox). NumberFlow cannot animate them, so in Bangla those figures are plain text. NumberFlow is used only where digits are Latin: management pages, and SR and dealer pages in English.
2. **A readable date next to every native date input.** The native picker shows the browser's locale format (`12/21/2026` in an English browser), which a Sylhet user may read as a different day. Keep `<input type="date">` (tests and phone pickers need it) and show the chosen day in words next to it ("Sun 21 Dec", "রবি ২১ ডিসেম্বর").
3. **The management dashboard must show the ERP.** The Kohinoor demo company has production, stock, dealer, order and field data but no sales history, so `/company` today says "Upload your products, shops and sales to get started" and shows nothing of the factory, trade or field. UI-5 answers "what needs attention today" from existing endpoints (frontend only, no new API) and keeps the upload step for companies without sales data.
4. **The dealer print sheet is for paper only.** `/dealer` renders every printable order sheet on screen above the order cards, so each order shows twice and the page is about 4,700 px long at 360 px. UI-7 shows the cards on screen and the sheets only when printing.
5. **Nothing is hidden until scroll.** At 360 px a full-page capture of `/` is mostly blank, because every section waits for an IntersectionObserver. UI-3 removes `data-reveal`, which also fixes print, screen readers and crawlers.
6. **SR home puts the action in the thumb zone.** `/sr` shows the market name and two buttons at the top of an empty screen, with no check-in state. UI-6 shows the day's state (checked in or not, at which time), and moves the main action into a sticky bottom bar.
7. **Status always carries a word.** For example, production shows wastage 20.9 % (above the 15 % threshold) in amber with no word. Every status in UI-2 onwards goes through `StatusPill` (icon, word, colour), and thresholds come from the API's configured values, never typed into the UI.

## 4. How this repo runs the playbook (tools that are not installed)

The pack assumes agent-browser, the emilkowalski, juliobsz and cook skills, and the inspo MCP server. They are not installed in this environment (checked 20 Dec 2026). Each PR says which substitute it used.

| Playbook item | Used here |
| --- | --- |
| `agent-browser` screenshots, viewport, geolocation | Playwright from `frontend/node_modules` (`.design/shoot.mjs`, local only): every route per role at 360, 768 and 1440 px, geolocation granted for SR pages |
| `agent-browser vitals` and `a11y` | Chrome DevTools MCP: Lighthouse (performance, accessibility) and performance traces |
| inspo `recommend` and `search_screens` (R03 to R06, R12 onwards) | Not available. Tickets reference R01, R02, R07 to R11 and the rules in `DESIGN_SYSTEM.md` |
| `/jury` on `/` and `/signin` | Lighthouse scores, reported as Lighthouse, not as a jury score |
| `/emil:*` skills | Their rules are already written into `DESIGN_SYSTEM.md` sections 2, 6 and 7 and `REFERENCES.md` section 1; each PR checks them by hand |
| Cook `side-by-side.mjs` | `ffmpeg -filter_complex hstack` on before and after |
| Fresh-context critic | Unchanged: a subagent that gets only the screenshots, the rubric and the critic brief |

Screens for signed-in pages come from a local stack: the API on a scratch copy of the database with the Kohinoor demo company (`python -m simulator.erp.kohinoor`) and a production build of the frontend. That company has no sales history, so the analysis pages (Forecast, Hotspots, Distribution, Targets, Routes, Shop stock) show their "not analysed yet" state; their loaded state needs a company with analysis results.

## 5. Who builds and merges

UI tickets carry the label `azm1ne-claude` (the main session builds them). The main session opens each PR with green CI and a fresh-context code review and does not merge it; the project owner merges. The single-owner files (`Shell.tsx`, `lib/nav.ts`, `AlertBell.tsx`, `ReportPage.tsx`, `lib/i18n.ts`) are owned by this same session, so their OK is recorded on the `[UI]` issue when the PR that changes them opens.

## 6. Baseline

- `bash docs/design/slop-scan.sh` on `6bd2808`: 85 hits (eyebrow labels 12, text under 12 px 16, gradient text 3, violet gradient 1, decorative loops 13, reveal-on-scroll 21, 3D tilt 3, ungated hover transforms 5, em dashes 9, typed symbols 2).
- Before screenshots: 39 routes × 3 widths = 117, in `.design/shots/before/` (gitignored).

## 7. Rules learned

(Added by later sessions: one line per rule, with its reason.)
