# References: what each one is, how to use it here, and the verdict

Checked one by one on 20 Dec 2026 (Dhaka time). Versions are from the npm registry on that day. Re-check a version with `npm view <package> version` before installing.

Verdicts:

- **Core**: use it, it is part of the stack.
- **Process**: a skill or tool for the work itself, not shipped to users.
- **Selective**: only the items named below, and only after the refinement checklist in `DESIGN_SYSTEM.md` section 6.
- **Pattern only**: look, learn, rebuild with our own kit. Do not install or paste.
- **Do not use**: explained below.

---

## Reference shots (the "Reference:" line of every prompt)

Capture the external ones in Phase 0 with `agent-browser` into `.design/refs/` (add `.design/` to `.gitignore` in the UI-0 PR, the repo is public). Use them for feel only.

| ID | Source | Take from it | Do not take |
| --- | --- | --- | --- |
| R01 | `before/landing-desktop-after-2s.jpg` (our live home page) | Royal blue to navy palette, marigold call to action, isometric journey scenes, headline scale | The faded first paint, the eyebrow chips, the count-up stats |
| R02 | `before/signin-desktop-1280.jpg` | Navy stage, single white card, calm arc line | Nothing to drop; refine only |
| R03 | inspo `recommend`: "operations dashboard for a sales and distribution team, light mode, calm, dense tables, status colours, sidebar navigation" | Density, table rhythm, KPI placement, sidebar grouping | Their brand colours, copy, charts' data |
| R04 | inspo `recommend` with mobile device: "field sales mobile app, one task per screen, large tap targets, bottom navigation" | Thumb-zone layout, tab bar, list density on phones | Any iOS-only chrome |
| R05 | inspo `recommend`: "B2B product landing page, light mode, blue accent, real product screens, one illustrated hero" | Section spacing, how real screens are framed, headline and subline balance | Gradients, glows, testimonials |
| R06 | inspo `find_by_color("#1d4ed8")` | How shipped products pair a royal blue with neutrals and a warm accent | Exact palettes |
| R07 | https://sonner.emilkowal.ski | Toast stacking, timing, swipe to dismiss | The page layout |
| R08 | https://number-flow.barvian.me | How digits roll when a value changes | Counting up from zero |
| R09 | https://base-ui.com/react/components/drawer | Bottom sheet feel, snap points, swipe | Demo styling |
| R10 | https://beautifului.dev (Filter Table, Records Table, Insight Cards, Sidebar Nav) | Status chips that filter a table, insight cards with a chart and a sentence | Chat-agent components |
| R11 | `before/landing-desktop-first-paint.jpg` | Anti-reference: hero faded and journey missing at first paint | Everything |

Call inspo's `get_filters` first so the `recommend` arguments use valid values.

---

## Skills and tools

### 1. emilkowalski/skills (animation and design engineering): Process

- **What it is:** a set of 23 skills by Emil Kowalski for UI polish and motion: `emil-design-eng` (the main philosophy), `animate`, `choreograph`, `review-animations`, `improve-animations`, `find-animation-opportunities`, `remove-animations`, `animation-performance`, `apple-design`, `gestures`, `pick-ui-library`, `ui-research`, `prototype`, `mobile-native`, `break-ui`, `fix-layout-shift`, `interrupt-ui`, `learn-taste`, `ask-emil`, `ask-sonner`, and native-app skills we do not need (`animate-expo`, `write-swift`).
- **Install (pick one):** `npx skills@latest add emilkowalski/skills -g`, or in Claude Code `/plugin marketplace add emilkowalski/skills` then `/plugin install emil@emilkowalski`. As a plugin the skills are called `/emil:<name>`.
- **Note:** `pick-ui-library`, `review-animations`, `prototype`, `ask-emil` and `learn-taste` are marked `disable-model-invocation`, so they run only when called by name (the prompts name them at each step).
- **Rules from it that this project adopts** (also in `DESIGN_SYSTEM.md`):
  - Decide if something should animate by how often people see it; never animate keyboard-driven actions.
  - Enter and exit with ease-out; use the custom curves `cubic-bezier(0.23, 1, 0.32, 1)`, `cubic-bezier(0.77, 0, 0.175, 1)` and the drawer curve `cubic-bezier(0.32, 0.72, 0, 1)`.
  - UI motion stays under 300 ms; dialogs, drawers and toasts are the exceptions.
  - Press feedback `scale(0.97)` on `:active`; never animate from `scale(0)`; popovers grow from their trigger (`var(--transform-origin)` in Base UI), dialogs stay centred.
  - Animate `transform` and `opacity` only; list exact properties, never `transition: all`.
  - Reduced motion means gentler, not none: keep opacity, drop movement.
  - Gate hover effects with `@media (hover: hover) and (pointer: fine)`.
  - From its cheatsheet: `tabular-nums` for changing numbers, tighter tracking on large headings, 65ch line length, absolute dates after a week, `Intl.PluralRules` for counts.
  - From `mobile-native`: 16 px inputs (stops iOS zoom), `touch-action: manipulation`, `100dvh` for app shells, `100svh` for marketing heroes, safe-area insets with `viewport-fit=cover`, never disable zoom, test on a real phone.
- **Where it fits:** see the master prompt, Guardrails, always 9.

### 2. inspo-mcp (`npx -y inspo-mcp install`): Process

- **What it is:** an MCP server over a curated archive of 832 production sites and 2,320 captured pages, with desktop and mobile pairs, palettes, fonts, macrostructures and reference components. npm `inspo-mcp` 0.2.0, source `github.com/Nutlope/inspo`.
- **Install:** `npx -y inspo-mcp install` finds your MCP clients and asks before writing anything; add `--client claude-code` to target only Claude Code, `--dry-run` to preview. Alternative: `claude mcp add --transport http inspo https://inspomcp.dev/api/mcp` (the hosted endpoint, free, no key).
- **Tools to use:** `get_filters` (valid arguments), `recommend` (start here: shortlist, exemplars, palette, hero and spacing guidance), `search_screens`, `get_design_system`, `find_by_color`, `find_reference_components` and `get_reference_jsx`.
- **Built-in guidance worth keeping:** the hero fits the first viewport; production sites leave 80 to 160 px between sections and keep copy in a centred, padded column.
- **Limits here:** use it for feel and structure. Never copy a site's design system, copy or images.

### 3. juliobsz/skills (`/awwwards` and `/jury`): Process (`/jury`), Pattern only (`/awwwards`)

- **What it is:** `/awwwards` builds award-level marketing sites from one line (it defaults to Next.js with GSAP, Lenis and OGL and writes its own `DESIGN.md`); `/jury` scores any public site blind, from screenshots and measurements (LCP, CLS, FPS, axe, keyboard focus, SEO), against the public Awwwards weights: Design 40%, Usability 30%, Creativity 20%, Content 10%. It says on every score card that it is an estimate and not affiliated with Awwwards.
- **Install:** `npx skills add juliobsz/skills -g` (needs Node 22.20 or later for the skills CLI), or the Claude Code plugin route in its README.
- **How we use it:** run `/jury` on `/` and `/signin` (it cannot score pages behind a sign-in). Borrow three `/awwwards` principles for the home page only: one point of view, every static frame looks intentional, one signature moment with everything around it quiet. Do not let `/awwwards` rebuild the site, add GSAP, Lenis or WebGL, or replace our `DESIGN.md`.

### 4. vercel-labs/agent-browser: Process

- **What it is:** a Rust CLI that drives Chrome for agents: page snapshots with element refs, screenshots, video, Web Vitals, accessibility checks, visual diffs.
- **Install:** `npm install -g agent-browser` then `agent-browser install` (on Linux `agent-browser install --with-deps`). Load its guide with `agent-browser skills get core`; the `dogfood` skill (`agent-browser skills get dogfood`) is for exploratory QA.
- **Commands this project uses:** `open`, `snapshot -i`, `set viewport 360 800`, `set device "iPhone 14"`, `set geo <lat> <lng>` (the SR location gate), `set media reduced-motion`, `screenshot --full <path>`, `screenshot --annotate`, `vitals <url> --json`, `a11y <url>`, `record start <path>` and `record stop`, `diff screenshot --baseline <file>`. Full list in `QA_PLAYBOOK.md`.

### 5. Leonxlnx/cook: Process (loop and ban list only)

- **What it is:** the Cook Loop for long visual builds: one intake, references as the minimum bar, a numeric bar per dimension, rules (including a slop ban list), then rounds of build, stills, side-by-side comparison, fresh-context critics and fixes, logged in a rounds ledger.
- **Install:** `npx skills add Leonxlnx/cook -g`. Its `side-by-side.mjs` script needs Node 18+ and `ffmpeg`.
- **How we use it:** the round loop and the critic rule (a fresh subagent that sees only screenshots and the rubric), its ban list (merged into the master prompt, Guardrails, never 1), and its honesty rules (never report a number you did not measure). Keep its state in `.design/cook/` (gitignored). Skip the parts for films and 3D worlds: time floors, final renders, publishing.

---

## UI libraries

### 6. shadcn/ui: Core (as the installer and starting styles)

- **What it is:** copy-into-your-repo components with a CLI and registries. CLI `shadcn` 4.24.1. `init` accepts `--base base|radix|aria|ui-sdk`, `--template next`, `--preset`, and has `--css-variables` on by default; `add` has `--dry-run`, `--diff` and `--view`.
- **Setup for this repo:** `npx shadcn@latest init --base base` in `frontend/` on a clean branch. Init asks for a preset; the default (`-d`) is `base-nova`, which requests Geist as the font, Lucide icons and a neutral theme from `ui.shadcn.com`. Pick Custom where it asks, or revert afterwards: keep Inter plus Noto Sans Bengali and our colours. Then:
  - Set `aliases.ui` to `@/components/kit` in `components.json` before the first `add`, because `src/components/ui.tsx` already exists and the default `@/components/ui` folder would sit next to it.
  - Review the init's changes to `app/layout.tsx` and `globals.css` line by line: keep the existing `@theme` block and the `teal-*` remap, and map shadcn's CSS variables (`--primary` and the rest) onto our tokens.
  - Confirm nothing was written under `components/ui/` and that `lib/utils.ts` (the `cn` helper) is the only new shared file.
- **Registries we may pull from:** `npx shadcn@latest add @magicui/<name>`, `npx shadcn@latest add @aceternity/<name>`, within the limits below. Use `--dry-run` first.

### 7. Base UI: Core (the only primitive layer)

- **What it is:** unstyled, accessible React components from the creators of Radix, Floating UI and Material UI. Package `@base-ui/react` 1.10.0 (the old `@base-ui-components/react` is deprecated and renamed).
- **Components:** Accordion, Alert Dialog, Autocomplete, Avatar, Button, Checkbox, Checkbox Group, Collapsible, Combobox, Context Menu, Dialog, Drawer, Field, Fieldset, Form, Input, Listbox, Menu, Menubar, Meter, Navigation Menu, Number Field, OTP Field, Password Field, Popover, Preview Card, Progress, Radio Group, Scroll Area, Select, Separator, Slider, Switch, Tabs, Toast, Toggle, Toggle Group, Toolbar, Tooltip.
- **Setup notes from its docs:** wrap the app in an element with `isolation: isolate` so popups stack above page content. For iOS 26+ Safari, backdrops use `position: absolute` and the body gets `position: relative`.
- **Drawer (our bottom sheet):** extends Dialog with swipe to dismiss, `swipeDirection` (default down, so bottom sheets work out of the box), `snapPoints`, nested drawers, `Drawer.VirtualKeyboardProvider` for forms, and data attributes for animation (`data-swiping`, `data-starting-style`, `data-ending-style`) and CSS variables such as `--drawer-swipe-movement-y`.
- **Use for:** Dialog, AlertDialog, Drawer, Popover (source badges, glossary terms, alert list), Tooltip (desktop hints only), Tabs, Collapsible, Menu, Combobox (only where tests allow; keep native `<select>`), Progress and Meter.

### 8. Radix: Do not use as a second primitive layer

- **What it is:** Radix Themes, Primitives, Icons and Colors (`radix-ui` 1.9.1 on npm).
- **Why not here:** Base UI is the chosen primitive layer; two layers mean two focus systems and two portal stacks. cmdk's own `Command.Dialog` wraps a Radix Dialog, so render cmdk's plain `Command` inside our Base UI Dialog instead.
- **What to learn from it:** Radix Colors' 12-step scale logic (backgrounds, component fills, borders, solid fills, text) is a good model for naming our token steps.

### 9. Sonner: Core (every toast)

- **What it is:** Emil Kowalski's toast component. `npm install sonner` (2.0.8). Render `<Toaster />` once in the root layout, call `toast()` anywhere. Types: default, description, success, info, warning, error, action, promise, custom. Toaster options include `position`, `richColors`, `expand`, `closeButton`.
- **Use for:** save confirmations, upload finished, analysis finished, the SR on-time arrival pop-up (FR-CHK-03) in `AlertBell`. Use `/emil:ask-sonner` for setup questions. Keep toasts short, plain, and in Bangla on SR and dealer pages.

### 10. Vaul: Do not use

- **Why:** its GitHub README says "This repo is unmaintained." The last npm release is 1.1.2 (December 2024). Emil's own `pick-ui-library` now points drawers to Base UI Drawer. Take its feel (how a sheet follows the finger) as the bar for our Base UI Drawer.

### 11. cmdk: Core (management quick-jump menu)

- **What it is:** a fast, unstyled command menu that filters and sorts for you. `cmdk` 1.1.1; `cmdk.paco.me` now redirects to `github.com/dip/cmdk`. Parts: `Command`, `Command.Input`, `Command.List`, `Command.Empty`, `Command.Group`, `Command.Item` (with `keywords`), `Command.Separator`, `Command.Loading`. It does not listen for ⌘K itself; wire the shortcut yourself. Style through `[cmdk-*]` attributes and `data-selected`.
- **Use for:** a "Jump to" menu for managers: every page in `lib/nav.ts`, grouped like the sidebar, with plain keywords (for example "money", "cash" for the cash book). Always show a visible button; the keyboard shortcut is a bonus.

### 12. NumberFlow: Core (figures that change)

- **What it is:** `@number-flow/react` 0.6.2, a dependency-free component that animates digits when the value changes. Props include `format` (`Intl.NumberFormat` options), `locales`, `prefix`, `suffix`, `trend`, `animated`, `respectMotionPreference` (on by default), `willChange`; `NumberFlowGroup` keeps neighbours in sync.
- **Limits:** its docs say non-Latin digits and RTL are not supported, so Bengali digits will not animate. Use `locales="en-IN"` to keep lakh grouping with Latin digits, which Bangladeshi business documents already use; where Bengali digits are needed, render static text.
- **Use for:** KPI tiles, the order total in the SR app, the facts row on the home page. First paint must show the real value; animate only later changes.

### 13. pick-ui-library (from emilkowalski/skills): Process

The curated picks this project follows: Base UI for primitives and drawers, cmdk for command menus, Sonner for toasts, input-otp for one-time codes, motion (`motion` 15.0.3) for springs, layout and exit animations only, NumberFlow for numbers, recharts for charts, Virtuoso for long lists (only if a list passes about 1,000 rows), clsx and cva for class names, next-themes only if dark mode is ever added. Plain CSS transitions stay the default for hover and fades.

### 14. Beautiful UI (beautifului.dev): Pattern only

- **What it is:** a small library of copy-paste components aimed at chat agents (thinking states, approvals). The footer links an MIT licence page; install details are not stated on the home page.
- **Patterns worth studying:** Filter Table (status chips that filter live table data), Records Table, Insight Cards (paged insights with a chart), Search (command search with an empty state), Sidebar Nav. Rebuild these ideas with our kit for reports, the dashboard and navigation. Skip the agent and chat components.

### 15. RareUI: Do not use

- **Why:** on 20 Dec 2026 `rareui.in` showed a GoDaddy domain-parking page, not the library. The code still lives at `github.com/Codewithswappy/RareUI` (React 19, Tailwind 4, Framer Motion 12, MIT), and the npm CLI `rareui` 0.1.6 was last published in December 2025, with its homepage still pointing at the parked domain. Do not run its CLI. If a component idea there is useful, read the source on GitHub and rebuild it with our kit.

### 16. Magic UI: Selective

- **What it is:** 150+ free, open-source animated components (React, TypeScript, Tailwind, Motion), a companion to shadcn. Install: `npx shadcn@latest add @magicui/<name>`.
- **Allowed (after refinement):** the Safari, iPhone and Android device mocks to frame real product screens on the home page; Animated Beam only if it shows the real data flow (files to analyses to plan) and runs once; Animated Circular Progress Bar as a reference for the wastage gauge. Check each registry name with `--dry-run` before adding.
- **Not allowed (slop or wrong tool):** Meteors, Particles, Confetti, Sparkles Text, Aurora Text, Animated Gradient Text, Animated Shiny Text, Rainbow Button, Shimmer Button, Retro Grid, Light Rays, Neon Gradient Card, Marquee, Blur Fade on sections, Number Ticker (NumberFlow is our pick), Globe, Icon Cloud, Smooth Cursor.

### 17. Aceternity UI: Selective

- **What it is:** 200+ copy-paste components and blocks (React, Tailwind, Motion), 119+ free, with paid All-Access from $169 one-time. Install: `npx shadcn@latest add @aceternity/<name>`.
- **Allowed (after refinement):** Timeline (for "a week with SmartSales" on the home page), Bento Grid as a layout only, filled with real screens.
- **Not allowed:** Background Beams, Sparkles, Lamp Effect, Wavy Background, 3D Card Effect, Wobble Card, Hero Highlight, 3D Marquee, Infinite Moving Cards, Apple Cards Carousel, Text Generate Effect, Floating Dock, Tracing Beam, and anything Pro without asking.

### 18. 21st.dev: Pattern only (install with care)

- **What it is:** a community registry of 12,000+ React and Tailwind components on shadcn conventions, with a CLI (`npx @21st-dev/cli add ...`, version 1.19.12), an MCP and paste-into-your-agent prompts. The free plan allows two copies or installs a day; paid plans start at $6 a month billed yearly.
- **Use for:** browsing patterns for sign-in screens, tables, sidebars and forms. Quality varies by author: read every line, rebuild on our kit, and never spend the daily limit on effects.
