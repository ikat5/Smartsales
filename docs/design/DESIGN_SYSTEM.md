# Design system brief

Starting values for Claude Code. Phase 0 confirms or adjusts them against the references and writes the final set to `docs/design/DESIGN.md`. Later sessions add rules there with `/emil:learn-taste`.

---

## 1. Point of view

**The plan, in plain sight.** SmartSales turns a company's files into a weekly plan. Every screen shows the answer first, the status second, the detail third.

- **Signature:** the isometric scenes in `components/Iso.tsx` (upload, forecast, hotspots, distribution, routes). They are the product's own illustration language. Use them large once (the home page journey) and small elsewhere (empty states, section headers of the analysis pages). Keep one angle, one light direction and the brand palette. Never add other illustration styles.
- **Brand colours:** royal blue to navy for the product, marigold yellow for the single most important action on a screen. Status colours carry meaning and nothing else.
- **Quiet everywhere else:** hairlines, white cards on a cool grey page, soft shadows, sentence-case labels, numbers that line up.

---

## 2. Tokens (Tailwind v4, in `globals.css`)

Add these next to the existing `@theme` block. Keep the `teal-*` remap: 24 files and every lane still use it. The new `brand-*` names carry the same values, so pages move over one PR at a time.

```css
@theme {
  /* Brand: same values as the existing teal-* remap */
  --color-brand-50: #eef3ff;  --color-brand-100: #dce6fe; --color-brand-200: #b9cdfd;
  --color-brand-300: #8eaefa; --color-brand-400: #5f8af2; --color-brand-500: #3c6ee9;
  --color-brand-600: #2f5fdc; --color-brand-700: #1d4ed8; --color-brand-800: #0b2a9c;
  --color-brand-900: #061a78; --color-brand-950: #020a3f;

  /* The one accent: primary call to action on marketing pages and "Data update" */
  --color-marigold-300: #fde047; --color-marigold-400: #facc15;

  /* Status: each pair passes WCAG AA for small text */
  --color-good-50: #ecfdf5;    --color-good-700: #047857;     /* 5.2:1 */
  --color-watch-50: #fffbeb;   --color-watch-700: #b45309;    /* 4.8:1 */
  --color-problem-50: #fef2f2; --color-problem-700: #b91c1c;  /* 5.9:1 */
  --color-problem-600: #dc2626;                               /* 4.8:1 on white: red marks on maps and badges (NFR-08) */
  --color-info-50: #f0f9ff;    --color-info-700: #0369a1;     /* 5.6:1 */

  /* Surfaces */
  --color-page: #f4f6fb;
  --color-line: #e2e8f0;

  /* Elevation: soft layered shadows instead of hard borders on floating surfaces */
  --shadow-card: 0 1px 2px rgb(15 23 42 / 0.06), 0 2px 8px rgb(15 23 42 / 0.04);
  --shadow-raised: 0 1px 2px rgb(15 23 42 / 0.08), 0 8px 24px rgb(15 23 42 / 0.08);
  --shadow-overlay: 0 12px 40px rgb(2 10 63 / 0.18);

  /* Radius */
  --radius-card: 1rem;
  --radius-control: 0.5rem;

  /* Motion (curves from emilkowalski/skills) */
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
}
```

Text colour rules:

- Primary text `slate-900`; secondary `slate-600`. `slate-500` only on pure white (4.8:1); on the page grey it drops to 4.4:1 and fails AA.
- White on `brand-700` is 6.7:1, on `brand-600` 5.5:1. Slate-900 on marigold is 11.7:1.
- `simulated` source badges keep their violet tint: it is a small label, not a gradient.

Spacing: 4 px base, 8 px rhythm. Card padding 16 px on phones, 20 to 24 px on desktop. Gaps between blocks in the app 24 to 32 px. Between home page sections 80 to 160 px.

Focus: a 2 px `brand-600` ring with a 2 px offset on every interactive element, visible on keyboard focus (`:focus-visible`).

---

## 3. Typography

- **Latin:** Inter (already loaded through `next/font` as `--font-inter`).
- **Bangla:** load Noto Sans Bengali through `next/font/google` (subset `bengali`, weights 400 to 700) and put it second in `--font-sans`. Today the stack names it but never loads it, so phones fall back to whatever font they have. Bangla needs a line height of about 1.6.
- **Scale:** 12 caption (minimum anywhere), 14 small, 15 body on management pages, 16 body and inputs on SR and dealer pages, 18 card title, 24 page title (28 on desktop), home page 40 / 56 / 64 for display.
- **Numbers:** `tabular-nums` on every figure that sits in a table, a tile or changes. Lakh grouping through the existing `lib/format.ts` (`en-IN`), `৳` for money.
- **Headings:** weight 600 to 700, tracking `-0.02em` from 24 px up. Sentence case everywhere. No uppercase letter-spaced labels.
- **Line length:** 65ch for paragraphs.

---

## 4. Components

Keep every current export and prop. Add optional props only. New parts go in `components/kit/`.

| Today (`components/`) | Becomes | Notes |
| --- | --- | --- |
| `Page` with "In short" | Answer panel | "In short" in sentence case at 14 px semibold, a status icon, one or two sentences, optional `action` slot for the primary button |
| `Stat` | KPI tile | Label 13 px sentence case, value 24 to 28 px with NumberFlow, optional `delta` ("12% more than last week" with an arrow icon) and `status` |
| `Card` | Same | Hairline border plus `shadow-card`, radius 16 px |
| `Button` | Same, plus sizes | `:active` scale 0.97 in 120 ms, focus ring, optional `size` and `loading`; marigold variant only for the one main marketing action |
| `LinkButton` | Same | Shares the button styles |
| `Field`, `inputCls` | Same | 16 px text, 44 px height (48 px on SR and dealer), hint under the field, error under the field in `problem-700` with an icon |
| `Select` | Native `<select>`, restyled | Six Playwright specs use `selectOption`; phones open their own picker |
| `Toggle` | Segmented control | Keep `role="radiogroup"` and `aria-checked` |
| `Details` | Base UI Collapsible | Chevron that rotates, not a `+` and `−` |
| `Table` | Same, plus `align` and `caption` | Sticky header, 13 px sentence-case header, numbers right-aligned with `tabular-nums`, first column sticky on phones, subtle row hover on pointer devices only |
| `Bar` | Same | Rounded ends, optional label |
| `Loading` | Skeleton | Grey blocks in the shape of the final content, `aria-busy`, the `what` text kept for screen readers |
| `ErrorBox` | Same, plus `onRetry` | Icon, a plain sentence, what to do, Try again |
| `Notice` | Same, plus `success` and `problem` kinds | Icon plus colour plus text |
| `Empty`, `NeedsAnalysis` | Same | Small isometric scene, one sentence, the next step as buttons |
| `TagBadge` (source badge) | Base UI Popover | Opens on tap and on keyboard; 12 px text in the badge, 13 px in the popover; keep `data-tag` and `aria-label` |
| `AlertBell` | Base UI Popover plus Sonner | Keep the 30 s poll, the red unread count (NFR-08) and the on-time pop-up (FR-CHK-03) |
| `Shell` management nav | Grouped sidebar | Plan, Operate, Data; icon plus word; sidebar from 1024 px, Base UI Drawer menu below; "Jump to" button for cmdk |
| `RoleShell` (SR, dealer) | Bottom tab bar on phones | Icon plus word, 56 px bar, safe-area padding, language toggle kept |
| `Icon` | Same entry point | Add names as needed; 20 px in the app, 24 px in the SR tab bar, stroke 1.8 |

New kit parts: `Term` (glossary popover), `StatusPill` (icon, word, colour), `Stepper` (real sequences with done, current and next states), `KpiTile`, `Skeleton`, `Sheet` (Base UI Drawer wrapper), `ChartFrame` (title, answer sentence, legend in words, source badge, empty state), `MapLegend`.

---

## 5. Visual language for non-technical users

These rules make the product understandable without training. They come before any aesthetic choice.

1. **Three-second test.** Above the fold, each screen says what it is, whether things are good or bad, and the next step.
2. **Status = colour + icon + word.** On track (check icon, green), Watch (clock icon, amber), Problem (alert icon, red). The shapes differ, so colour-blind users and grey-scale printouts still work.
3. **Numbers in sentences where it matters.** "You will sell about 4,200 units next week, most likely between 3,800 and 4,700", not "P50 4200, P10 3800, P90 4700". The technical form can sit behind "How is this calculated?".
4. **Charts that explain themselves.**
   - Label lines at their end instead of a separate legend.
   - Shade the likely range and name it "likely range".
   - Mark festivals and the monsoon on the time axis (Eid, Pohela Boishakh).
   - At most three series; bars start at zero; hairline grid.
   - Keep the colour-blind-safe order already in `lib/palette.ts`.
   - Tooltips use lakh grouping and `৳`.
5. **Maps with words.** A legend that is always visible, written in words. Problems in red (NFR-08), the selected item in brand blue, clusters when shops overlap, popups with plain field names.
6. **Forms that help.** One column, label above, an example in the hint ("01712345678"), errors that say how to fix the problem, the main button at the bottom, units inside number fields (kg, cartons, pieces).
7. **Real sequences as steppers.** Upload (Choose file, Check, Fix problems, Save) and first-time setup. Each step shows done, current or next. No decorative numbering anywhere else.
8. **Unfamiliar words explained on tap.** `Term` with a dotted underline, definitions from `GLOSSARY.md`.
9. **Safe destructive actions.** A Base UI AlertDialog that lists what will be deleted; typed confirmation for "Delete all my data".
10. **Dates people read.** Today, Yesterday, then "Mon 15 Dec". Times in Dhaka time. Plurals with `Intl.PluralRules` ("1 shop", "3 shops").
11. **Empty is a starting point.** Every empty state names the next action and has the button for it.
12. **Bangla on SR and dealer pages** is the default, with the English toggle kept. Management pages stay English (plan decision).

---

## 6. Refinement checklist for any component taken from a library or registry

A component from shadcn, Magic UI, Aceternity, 21st.dev or a pattern from Beautiful UI is a draft. Before it ships:

1. Replace hard-coded colours, radii, shadows and fonts with our tokens.
2. Remove decorative motion. Keep motion only with a purpose from section 7. Exact properties in `transition`, durations and curves from the tokens, no `scale(0)`, a reduced-motion path.
3. Rebuild interactive parts on Base UI (focus trap, keyboard, ARIA).
4. Works at 360 px; touch targets at least 44 px (48 px on SR and dealer pages); hover effects gated by `(hover: hover) and (pointer: fine)`.
5. Our copy: sentence case, plain words, Bangla where needed, no placeholder text, no emoji.
6. Numbers with `tabular-nums`, `en-IN` grouping and `৳`.
7. No new runtime dependency unless `/emil:pick-ui-library` agrees; check the bundle size of the page before and after.
8. Record the source URL and licence in `docs/design/THIRD_PARTY.md`.
9. Add or keep `data-testid` attributes for anything a test needs.
10. Passes `/emil:review-animations`, `agent-browser a11y` and `slop-scan.sh`.

---

## 7. Motion budget

Allowed, and nothing else:

| Motion | Duration and curve |
| --- | --- |
| Button and card press | `scale(0.97)`, 120 ms, `--ease-out` |
| Hover colour change (pointer devices only) | 150 ms, `ease` |
| Tooltip and popover open | 150 ms, `--ease-out`, from the trigger (`--transform-origin`) |
| Menu and select popup | 200 ms, `--ease-out` |
| Dialog | 250 ms in, 200 ms out, centred |
| Drawer and bottom sheet | Base UI Drawer with `--ease-drawer`, up to 400 ms |
| Toast | Sonner defaults |
| NumberFlow on a value change | Its defaults, `respectMotionPreference` on |
| Skeleton to content | 150 ms opacity crossfade |
| Tab indicator | 200 ms `--ease-out` |
| Home page journey (the signature) | Once at load: the path between scenes draws in under 1 s while the scenes are already visible; on pointer devices a scene lifts 4 px on hover |

Reduced motion: keep opacity changes, drop every movement, and draw the journey path complete.

Never animated: tables, chart redraws on filter changes, navigation between pages, keyboard shortcuts, the alert badge count, anything on the SR order list.

---

## 8. Page anatomy

**Management page (desktop):** sidebar, then the page: title with its icon, answer panel, KPI tiles (at most four in a row), the main chart or map in a `ChartFrame`, then detail tables, then "How is this calculated?" collapsed.

**Management page (phone):** top bar with the menu button and the alert bell, title, answer panel, KPI tiles in two columns, chart full width, tables scroll sideways with the first column pinned.

**SR screen:** top bar with the market name and the language toggle, one task in the middle, the main action in a sticky bottom bar, bottom tab bar (Today, Shops).

**Dealer screen:** top bar, list of order cards with status pills, a sticky bottom bar with Print when orders are selected, bottom tab bar (Orders, Cash book, Map).
