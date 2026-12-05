# SmartSales BD

A planning assistant for FMCG distributors and manufacturers in Bangladesh. It helps a regional sales manager decide three things:

1. **Coverage:** which shops each salesman visits, and on which days.
2. **Targets:** how much each shop and salesman should sell next month, and why.
3. **Production:** how much of each product to make for the next two months.

The system suggests; a manager approves before anything reaches the field. Every number says what it is (past target, actual sales, forecast, approved target or feasible production), for which period, in which unit and from which source. Estimates show their likely range and how confident the model is.

This repository is the web frontend. It runs on its own with a mock backend, so you can try it without a server.

![Overview page with what needs attention and the key numbers](docs/screenshots/overview.png)

| Territories on a map, with a list for every map action           | Monthly targets with range, confidence and review state                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| ![Territory map and list](docs/screenshots/territories.png)      | ![Target table](docs/screenshots/targets.png)                                                          |
| **Approval: checklist, comparison with the live plan, decision** | **Demand forecast with likely range**                                                                  |
| ![Plan approval page](docs/screenshots/approval.png)             | ![Forecast page](docs/screenshots/forecast.png)                                                        |
| **KPI trends, dark mode**                                        | **Salesman's day on a phone, in Bangla**                                                               |
| ![KPI page in dark mode](docs/screenshots/kpis-dark.png)         | <img src="docs/screenshots/today-bangla-mobile.png" alt="Today view on a phone in Bangla" width="300"> |

## What is in it

- **Data intake:** upload shops, products, sales and stock as CSV or Excel. Every row is checked before import; formulas are kept as plain text.
- **Territories and routes:** a map that can handle 720,000 shops through vector tiles, workload balance, a route calendar, daily routes and visits that do not fit.
- **Targets:** a suggested target for every shop with the reasons behind it, how the number was built step by step, and changes by people that always need a reason.
- **Forecast and production:** demand forecasts with ranges, net requirement per product and what the factory can make, plus low, expected and high scenarios.
- **Plans:** versions, comparison, an approval checklist, publishing and restoring. Nothing goes live without a manager.
- **Reports:** fairness across districts, urban and rural, and shop types; KPIs for travel, workload, forecast accuracy and trust in suggestions.
- **Audit log, background jobs, restricted exports, settings** and a **Today** view for salesmen that also works offline.
- **English and Bangla**, with Bangla or Latin digits and lakh/crore grouping; light and dark mode; works with the keyboard and at phone width.

Built with React 19, TypeScript, Vite, TanStack Router, Query and Table, Tailwind CSS with shadcn/ui on Base UI, MapLibre with deck.gl, ECharts, React Hook Form with Zod, i18next, Orval and MSW. Tested with Vitest, Testing Library, Playwright and axe.

## Run it

Needs Node 22 (`nvm use`) and pnpm (`corepack enable`).

```sh
pnpm install
pnpm dev
```

Open the address Vite prints and sign in. The password is `demo1234` for everyone.

| Account            | Sees                                                      |
| ------------------ | --------------------------------------------------------- |
| `manager@demo.bd`  | Everything except settings. The main user.                |
| `owner@demo.bd`    | Everything. Belongs to two companies, so picks one first. |
| `planner@demo.bd`  | Prepares plans, cannot approve them.                      |
| `salesman@demo.bd` | Their own day, route and targets. Try it at phone width.  |
| `admin@demo.bd`    | Uploads, audit log and settings.                          |
| `auditor@demo.bd`  | Reads everything, changes nothing.                        |

Demo data is a fixed sample of 50,000 shops standing in for 719,817. It lives in the page's memory: **a reload starts it afresh.** "Today" in the demo is 6 December 2026.

To see a special situation, use the demo panel at the bottom of the sidebar or add `?scenario=` to the address: `low_confidence_shop`, `infeasible_territory`, `job_cancelled`, `job_fallback`, `forbidden_territory`, `upload_formula_injection`, `upload_bad_schema`, `eid_in_m2`, `plan_conflict_409`, `slow_network`, `offline`.

## Commands

| Command             | What it does                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------- |
| `pnpm dev`          | Development server                                                                        |
| `pnpm build`        | Production build in `dist`                                                                |
| `pnpm typecheck`    | TypeScript, strict                                                                        |
| `pnpm lint`         | ESLint, including the import rules between folders                                        |
| `pnpm test`         | Unit and component tests                                                                  |
| `pnpm test:e2e`     | Playwright flows and accessibility checks (`pnpm exec playwright install chromium` first) |
| `pnpm generate:api` | Rebuilds the API client from `contracts/openapi.yaml`                                     |

## Connect a real backend

Copy `.env.example` to `.env.local`. The values are read at build time.

| Variable            | Meaning                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `VITE_API_MODE`     | `mock`: no server. `real`: no mocks. `hybrid`: mocks answer only for domains not listed below.           |
| `VITE_REAL_DOMAINS` | Hybrid only. Comma-separated tags from `contracts/openapi.yaml`, plus `tiles`. Example: `auth,me,config` |
| `VITE_API_BASE_URL` | Must end in `/api/v1`.                                                                                   |
| `VITE_TILES_URL`    | Vector tile root. The app asks for `{root}/shops/{z}/{x}/{y}` and `{root}/territories/{z}/{x}/{y}`.      |

`contracts/openapi.yaml` is the agreement with the backend. What the server has to do beyond the schemas:

- Keep the refresh token in an httpOnly cookie. The access token stays in memory and goes out as a `Bearer` header, for API and tile requests alike.
- Send an `ETag` for single resources and answer `409` when `If-Match` is out of date. The app then offers the latest version and never overwrites.
- Send errors as `application/problem+json`.
- **Check permissions on every request.** The app hides what a role cannot do, but that is only a convenience.

If API or tiles are on another origin, allow credentials for it in CORS and expose the `ETag` header.

## How the code is organised

```
contracts/        OpenAPI contract
public/locales/   Text in English and Bangla, one file per feature
src/app/          Startup, router, shell (sidebar, top bar), service worker
src/routes/       One thin file per page: address, search parameters, permission, component
src/features/     One folder per area of the product
src/entities/     Things several features need: session, plan selection, territories, products, jobs
src/shared/       UI kit, tables, charts, maps, formatting, permissions, API client
src/mocks/        Mock backend and demo data
tests/e2e/        Playwright tests
```

Rules that lint enforces: features never import each other, and imports only go down this list. `src/shared/api/generated` is never edited by hand.

Rules that people have to keep:

- Show business numbers with `NumberWithMeta`, which states type, period, unit and source. Never add different types together.
- Every text goes through `t()`, in both languages. A test fails when a key is missing in one of them.
- Filters live in the address, so a page can be shared and the back button works.
- Fetch only through a feature's `api.ts`.

## Offline use

In `real` mode the build is an installable app. The service worker saves the shell, and API answers for up to 24 hours. Query results are also kept in IndexedDB. Sign-in, jobs, exports and the audit log are never saved by the service worker. Signing out, an expired session and switching company delete the saved data.

Answers that come from the saved copy are marked, so the app shows the offline banner and the time they were saved. Changes need a connection; there is no queue for later.

In `mock` and `hybrid` mode the mock worker owns the address, so the installable app is off. A browser allows only one worker per address.

## Before you merge

- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build` pass
- [ ] `pnpm test:e2e` passes, and a new page is listed in `tests/e2e/a11y.spec.ts`
- [ ] A changed contract comes with a regenerated client and matching mock handlers
- [ ] New text exists in English and Bangla, and the page was looked at in Bangla
- [ ] The page was looked at at phone width and in dark mode, and works with the keyboard
- [ ] New routes have a permission guard, and a salesman cannot open company pages
- [ ] Nothing is published, overwritten or deleted without a person confirming it
- [ ] Changes that need a reason ask for it, and it reaches the audit log
- [ ] Ranges and confidence are shown wherever a number is an estimate
- [ ] The first load stays under 300 KB of gzipped JavaScript (`index-*.js`); maps and charts stay in their own files

## Data sources

District borders: geoBoundaries gbOpen BGD ADM2 (BBS, OCHA ROAP), CC BY 3.0 IGO. Keep the credit on the map. To rebuild the file, run `node scripts/build-geo.mjs <download.geojson>`.

Shops, people, products and sales in the demo are invented.

The Territories map uses [OpenStreetMap](https://www.openstreetmap.org/copyright) street
tiles for roads, rivers and place names, with the demo territories and shops drawn on top.
An internet connection is needed for street tiles; the bundled district outlines remain
underneath if tiles cannot load. Tile requests send the viewed geographic area to
OpenStreetMap, without shop data or API credentials. Street tiles use the browser's normal
HTTP cache and are not downloaded for offline use. For a larger deployment, use a tile
provider sized for your traffic, following the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
