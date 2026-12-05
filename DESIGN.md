# Design notes

A calm, precise data tool: hairline rings, layered soft shadows, tinted teal neutrals, tabular
figures. Numbers are the loudest thing on screen. The sign-in screen is the one decorative moment.

## Tokens (`src/app/styles.css`)

- **Elevation:** `--elev-1` (cards, panels, toasts) and `--elev-2` (dialogs, popovers, menus), exposed
  as `shadow-card` and `shadow-raised`. Light mode uses a 6% hairline ring plus two soft layers.
  Dark mode adds a top-edge highlight.
- **Radius:** controls 6px, cards 10px (`rounded-xl`), large surfaces 12px.
- **Motion:** `--ease-out`, `--ease-in-out`, `--ease-drawer`; 120 / 180 / 240 ms. Nothing in the UI
  runs longer than 300ms.
- **Type:** tabular numerals on `body`; `h1` -0.02em and `h2`/`h3` -0.01em tracking; balanced
  headings, `pretty` paragraphs. Bangla keeps its 1.65 line-height rule.

## What moves

- Button press: scale 0.97, 120ms, on pointer-down.
- Dialog, popover and menu entrances (Base UI, ease-out, 100ms, exits as fast).
- Sign-in hex field: a 40s compositor-only drift; still under reduced motion.
- ECharts first draw (300ms), skipped under reduced motion.

## What never moves

Keyboard-triggered or high-frequency UI: sidebar nav, tabs, table rows, menu items. Maps and charts
get no decorative effects.

## Left out on purpose

Command palette (`cmdk`) and `NumberFlow`: new features and dependencies, not polish.
