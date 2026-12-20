# Repo state for the UI work

Snapshot: 20 Dec 2026, 12:00 Dhaka time. `main` at `d485042` ("[B7] Add dealer map of stores and supply routes (#61)"). The project moves fast (several PRs a day), so refresh with `gh pr list` and `gh issue list` before acting on anything here.

**Update at Phase 0 (20 Dec 2026, `main` at `6bd2808`):** #59 (B6) and #62 (A8) are merged, so the hold on `ReportPage.tsx`, `lib/report.ts` and `lib/trade.ts` is lifted (`groups` prop kept). Every lane ticket is closed; only #31 (Z1 release) is open, and its code half is merged (#65). The UI tickets use the label `azm1ne-claude` (see `DESIGN.md` section 5).

---

## 1. How the project is run

- `CLAUDE.md` and `GEMINI.md` point to `AGENTS.md`. Requirements are in `docs/srs/SRS.md`, design and file ownership in `docs/plan/MASTER_PLAN.md`, the orchestrator's resume point in `STATE.md`.
- Three agents work from labelled issues: `neon` (Gemini, lane A factory and data), `ikat5-claude` (lane B trade; this is your label), `azm1ne-claude` (the main session: foundation, lane C field, release Z1, and the orchestrator who reviews and merges every PR).
- Every PR: tests first, coverage of new logic at least 80%, lint and types clean, one ticket per PR, under about 400 changed lines, the PR template from `AGENTS.md` with before and after evidence and a "Merge Danger" block.
- CI (`.github/workflows/ci.yml`), frontend job: `npm ci`, `npm run lint` (zero warnings), `npm run typecheck`, `npm test -- --coverage` (Vitest), `npm run build`. Playwright runs locally (`npx playwright test`).

## 2. Open pull requests

| PR | Title | Lane | Files that matter for UI | Status at snapshot |
| --- | --- | --- | --- | --- |
| #59 | [B6] Primary vs secondary sales and returns reports | B | `components/ReportPage.tsx` (new optional `groups` prop), `lib/report.ts` (`GroupOption`, `group` becomes a string), `lib/trade.ts` (two new reports and their groupings), `lib/trade.test.ts`, `app/company/trade/reports/[name]/page.tsx` | Open, CI 1 of 2 checks passing, asked to rebase |
| #62 | [A8] Scale check | A | Backend only: migration `0007_scale_indexes`, `models.py`, `routers/factory.py`, `simulator/erp/scale_*`, tests, `reports/erp_scale.md` | Open, CI 1 of 2 checks passing |

The orchestrator's merge order on #59: B5 (#60, merged), then B7 (#61, merged) and B6 (#59), then A8 (#62).

**What this means for the UI work:** do not touch the four frontend files of #59 until it is merged, then rebase. #62 does not touch the frontend; UI PRs add no migrations, so there is no conflict with it.

## 3. Open issues

| Issue | Title | Labels | Meaning for UI work |
| --- | --- | --- | --- |
| #31 | [Z1] Release: live migration, Kohinoor demo company and live check | `azm1ne-claude`, `release`, `priority:must` | The release the competition demo depends on. Acceptance includes "the SR flow works on a phone" and "simulated numbers carry their badge". UI PRs must never break it; ask the orchestrator for merge slots around it. Blocked only by #27 and #30 at snapshot. |
| #30 | [A8] Scale check | `lane:A`, `neon` | In review as #62. |
| #27 | [B6] Primary vs secondary sales and returns reports | `lane:B`, `ikat5-claude` | In review as #59. |

Other open items from `STATE.md` that touch the UI:

- `e2e/shell.spec.ts` needs geolocation granted in the test context for the SR location gate. If an SR PR touches the gate, fix this in the same PR.
- Advisor confirmations are pending for the configurable numbers (radius 100 m, fence buffer 300 m, wastage 15%, visit tolerance 10 min, ping 60 s). Show them as configured values, never hard-code them in the UI.

## 4. File ownership (plan section 5.1) as it applies to UI files

| Path | Owner | Rule for the UI work |
| --- | --- | --- |
| `components/Shell.tsx` (nav), `lib/nav.ts` | F3 (orchestrator) | Change only with the OK recorded on the `[UI]` issue |
| `components/AlertBell.tsx`, `components/ReportPage.tsx`, `lib/i18n.ts` | F4 (orchestrator) | Same; `ReportPage.tsx` also waits for #59 |
| `components/ui.tsx` | Shared, additive only | Restyle inside, keep every export and prop; the restyle itself needs the recorded OK |
| `app/company/factory/`, `app/production/` | Lane A | Restyle only; no logic changes in their `lib/` files |
| `app/company/trade/`, `app/dealer/` | Lane B | Same |
| `app/company/field/`, `app/sr/` | Lane C | Same |
| `PROGRESS_LOG.md`, `README.md` | Merger | Do not edit |
| `backend/`, migrations, `config/*.yaml` | Various | Out of scope for the UI work |

## 5. Frontend facts

- Next.js 15.5.29, React 19.1.0, TypeScript 5.9.3, Tailwind CSS 4.3.5 (`@import "tailwindcss"` and an `@theme` block in `app/globals.css`), recharts 3.11.3 (used in 4 files), maplibre-gl 6.22.0, h3-js.
- No component library and no icon library: `components/ui.tsx` holds the primitives, `components/Icon.tsx` a hand-drawn set of 21 icons.
- The brand blue lives in `teal-*` classes: `globals.css` remaps the whole `teal` scale to royal blue and navy. 24 files use `teal-*`.
- Fonts: Inter through `next/font`. "Noto Sans Bengali" is named in `--font-sans` but never loaded.
- No dark mode (no `dark:` classes). Out of scope unless everything else is done.
- 38 `<select>` elements and 12 `<input type="date">`, all native.
- Tests: 13 Playwright specs in `e2e/` using `getByTestId` 232 times, `getByRole` 48, `getByText` 28, `getByLabel` 26; 168 `data-testid` attributes in `src/`. `selectOption` appears in `app.spec.ts`, `cash.spec.ts`, `factory-production.spec.ts` (3), `live.spec.ts` (3, including the product picker `data-testid="product"`), `shell.spec.ts` (report grouping) and `trade.spec.ts`. Vitest unit tests sit next to the logic in `src/lib/`.
- Languages: SR and dealer pages in Bangla (default) and English, kept in `localStorage`; management and production pages in English.
- Hosting: Render free plan (512 MB; the API serves one request at a time), so pages must stay light and show loading states (NFR-10).

## 6. Routes by role

- **Public:** `/`, `/signin`
- **Management (`company_user`):** `/company` (dashboard), `/company/forecast`, `/company/hotspots`, `/company/distribution`, `/company/targets`, `/company/routes`, `/company/inventory`, `/company/factory`, `/company/factory/stock`, `/company/factory/targets`, `/company/trade`, `/company/trade/cash`, `/company/trade/dealers`, `/company/trade/lifting`, `/company/trade/reports/[name]`, `/company/field`, `/company/field/routes`, `/company/field/salesmen`, `/company/field/live`, `/company/field/attendance`, `/company/field/breaches`, `/company/field/visit-time`, `/company/upload`, `/company/weekly`, `/company/setup`, `/company/alerts`, `/company/about`
- **Production:** `/production`
- **Dealer:** `/dealer`, `/dealer/cash`, `/dealer/map`
- **SR:** `/sr`, `/sr/shops`, `/sr/shops/order`
- **Admin:** `/admin`, `/admin/companies/[id]`, `/admin/data`

## 7. Audit: what to fix, with evidence

Seen on the live site (https://smartsales-web.onrender.com) and in the code at the snapshot. `slop-scan.sh` reproduces most of these.

### Home page

1. **The hero is faded and the journey is missing at first paint.** Every block has `data-reveal` (opacity 0 plus a 3D offset until an IntersectionObserver fires). Evidence: `before/landing-desktop-first-paint.jpg` against `before/landing-desktop-after-2s.jpg`. Fix: no reveal above the fold; content visible on the first frame.
2. **The facts row drops to "0" after load.** The server HTML has the real numbers, but after hydration `Count` sets every value to 0 and counts up only when the row scrolls into view, so the accessibility tree read "0 CSV files to start" at the snapshot. Fix: keep the real numbers; NumberFlow only for later changes.
3. **Fade-up on every section** (17 `data-reveal` blocks), **floating cubes** in the final call to action, a **pulsing glow ring** on the last journey scene, **3D tilt on hover** on the feature cards, a **tech marquee** ("Built on open data"), **two grids of six identical icon cards**, and an unused **blue-to-violet gradient text** class. All on the ban list.
4. **Uppercase letter-spaced captions** ("BUILT ON OPEN DATA AND PROVEN METHODS") and **text of 9 to 10 px** inside the mock screens.
5. **Hover lifts** (`hover:-translate-y-0.5`) without a `(hover: hover)` gate: they stick after a tap on phones.
6. **Keep:** the headline, the isometric journey, the navy and marigold palette, the three real-looking product showcases (forecast, hotspots, route), the honest trust points.

### App-wide (from `components/`)

7. **Eyebrow labels:** "IN SHORT" in `Page`, `Stat` labels, every table head (`ui.tsx`, `admin/page.tsx`, `inventory`, `trade/lifting`, `distribution`, `factory`, `routes`), and "STEP 1 OF 2" on the dashboard.
8. **Inputs at 14 px** (`inputCls` uses `text-sm`): iPhones zoom the page when an SR or dealer taps a field.
9. **Source badge text at 10 px** and a tooltip that opens on hover or focus only: hard to read and hard to open on a phone (`Tag.tsx`).
10. **Loading is a pulsing text box**, so the page jumps when data arrives (`Loading` in `ui.tsx`).
11. **Errors show the raw message** with no next step and no retry (`ErrorBox`).
12. **`Details` uses `+` and `−` text** as its icon.
13. **Toasts are hand-made** in `AlertBell.tsx` (portal, timers): move to Sonner.
14. **Management navigation** is one row of 11 items that scrolls sideways, plus a second row of tabs for Factory and Field. Hard to scan for a first-time user.
15. **Em dashes in UI text** (`ProductionWorkspace.tsx`, `upload/page.tsx`, `factory/page.tsx`, `factory/stock/page.tsx`, `dealer/page.tsx`, `field/page.tsx`, `lib/excelImport.ts`) and a typed `✓` in status chips (`company/page.tsx`, `upload/page.tsx`).
16. **Bangla font not loaded** (see section 5).

### Sign-in

17. Already clean (`before/signin-*.jpg`). Refine only: format hint under the field, plain-word errors, progress on the button.
