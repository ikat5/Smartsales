# SALESGATE: the design spec for the frontend rework

The single source of truth for the Salesgate rework (umbrella issue `[SG]`, tickets `SG-1` to `SG-23`). Every `SG` ticket points at sections of this file. Where this file and `DESIGN.md` disagree, this file wins (ADR-0001). Written on 21 Dec 2026 against `main` at `e0950d3`.

Sources, in order of authority:

1. The decisions in this file (agreed with the project owner on 21 Dec 2026).
2. The master prompt `new_frontend_promt.md` (the "Salesgate" brief: dual theme, motion law, NumberFlow, `⌘K`, drawers, Sonner, showpieces, anti-slop bans).
3. Two visual references: the "tab" landing page screenshot (**colour tone**) and DigitalOcean on inspo (`https://inspomcp.dev/sites/digitalocean-com`, **structure and rhythm**).

---

## 1. Point of view

**Colour from tab, structure from DigitalOcean, rules from the prompt.**

- **tab** gives the tone: a deep, saturated navy field, off-white type, one hot-pink action, cool greys. Flat colour, no gradients.
- **DigitalOcean** gives the structure. Its marketing pages (landing, pricing, sign-up) are dark: a dot grid with a mono ruler on the right edge, stat strips of big numbers in quiet cards, and pill buttons. Its docs and changelog pages are light: an icon sidebar, hairline cards with 16 px corners, a search field, generous white space.
- **The prompt** gives the system: two first-class themes, Emil Kowalski's motion law, NumberFlow on every figure, a `⌘K` command palette, drawers that make the page recede, Sonner toasts, a few showpieces, and a strict list of bans (section 10).

The product stays what it is: the Kohinoor FMCG distribution ERP (factory, company stock, dealers, liftings, SR field visits, markets, hotspots, routes) for five roles, Bangla first on SR and dealer pages. Only the look, the motion and the name change. No business logic, API or data changes.

## 2. The prompt's pieces on our real data

The prompt was written for a generic CRM (deals, MRR, leads, closed-won). We keep every visual piece and bind it to data the API already serves. **No invented CRM data, no new endpoint.**

| Prompt piece | Salesgate on our data | Where | Data source (existing) |
| --- | --- | --- | --- |
| Revenue velocity hero, crosshair scrub, `7D / 30D / 90D` | Sales per day, scrub updates the figure | `/company` | `GET /trade/reports/daily-trade?date_from&date_to` (column `sales`) |
| "The Salesgate" Animated Beam | Factory → company stock → dealers → markets, packets flowing left to right; a node click opens its page | `/company` | counts from `/trade/supply-map`, `/trade/dealers`, `/field/markets` |
| Secondary KPI tiles with sparklines | The existing dashboard KPIs (`lib/dashboard.ts kpis`) with a sparkline of the last 7 days where a daily series exists | `/company` | same endpoints `AttentionToday` already calls |
| Animated List activity ticker | The newest alerts (check-ins, breaches, low stock) sliding in | `/company` | `GET /alerts?limit=20` |
| Border Beam (exactly one) | The first "needs attention today" item | `/company` | `lib/dashboard.ts attention()` |
| Deal pipeline board ↔ precision table | Dealer orders by status (`placed`, `part_delivered`, `delivered`, `cancelled`), board and table with a morph | `/dealer` | `GET /trade/dealer/orders` (already loaded by the page) |
| Deal drawer with Tracing Beam timeline | One order's drawer: placed → delivered timeline, lines, totals, the existing delivery form | `/dealer` | the order from the same list |
| Stage progression + Sonner + NumberFlow recalculation | Submitting the existing delivery form shows a promise toast; the status pill moves and the totals roll | `/dealer` | the existing delivery submit (`POST /trade/dealer/orders/{id}/deliver`) |
| Hero with phone and floating cards (tab) | A real SR screen in a phone frame with floating cards | `/` | screenshots made by the QA harness (section 13), both themes |
| DigitalOcean wireframe terrain | A wireframe mesh of the H3 grid the hotspot engine uses, over Sylhet Division | `/` | `h3-js` (installed), resolution 6 over the division's bounding box |

## 3. Brand

- **Name:** "Salesgate" everywhere a user reads it (page title, metadata, wordmark, i18n strings in English and Bangla, `aria-label`s, footer). The repository, backend, API, database, demo e-mails and the `smartsales.*` localStorage keys keep their names: renaming them would break saved choices and deployed URLs for no user benefit.
- **Wordmark:** "Salesgate" in Plus Jakarta Sans 800, tracking −0.03em. The same Latin word on Bangla pages.
- **Mark:** a geometric gate/aperture. Two upright pillars and a lintel built from three rounded rectangles, the opening a 1:1.6 portal. One SVG `viewBox="0 0 32 32"`, `fill="currentColor"`, no colour of its own. On hover (pointer devices only) the two pillars slide 1.5 px apart in 180 ms (`--ease-out`), as if the gate opens. Static under reduced motion.
- **Favicon:** the mark in navy on `#F6F8FB` (`app/icon.svg`).
- **Theme colour** (browser UI): `#0C193B` for dark, `#F6F8FB` for light (`viewport.themeColor` with `media`).

## 4. Themes

| Rule | Value |
| --- | --- |
| Themes | `dark` and `light`, plus `system` (follows the OS) |
| Storage | `localStorage["salesgate-theme"]` = `"dark"`, `"light"` or `"system"`; absent means "not chosen" |
| Default when not chosen | `dark`, except routes under `/sr` and `/dealer`, which start `light` (phones outdoors in Sylhet sun) |
| Mechanism | the class `dark` on `<html>` plus `style.colorScheme`; Tailwind variant `@custom-variant dark (&:where(.dark, .dark *));` |
| First paint | an inline script in `<head>` sets the class before paint: no flash on reload, no hydration warning (`<html suppressHydrationWarning>`) |
| Toggle points | a toggle button in every shell header and on `/` and `/signin`; "Switch to light/dark theme" in `⌘K`; shortcut `Ctrl+Shift+L` / `⌘⇧L` (ignored while typing in a field) |
| Switch animation | View Transitions API: a circular `clip-path` wipe from the toggle's centre, 400 ms, `cubic-bezier(0.32, 0.72, 0, 1)`. Instant swap when unsupported or with `prefers-reduced-motion: reduce` |
| Toasts | Sonner `theme` follows the resolved theme |

## 5. Tokens

### 5.1 Semantic tokens (new code uses these)

Contrast is measured (WCAG 2.x). Body text needs 4.5, large text and non-text 3.0.

| Token (Tailwind name) | Light | Dark | Use |
| --- | --- | --- | --- |
| `canvas` | `#F6F8FB` | `#0C193B` | page background |
| `surface` | `#FFFFFF` | `#111E40` | cards, tables, sidebar |
| `raised` | `#FFFFFF` | `#1A274D` | popovers, menus, command palette, drawers |
| `subtle` | `#EEF0F5` | `#16254A` | hover rows, table heads, tracks, segmented control well |
| `grid` | `rgb(12 25 59 / 0.07)` | `rgb(255 255 255 / 0.06)` | the dot grid and hairline grid on the canvas |
| `hairline` | `#E3E6EE` | `#253458` | borders, dividers |
| `hairline-strong` | `#C9CDD9` | `#34436B` | hover borders, input borders |
| `ink` | `#0C193B` (17.2 on surface) | `#F6F8FB` (15.4) | primary text |
| `ink-2` | `#4B5270` (7.7) | `#B5B6C1` (8.1) | secondary text |
| `ink-3` | `#666B7E` (5.3) | `#9CA1B5` (6.4) | muted text, labels |
| `action` | `#D81B60` | `#FF3C88` | the one main action per view (section 10) |
| `action-hover` | `#C2185B` | `#FF5C9C` | its hover |
| `on-action` | `#FFFFFF` (5.0) | `#0C193B` (5.1) | text on `action` |
| `ring` | `#2E3D74` | `#95A4D2` | focus ring |

The sampled tab muted grey `#6F7486` measures 3.7 on the dark canvas, so dark `ink-3` is lifted to `#9CA1B5`. White on `#FF3C88` measures 3.4, so dark-theme action text is navy.

### 5.2 Palette remap (how 62 existing files get both themes without being opened)

Tailwind v4 compiles `bg-slate-50` to `background-color: var(--color-slate-50)` (checked in the built CSS). Redefining these variables in `:root` (light) and `.dark` (dark) re-themes every existing class. **Light values below replace today's blue palette with the tab tone; dark values invert the scale onto navy.** `white` means "surface" in both themes (a dark card is `bg-white` in markup and navy on screen).

| Variable | Light | Dark |
| --- | --- | --- |
| `--color-white` | `#FFFFFF` | `#111E40` |
| `--color-page` | `#F6F8FB` | `#0C193B` |
| `--color-line` | `#E3E6EE` | `#253458` |
| `--color-slate-50` / `100` / `200` / `300` | `#F6F8FB` / `#EEF0F5` / `#E3E6EE` / `#C9CDD9` | `#16254A` / `#1A274D` / `#253458` / `#34436B` |
| `--color-slate-400` / `500` / `600` / `700` | `#9A9FB2` / `#666B7E` / `#4B5270` / `#363D5A` | `#6C7697` / `#9CA1B5` / `#B5B6C1` / `#CDD0DA` |
| `--color-slate-800` / `900` / `950` | `#1F2747` / `#0C193B` / `#070F26` | `#E2E4EB` / `#F6F8FB` / `#FFFFFF` |
| `--color-brand-50` … `950` and `--color-teal-50` … `950` (same values) | `#EEF1F8` `#DDE3F1` `#BCC6E2` `#8F9CC6` `#6574A8` `#45558C` `#2E3D74` `#1F2D5E` `#15214A` `#0C193B` `#070F26` | `#1A274D` `#223260` `#31437A` `#4A5D98` `#7385BC` `#95A4D2` `#B3BFE3` `#C9D2EE` `#DCE2F5` `#EEF1FA` `#F6F8FB` |
| `--color-good-50` / `700` | `#ECFDF5` / `#047857` | `#0F2E31` / `#34D399` |
| `--color-watch-50` / `700` | `#FFFBEB` / `#B45309` | `#2E2614` / `#FBBF24` |
| `--color-problem-50` / `600` / `700` | `#FEF2F2` / `#DC2626` / `#B91C1C` | `#36182A` / `#F87171` / `#FF8A8A` |
| `--color-info-50` / `700` | `#EEF1F8` / `#2E3D74` | `#1A274D` / `#B3BFE3` |
| `--color-emerald-50` / `100` / `700` / `800` / `900` / `950` | Tailwind default | `#0F2E31` / `#12403A` / `#34D399` / `#6EE7B7` / `#A7F3D0` / `#D1FAE5` |
| `--color-amber-50` / `700` / `800` / `950` | Tailwind default | `#2E2614` / `#FBBF24` / `#FCD34D` / `#FEF3C7` |
| `--color-rose-50` / `700` | Tailwind default | `#36182A` / `#FF8AA8` |
| `--color-sky-50` / `100` / `800` / `900` / `950` | Tailwind default | `#17284F` / `#1D3260` / `#9CC8F5` / `#C3DEF9` / `#E3EFFC` |
| `--color-red-950` | Tailwind default | `#FFE4E4` |
| `--color-emerald-200` / `300`, `--color-amber-300`, `--color-red-200`, `--color-sky-200` (borders) | Tailwind default | `#1A5A4C` / `#237A66`, `#5C4614`, `#5A2436`, `#2A4678` |

Every text/background pair the pages use passes 4.5 in both themes (the SG-1 unit test checks it). Filled colour backgrounds that carry `text-slate-900` (the marigold "Data update" button, the admin amber icon tile) are **not** safe under inversion; the tickets that own those elements remove them.

### 5.3 Status colours

Status always carries an icon and a word (`StatusPill`), never colour alone. **Pink is never a status.**

| Status | Light text / tint | Dark text / tint |
| --- | --- | --- |
| good | `#047857` on `#ECFDF5` (5.2) | `#34D399` on `#0F2E31` (7.5) |
| watch | `#B45309` on `#FFFBEB` (4.8) | `#FBBF24` on `#2E2614` (9.0) |
| problem | `#B91C1C` on `#FEF2F2` (5.9) | `#FF8A8A` on `#36182A` (7.0) |

### 5.4 Elevation, radius, focus

| Token | Light | Dark |
| --- | --- | --- |
| `--shadow-card` | `0 1px 2px rgb(12 25 59 / 0.04), 0 8px 24px -12px rgb(12 25 59 / 0.08)` | `inset 0 1px 0 rgb(255 255 255 / 0.06)` |
| `--shadow-raised` | `0 1px 2px rgb(12 25 59 / 0.06), 0 12px 32px -12px rgb(12 25 59 / 0.18)` | `inset 0 1px 0 rgb(255 255 255 / 0.08), 0 16px 40px -12px rgb(0 0 0 / 0.5)` |
| `--shadow-overlay` | `0 24px 64px -16px rgb(12 25 59 / 0.28)` | `inset 0 1px 0 rgb(255 255 255 / 0.08), 0 24px 64px -16px rgb(0 0 0 / 0.6)` |

In dark, elevation is lightness (canvas → surface → raised), plus a 1 px top specular edge; no drop shadows on cards. Radius: cards and tiles 16 px (`rounded-2xl`), inputs 10 px, buttons and pills `rounded-full` (DigitalOcean's 64 px pills), drawers 20 px on the open edge. Focus: `outline: 2px solid var(--ring); outline-offset: 2px` on `:focus-visible` (already global).

### 5.5 Charts

From `lib/chartTheme.ts` (SG-5); never hex in a page.

| Role | Light | Dark |
| --- | --- | --- |
| Main series (line, area stroke) | `#0C193B` | `#F6F8FB` |
| Area fill | main at 8 % | main at 10 % |
| Second series, comparison | `#80869A` (3.6 on white) | `#7C86A6` (4.5 on surface) |
| Problem (thresholds, high-wastage points) | `#B91C1C` | `#FF8A8A` |
| Band (forecast interval) | `#BCC6E2` at 40 % | `#31437A` at 60 % |
| Highlight (the one point or series to look at) | `#D81B60` | `#FF3C88` |
| Grid | `#E3E6EE` | `#253458` |
| Axis text | `#4B5270`, 12 px | `#B5B6C1`, 12 px |
| Crosshair | `#0C193B` at 30 %, 1 px | `#F6F8FB` at 30 %, 1 px |

Categorical colours (territories) keep the Okabe-Ito order in light; dark uses lighter variants, each at least 3:1 against `#0C193B` (`PALETTE_DARK`, SG-6).

### 5.6 Maps

One OpenStreetMap raster source (no new provider, no new licence). Light: `raster-saturation: -0.5`, `raster-opacity: 0.9` on a `#F6F8FB` container. Dark: `raster-brightness-min: 1`, `raster-brightness-max: 0` (inverts), `raster-saturation: -1`, `raster-contrast: -0.15`, `raster-opacity: 0.55` on a `#0C193B` container, so the map reads navy. Values are switched with `map.setPaintProperty` when the theme changes; layer colours come from `lib/mapTheme.ts` (SG-6).

## 6. Typography

| Role | Font | Size / line / weight / tracking |
| --- | --- | --- |
| Display (home and sign-in h1) | Plus Jakarta Sans | 60/64 desktop, 38/42 phone, 800, −0.03em |
| Accent word (home and sign-in h1 only) | Instrument Serif italic | same size as the h1, 400, −0.01em |
| Page title (h1 in the app) | Plus Jakarta Sans | 28/34, 700, −0.02em (24/30 under 640 px) |
| Section title (h2) | Plus Jakarta Sans | 20/28, 700, −0.01em |
| Card title (h3) | Inter | 16/24, 600 |
| Body | Inter | 15/24 (16/24 under 640 px), 400 |
| Small, labels | Inter | 13/20, 500 |
| Figures (KPIs, money, %, dates, IDs, shortcuts, table numbers) | Geist Mono | as the context, `tabular-nums`, 500 |
| Bangla | Noto Sans Bengali | as the context, line-height 1.6 (existing rule) |

Never under 12 px. Instrument Serif has no Bengali glyphs: in Bangla the accent word renders in Noto Sans Bengali, upright. Instrument Serif loads only on `/` and `/signin`.

## 7. Layout patterns

- **App pages (DigitalOcean docs feel):** canvas background, surface sidebar (240 px, collapsible to a 64 px icon rail on desktop), sticky surface top bar with the `⌘K` field-pill, hairline cards with 16 px corners, generous 24/32 px gaps, no decorative imagery. Page header: h1 + one-line intro + at most one `action` button on the right.
- **Marketing pages (`/`, `/signin`, DigitalOcean landing feel):** dark-first canvas with the dot grid (24 px pitch, 1 px dots in `grid`, masked to fade out downwards) and a mono ruler down the right edge (values 25, 50, 100, 200, 300 … in Geist Mono 12 px, `ink-3`, 72 px apart, hidden under 1024 px); one centred h1 with one serif accent word; one pink pill + one outline pill; a stat strip of three quiet cards with big Geist Mono numbers.
- **Bento (dashboard):** asymmetric 12-column grid: velocity card 8 columns × 2 rows, supply-chain beam 4 × 2, KPI tiles 3 × 1 each, activity list 4 × 2. One column under 640 px, in the order velocity, attention, KPIs, beam, activity.
- **SR and dealer (phone first):** 48 px targets, the main action in the sticky bottom bar (thumb zone), no continuous animation.

## 8. Motion law (Emil Kowalski's rules, as numbers)

| Interaction | Duration | Curve |
| --- | --- | --- |
| Press feedback | 120 ms | `--ease-out`, `scale(0.97)` |
| Hover colour, border | 150 ms | `ease` |
| Popover, menu, tooltip in/out | 180 ms / 120 ms | `--ease-out` |
| Drawer, sheet | 350 ms | `--ease-drawer` |
| Segmented control pill, active nav pill (`layoutId`) | spring | `{ type: "spring", visualDuration: 0.3, bounce: 0.15 }` |
| Board ↔ table morph, list insert | spring | `{ type: "spring", visualDuration: 0.35, bounce: 0 }` |
| Theme wipe | 400 ms | `--ease-drawer` |
| Number roll | NumberFlow default | `respectMotionPreference` |

- Animate only `transform`, `opacity`, `clip-path` (plus colour on hover). Never `width`, `height`, `top`, `left`.
- Hover transforms only inside `@media (hover: hover) and (pointer: fine)`.
- Interruptible: CSS transitions or motion springs, never keyframes for state changes.
- Reduced motion: `<MotionConfig reducedMotion="user">` at the root, the existing CSS net in `globals.css`, `respectMotionPreference` on NumberFlow; every continuous effect shows its still final state.
- **Budget:** at most two continuously moving elements on a page (dashboard: the beam packets and the border beam); each pauses when off screen (IntersectionObserver used only for pausing) and when `document.hidden`. SR and dealer pages: none.
- No reveal-on-scroll, no entrance stagger on page load, no scale from zero, no 3D tilt.

## 9. Libraries and their lanes

| Library | Lane |
| --- | --- |
| Base UI (`@base-ui/react` 1.10, installed) | every primitive: dialog, drawer (with `Drawer.Provider` + `Drawer.Indent` + `Drawer.IndentBackground` for the receding page), popover, menu, collapsible, alert dialog. **Never Radix, never Vaul** (one primitive engine). |
| shadcn kit (`components/kit/`) | our owned parts, restyled on the tokens |
| cmdk (installed) | the command palette only |
| Sonner (installed) | every toast; `toast.promise` for async actions; themed |
| NumberFlow (installed) | every KPI, total and live figure in Latin digits, via `<Figure>` (SG-4), which prints Bengali digits as static text |
| motion (new, `motion` 15.x, import from `motion/react`) | `layoutId` pills, segmented control, board ↔ table morph, list insertion |
| Recharts (installed) | charts, coloured from `lib/chartTheme.ts` |
| MapLibre (installed) | maps, themed per section 5.6 |
| `components/fx/` (hand-ported from Magic UI and Aceternity sources, rewritten on our tokens) | `DotGrid` + `Ruler` (`/`, `/signin`), `Spotlight` (`/` hero, `/company` header), `BorderBeam` (one element on `/company`), `AnimatedBeam` (`/company`), `AnimatedList` (`/company`), `TracingBeam` (`/dealer` order drawer), `HexMesh` (`/`), `Magnetic` (the `/` hero action only) |

Beautiful UI, RareUI and 21st.dev are references only: rebuild the idea with our kit, never paste.

## 10. Bans (the prompt's, plus ours)

- No gradients except the masked dot grid and the `Spotlight` radial at ≤ 6 % opacity. No glow halos (DigitalOcean's pricing halo is out), no neon, no rainbow or purple/indigo/pink gradients, no blurry blobs.
- **Pink once per view:** at most one `action`-coloured element visible at a time (the main button, or the one `BorderBeam`). Shell headers never use it. A page with two primary buttons demotes one to `secondary`.
- No Tailwind default slate look (`#0f172a`), no pure `#000000` canvas, no unstyled shadcn.
- No drop shadows in dark; no heavy shadows in light.
- No icon-in-a-coloured-square decoration (the `Page` header icon tile and the brand chart tile go).
- No stock photos, no emoji, no placeholder copy.
- No layout shift when numbers animate (`tabular-nums`, fixed width per figure).
- No 1 s fades, no reveal-on-scroll, no tilt, no infinite loops outside section 8's budget.
- No hard-coded hex in `.tsx` outside `lib/chartTheme.ts`, `lib/mapTheme.ts`, `lib/palette.ts` and `components/fx/`.
- `bash docs/design/slop-scan.sh` must not gain hits. A deliberate exception carries `slop-ok: <reason>` on the same line (SG-3 teaches the scan to skip those lines); only section 9's `fx/` components may use it.

## 11. Still binding from DESIGN.md section 3

1. Bengali digits stay static (NumberFlow only for Latin digits).
2. A readable date next to every native date input.
3. The management dashboard shows the ERP (no empty "upload your sales" page for companies with ERP data).
4. The dealer print sheet is for paper only.
5. Nothing hidden until scroll.
6. SR home puts the action in the thumb zone.
7. Status always carries a word.

## 12. Accessibility

- Contrast: 4.5 for text, 3.0 for large text, icons, chart lines and borders that carry meaning; checked automatically (SG-3).
- Targets: 44 px minimum, 48 px on SR and dealer pages.
- Keyboard: everything reachable; `⌘K` and the theme shortcut never fire while typing in an input, textarea or `contenteditable`.
- Screen readers: the theme toggle is a `button` with `aria-pressed` and a label naming the theme it switches to; figures keep a text alternative (NumberFlow renders accessible text).
- Every chart keeps its `alt` sentence and number table (`ChartFrame`).

## 13. QA protocol (replaces agent-browser)

- `e2e/theme.spec.ts` (SG-3) opens every route of every role with the faked API (`openAs` pattern from `e2e/shell.spec.ts`), in **dark and light**, at **1440×900 and 390×844**, and:
  - saves a screenshot to `test-results/shots/<theme>/<width>/<route>.png`,
  - fails on page errors, horizontal overflow and text under the contrast thresholds of section 12.
- Antigravity's built-in browser may be used to explore and to check interactions; the harness screenshots and checks are the evidence in every PR.
- Run it without a backend: `npm run build && npm run start &` then `E2E_BASE_URL=http://localhost:3000 npx playwright test theme`.
- Each `SG` PR attaches the before/after screenshots of the routes it touched, in both themes, at both widths.
- SG-23 adds Lighthouse (Chrome DevTools) and a fresh-context critic over the full set.

## 14. Implementer checklist (every SG ticket)

1. Queue label `neon` (Antigravity); follow the loop in `AGENTS.md`. Branch `sg/<n>-<slug>` from fresh `main`. PR title `[SG-<n>] <title>`.
2. Read this file's sections that the ticket names, then the files it lists. Touch only those files unless the ticket says otherwise.
3. Tests first for every `lib/` function the ticket names (Vitest).
4. Run: `cd frontend && npm run lint && npm run typecheck && npm test -- --coverage && npm run build`, then the theme harness (section 13) once SG-3 is merged, then `bash ../docs/design/slop-scan.sh`.
5. PR body: the template in `AGENTS.md`, plus screenshots (section 13). Never merge your own PR; the project owner merges.
