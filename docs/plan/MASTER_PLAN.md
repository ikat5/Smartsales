# SmartSales FMCG ERP upgrade: master implementation plan

Source: [*SmartSales FMCG ERP — Software Requirements Specification*](../srs/SRS.md) (20 Dec 2026), referred to below as **SRS**.
Base code: `ikat5/Smartsales` `main` at `8ee6ac5` (20 Dec 2026).
Status: **approved 20 Dec 2026.** Tickets are GitHub issues labelled `foundation`, `lane:A`, `lane:B`, `lane:C` and `release`.

How to read this plan:

- Section 1 lists what the current code really does, checked line by line against the SRS "built" claims.
- Section 2 records every decision taken from the SRS open questions (team accepted the defaults on 20 Dec 2026).
- Sections 3–7 describe the design: data, roles, shared rules, the three lanes.
- Section 8 is the traceability matrix: **every SRS ID maps to a ticket or to an explicit "won't" with a reason.** If an ID is missing from section 8, the plan is wrong.
- Section 9 is the ticket list with blocking edges, ready for `/to-tickets`.

---

## 1. Current state (verified in code, not taken from the SRS)

| Area | What the code has | Verdict vs SRS section 7 |
| --- | --- | --- |
| Stack | FastAPI (`backend/app`, 8 routers: admin, auth, company, costs, engines, geo, products, uploads), pure engines in `backend/engines`, Next.js 15.5 frontend (`frontend/src/app`), PostgreSQL + PostGIS + H3 on Neon, Render free plan (512 MB, API serves one request at a time). | Matches SRS 2.3 |
| Schema | Alembic `0001`–`0005`, one linear chain. Company-owned rows carry `company_id`; public reference rows have `company_id IS NULL`. Every fact row carries `source_tag` (`real`, `estimated`, `simulated`, `quote_needed`, `benchmark`). | — |
| Roles | `admin`, `company_user` only (`app/security.py`). An admin passes `?company_id=` and acts on any company (`scope()`). | NFR-02 conflict confirmed |
| Uploads | CSV only (`app/uploads.py`): kinds `shops, products, sales, stock, salesmen, visits`. `openpyxl` is installed but unused; no `.xls` reader. Sales accept a `date` column and are summed into Monday weeks. | FR-DAT partial: confirmed |
| Update window | Admin sets `interval_days` 0–90 per company (`admin.py` `WindowIn`), default 0 = no limit. Daily sales are kept in `sales_daily` and summed into `sales_weekly`. | FR-DAT-03 mostly built (see A6) |
| Products | `sku, name, category, pack_type, mrp, ptr, cogs, case_size, weight_g`. `case_size` = pieces per carton. | Enough for cartons |
| Shops | Name, type, tier, admin unit, H3, point geometry. **No shopkeeper name, no mobile, no route.** | FR-ORD-02 gap |
| Salesmen | `ext_id, name, base_union_or_ward_id`. **No mobile number.** | FR-CHK-01 gap |
| Visits | `salesman_id, shop_id, visit_ts, productive, lines`. **No departure time, no planned minutes.** | FR-VST gap |
| Targets engine | Per shop x product monthly targets, tiers, headcount per union/ward, territories (`engines/targets.py`). **No way to set a target per salesman per product by hand.** | SRS says FR-TGT-01 "built": **actually partial** |
| Routes engine | OR-Tools VRPTW per salesman-day over the engine's own territories, weekly cycle of 6 day-beats; routes page selects "Salesman (territory)". | FR-RTE-01/02 built for engine territories |
| Distribution engine | HiGHS MILP over courier, local distributor, warehouse (rent, build, shared 3PL, full 3PL) per place. | FR-LOG-01..06 built |
| Hotspots engine | Gi*, Moran's I, HDBSCAN on H3 cells. | FR-HOT-01 built |
| Inventory engine | Shop stock, stock-out risk, overstock, holding cost from `holding_pct_year`. **Shop level only.** | FR-STK-05 company level: gap |
| Tests | pytest needs a `DATABASE_URL` with ETL reference data (admin units etc.); `world` fixture makes two throwaway companies and proves separation. Playwright `e2e/app.spec.ts`, `e2e/live.spec.ts`. | — |
| CI | **None** in the GitHub repo. | Gap (F3) |
| Language | English only (README "Known limits"). | — |
| Positioning | The original master prompt (section 1) sold SmartSales as a planning layer "with no app rollout". This upgrade adds execution features (SR app, dealer portal). That is a product change, accepted by the SRS. | — |

Client data on disk (`kohinoor data/`, **not in git**):

- `12. Effective Ex.Fac.Price (December - 2026).xls`: sheet "Price List", about 80 products. Two header rows (column names, then units). Columns: S.L, name, weight (`75 GM`, `170 ML`), pack (pieces per carton), ex-factory price per carton and per piece, effective ex-factory price, trade price per carton and per piece, MRP as text (`Tk. 55.00`). **No SKU code.**
- `Order Format (Update October-2026).xls`: the distributor order sheet. Two side-by-side column blocks of `SL | Product Name | WT | Pack | Ctn`. The SL is a 4-digit code with leading zeros (`0227`), sometimes stored as a number (`1501.0`).
- Still missing: the stock-in-cartons sheet promised in SRS 6.1 (open question 14).

---

## 2. Decisions (SRS open questions, defaults accepted 20 Dec 2026)

Items marked **(confirm with advisor)** are our interpretation; build them configurable so a "no" is a config change.

| # | SRS open question | Decision |
| --- | --- | --- |
| 1 | Client and product scope | ERP modules are category-agnostic. Geography stays Sylhet Division (all public data is Sylhet). No hotspot profile work. |
| 2 | Build scope | **Must:** production, company stock, dealers and lifting, SR orders and delivery, failed pushes and returns, geo-fence, start-point check-in, Excel import, reports for those. **Should:** shop visit time (C6), SR targets (A7). Nothing is "Could"; built engines get no new work. |
| 3 | Attendance method | Phone check-in at the market's starting point (merged with FR-CHK). The `method` column allows `fingerprint`/`iris` later. **Limit:** attendance covers SRs only; production manpower is a head count (Q12). |
| 4 | How SRs are tracked | GPS from the browser (Geolocation API) on a mobile web page inside the existing Next.js app (`/sr`). Not a native app. **Limit:** tracking runs only while the page is open in the foreground. **Location permission is mandatory (user, 20 Dec 2026):** the `/sr` page asks for it on first open and shows nothing else until it is granted. If the SR denies or later revokes it, the page switches to a blocking screen that explains how to turn it back on; check-in, orders and every other action stay disabled until it is back. The server enforces it too: a check-in or ping without a coordinate is rejected, so `attendance.point` and `location_pings.point` are NOT NULL. |
| 5 | Platform admin access | Admin **cannot** read or act on company business data. Admin keeps company and user management, update window, data deletion and the metadata view (users, upload list, engine run status). |
| 6 | Company stock | Build a company stock ledger per product in cartons. |
| 7 | Shop link by mobile / MAC | **Won't do** FR-TRK-05. Phones randomise their Wi-Fi MAC and browsers cannot read it; tracking shopkeeper phones breaks NFR-04. Shops are placed on the map by their own lat/lon. |
| 8 | Geo-fence shape | One fence **per market**. Default fence = buffered convex hull of the market's route shops (buffer `fence_buffer_m`, default 300 m, **confirm with advisor**); a GeoJSON upload replaces it. No drawing tool. Working hours **per market** (`work_start`, `work_end`). |
| 9 | Planned visit time | One company-wide value, default 20 min. Alert when actual < planned − tolerance or > planned + tolerance; tolerance default 10 min, which reproduces the SRS examples (10 and 30 min). **(confirm with advisor)** |
| 10 | Returns | Both dealer and SR can enter a return. Reason from a fixed list in `config/erp.yaml`, plus a free note. Proposed list **(confirm with advisor)**: damaged, expired or near expiry, no demand, price too high, competitor product preferred, wrong item or quantity, shop closed, other. |
| 11 | Cash in / cash out | Dealer's money with the company: cash in = dealer payment received, cash out = refund or credit to the dealer. Total sales = lifting value of the day; total delivery = cartons lifted that day. |
| 12 | Production detail | Recorded **per day** (one production day per company per date). No fixed recipe. Manpower = head count. Wastage is per day (input kg − output kg), not per product. |
| 13 | Delivery timing | `delivery_day` defaults to order day + 1; the dealer may change it. |
| 14 | Data hand-off | Price list and order format received. **Person task, not a ticket:** chase the stock-in-cartons sheet. Until it arrives, opening stock is imaginary and tagged `simulated` (SRS 6.3). |
| 15 | Unclear recording parts | **Person task:** someone who speaks to the advisor re-listens to L95, L113–L125, L215–L217. Any new requirement gets a new ticket. |
| — | Bangla | SR pages and the dealer print-out in Bangla and English, Bangla default, toggle kept in `localStorage`. Management pages stay English. |
| — | Client data in a public repo | The repo is **public**. Kohinoor's price files are never committed. Tests use made-up fixtures in the same layout. |

Other numbers this plan introduces (all in `config/erp.yaml`, each with `value, unit, source, as_of, tag` per master-prompt rule 5, `tag: estimated`, **confirm with advisor**): start-point radius 100 m, ping interval 60 s, high-wastage threshold 15 %, fence buffer 300 m, report response target p95 < 2 s.

---

## 3. Data design (all in migration `0006`, ticket F1)

Rules for every new table: `company_id` NOT NULL with `ON DELETE CASCADE`, `source_tag` NOT NULL, an index starting with `company_id`, a tenancy test. Quantities to/from the company are **cartons** (numeric, fractions allowed); shop orders are **pieces**; conversion uses `products.case_size`.

| Table | Columns (main) | SRS entity (6.4) |
| --- | --- | --- |
| `raw_materials` | id, company_id, code, name, unit (default `kg`) — unique (company_id, name) | Raw material |
| `production_days` | id, company_id, day, manpower (int), note, entered_by — unique (company_id, day) | Production entry |
| `production_inputs` | production_day_id, raw_material_id, kg | Production entry |
| `production_outputs` | production_day_id, product_id, cartons, kg | Production entry |
| `stock_adjustments` | id, company_id, day, product_id, kind (`opening`, `damaged`, `count`), cartons, note | Company stock ledger |
| `dealers` | id, company_id, code, name, area, phone, address — unique (company_id, code) | Dealer / distributor |
| `liftings` | id, company_id, day, dealer_id (nullable: client delivery files may lack the dealer), product_id, cartons, amount | Lifting / dispatch |
| `dealer_cash` | id, company_id, day, dealer_id, cash_in, cash_out, note | Dealer cash book |
| `markets` | id, company_id, name, dealer_id (nullable), start_point (Point), start_radius_m, fence (Polygon, nullable), fence_source (`auto`, `upload`), work_start, work_end, closed_days, haat_days (weekdays, Monday = 0) | Market |
| `routes` | id, company_id, market_id, name | Route |
| `route_shops` | company_id, route_id, shop_id, seq — PK (route_id, shop_id) | Route |
| `shops` (+cols) | owner_name, phone | Shop |
| `salesmen` (+cols) | phone — unique (company_id, phone); dealer_id (nullable, since `0010`: the dealer who plans the days) | SR |
| `sr_assignments` | company_id, day, salesman_id, market_id — PK (salesman_id, day) | SR |
| `dealer_day_plans` | dealer_id, day, company_id, saved_at, confirmed_by (empty = the night rule) — PK (dealer_id, day); see ADR 0003 | Day plan |
| `sr_day_shops` | salesman_id, day, shop_id, route_id, company_id, reasons (jsonb) — PK (salesman_id, day, shop_id) | Day plan |
| `shop_ledger` | id, company_id, dealer_id, shop_id, day, paid, due_added, promised_day, closed_at, note, client_key (unique per company), entered_by, entered_role | Shop dues |
| `delivery_trips`, `stock_moves`, `sr_closings` | since `0011`: each delivery try, each stock move of a dealer, each day closing of a salesman; see ADR 0004 | Orders, stock, money |
| `visits.client_key` | since `0012`: the key of a visit made without internet; see ADR 0005 | Offline |
| `product_prices`, `lifting_receipts`, `shop_messages`, `record_photos` | since `0013`: prices with a start day, the dealer's count of a lifting, messages of shops about money, photos of deliveries and returns; see ADR 0006 | Orders, stock, money |
| new columns | since `0013`: `products.discontinued_on`, `shops.credit_limit`, `shops.closed`, `visits.outcome`, `visits.followup_day`, `delivery_trips.lon`, `delivery_trips.lat`, `users.news_seen_at` | Orders, stock, money |
| `push_devices` | since `0014`: user_id, token (unique), lang, pushed_at; the phones that get news while the app is closed; see ADR 0006 | Notifications |
| `sr_targets` | company_id, salesman_id, product_id, month, target_qty — PK (salesman_id, product_id, month) | SR |
| `orders` | id, company_id, order_no, salesman_id (nullable since `0009`: a shop ordered itself), shop_id, route_id, dealer_id, order_day, delivery_day, status (`requested`, `placed`, `delivered`, `part_delivered`, `cancelled`), visit_id, client_key (unique per company) | Order |
| `order_events` | id, company_id, order_id, ts, status, actor_id, actor_role, reason, detail (jsonb) | Order |
| `shop_applications` | id, company_id, user_id, shop_id (after approval), what the owner wrote, point, area, market_id, dealer_id, salesman_id, due_day, status (`pending`, `assigned`, `visited`, `approved`, `rejected`), photos | Shop request |
| `shop_verifications` | id, company_id, application_id, salesman_id, visited_at, point, distance_m, checklist, note, photos | Verification visit |
| `shop_application_events` | id, company_id, application_id, ts, kind, actor_id, actor_role, reason, detail | Shop request |
| `order_lines` | order_id, product_id, qty, unit_price, delivered_qty (nullable) | Order, Delivery |
| `deliveries` | order_id (PK), delivered_at, amount_collected, entered_by | Delivery and return |
| `failed_pushes` | id, company_id, day, salesman_id, shop_id, product_id, qty, order_id (nullable), visit_id | Failed push |
| `returns` | id, company_id, day, shop_id, product_id, qty, reason, note, order_id (nullable), entered_by, entered_role (`dealer`, `sr`) | Delivery and return |
| `attendance` | company_id, salesman_id, day, checked_in_at, method (`phone_checkin`), status (`on_time`, `late`), point, distance_m — PK (salesman_id, day) | Attendance |
| `location_pings` | id (bigserial), company_id, salesman_id, ts, point, accuracy_m — index (company_id, salesman_id, ts) | Location ping |
| `visits` (+cols) | left_at, planned_min, order_id, arrive_point, distance_m. The existing table is reused so uploaded and app visits stay one dataset (master-prompt rule 3). | Shop visit |
| `alerts` | id, company_id, day, ts, kind (`geofence_exit`, `late_arrival`, `on_time_arrival`, `visit_short`, `visit_long`, `failed_push`, `high_wastage`), salesman_id, market_id, route_id, detail (jsonb), seen_at | (NFR-06, NFR-08) |
| `users` (+cols) | phone (unique), salesman_id, dealer_id, shop_id; role adds `production`, `dealer`, `sr`, `shop` | — |

Migration `0009` (27 Dec 2026) relaxes one existing column, `orders.salesman_id`, from required to nullable. It is the only exception to rule 1 below; old code and rows keep working.

Derived, never stored (single source of truth):

- **Wastage** per day = Σ inputs.kg − Σ outputs.kg; % = wastage / Σ inputs.kg.
- **Company stock ledger** per product per day: opening (`stock_adjustments.opening`, then yesterday's closing) + produced (`production_outputs.cartons`) + returned (`returns.qty / case_size`) − sold (`liftings.cartons`) − damaged (`stock_adjustments.damaged`) = closing. A `count` adjustment resets closing to the counted value.
- **Secondary sales** = Σ order_lines.delivered_qty × unit_price. **Primary sales** = Σ liftings.amount.
- **Visit duration** = left_at − visit_ts.

Company settings (overrides of `config/erp.yaml`) live in `companies.profile` (jsonb, already exists), so no settings table.

F1 decisions that refine the table above (20 Dec 2026):

- Child tables (`production_inputs`, `production_outputs`, `order_lines`, `deliveries`) also carry `company_id` and `source_tag`, so the tenancy rule and the generic walker hold for every new table.
- `users.email` becomes nullable (SRs and dealers sign in by phone), guarded by `ck_users_email_or_phone`: a user has an email or a phone. The downgrade fails on purpose while phone-only users exist.
- `users.salesman_id` / `dealer_id`, `orders.visit_id`, `failed_pushes.visit_id` and `visits.order_id` are `ON DELETE SET NULL`: a visits upload deletes and re-inserts visits, and a deleted salesman or dealer row must never delete a login.
- "Delete all my data" (`routers/company.py` `COMPANY_TABLES`) now deletes the ERP tables first, derived from the models in reverse foreign-key order.
- Defaults live in the database (`server_default`), so raw-SQL inserts from the lanes need not repeat them.

Migration rules (all lanes):

1. Migrations are **additive only** (new tables, new nullable columns, new indexes). No drops or renames during this upgrade.
2. Exactly one Alembic head. CI fails on two heads. A lane that needs a later migration rebases on `main` and sets `down_revision` to the current head before review.
3. Because migrations are additive, the merger runs `alembic upgrade head` on the live Neon branch **before** merging the PR, so the live API never runs new code against an old schema.

---

## 4. Roles and access (ticket F2)

| SRS user class (2.2) | Role | Sees and does |
| --- | --- | --- |
| Company management | `company_user` (existing) | Everything of its company: settings, master data, all reports, alerts, live map. |
| Analyst | `company_user` | Same as management. The SRS gives the analyst no different permissions, so no new role. |
| Production staff | `production` | `/production`: raw materials, daily production entry, damaged stock entry. No sales data. |
| Dealer / distributor | `dealer` (user has `dealer_id`) | `/dealer`: own orders, print, delivery, returns, own markets map, own lifting and cash history. Nothing of other dealers. |
| SR | `sr` (user has `salesman_id`) | `/sr`: own day only: check-in, market, routes, shops, orders, failed pushes, returns. |
| Shop owner | `shop` (user has `shop_id` after approval) | `/shop`: own request and its status, own orders; can order only after approval. See [ADR 0002](../adr/0002-one-company-per-site-and-shop-sign-up.md). |
| Platform admin | `admin` | Companies, users (all roles), update window, delete data, metadata. **No company business data** (decision 5). |

Login: `POST /auth/login` accepts an email **or** a mobile number in the same field. SRs and dealers usually have no email.

Every new endpoint declares its allowed roles. Tests prove: company A cannot read B; dealer X cannot read dealer Y's orders; SR X cannot read SR Y; admin gets 403 on company business endpoints.

---

## 5. Shared rules for all three agents

### 5.1 File ownership (prevents merge conflicts)

| Path | Owner | Rule for others |
| --- | --- | --- |
| `backend/app/models.py`, `backend/alembic/versions/*` | F1 | Additive changes only, in a lane PR that rebases first (section 3 rules). |
| `backend/app/main.py` | F3 | Lanes never edit it: F3 registers `routers/factory.py`, `routers/trade.py`, `routers/field.py`, `routers/reports.py`. |
| `backend/app/uploads.py` | F3 | F3 turns `load()`'s if/elif chain into a `LOADERS` registry; lanes register their kinds in their own module. |
| `frontend/src/components/Shell.tsx` (nav) | F3 | F3 adds every new nav entry and empty pages; lanes fill the pages. |
| `frontend/src/components/ui.tsx` | shared | Additive only. Prefer lane-local components. |
| `config/erp.yaml` | F1 | Lanes may add keys at the end of their own section. |
| `PROGRESS_LOG.md`, `README.md` | merger | Agents don't edit them. The merger appends one progress entry per merged PR (master-prompt rule 10). |
| Lane A | `routers/factory.py`, `app/factory/`, `frontend/src/app/company/factory/`, `frontend/src/app/production/`, `simulator/erp/factory.py`, `tests/test_factory_*.py`, `e2e/factory.spec.ts` | |
| Lane B | `routers/trade.py`, `app/trade/`, `frontend/src/app/company/trade/`, `frontend/src/app/dealer/`, `simulator/erp/trade.py`, `tests/test_trade_*.py`, `e2e/trade.spec.ts` | |
| Lane C | `routers/field.py`, `app/field/`, `frontend/src/app/company/field/`, `frontend/src/app/sr/`, `simulator/erp/field.py`, `tests/test_field_*.py`, `e2e/field.spec.ts` | |

### 5.2 Branches, PRs, review, merge

- One ticket = one branch = one PR. Branch `lane-a/A1-production-entry`; PR title `[A1] Production day entry`; body starts with `Closes #<issue>` and lists the SRS IDs it delivers.
- PR body follows the template in `AGENTS.md` (Summary, Evidence before/after, Merge danger).
- Before asking for review: rebase on `main`, CI green, one Alembic head, screenshots for any UI.
- Review happens in the main session: spec check (does it do what the ticket says, every listed SRS ID) and standards check (`AGENTS.md`). Then squash-merge. The merger migrates the live Neon branch first when the PR has a migration.
- No agent merges its own PR. No force-push to `main`.

### 5.3 Databases

- Live site: Neon **main** branch. Only the merger migrates it.
- Each agent works on its own Neon branch made from main (`dev-lane-a`, `dev-lane-b`, `dev-lane-c`), which carries the ETL reference data the tests need.
- CI makes a temporary Neon branch per run and deletes it afterwards.

### 5.4 Definition of done (every ticket)

1. Every SRS ID in the ticket works as its acceptance criteria say.
2. The engineering practices in `AGENTS.md` are followed: tests written first, unit tests for every rule and calculation (the ticket's "Unit tests" list is the minimum), integration tests for every endpoint including tenancy and role tests (NFR-01), coverage ≥ 80 % on new logic, lint and types clean.
3. Every new number carries a `source_tag` and shows the existing source badge (NFR-09); demo data is `simulated`.
4. Every new page has a loading state and an error state (NFR-10) and works at 360 px width.
5. The lane's demo seeder (`simulator/erp/<lane>.py`) fills the new tables for the demo company.
6. One Playwright smoke test per new page group, in the lane's own spec file.
7. CI green, rebased, one Alembic head, no edits to files the lane doesn't own (5.1).

---

## 6. Foundation tickets (one implementer, sequential, everything else waits for F1–F3)

### F1. ERP schema, models and config — blocks everything
- Migration `0006` with every table and column in section 3, PostGIS geometry columns with SRID 4326, indexes per section 3.
- SQLAlchemy models in `models.py`.
- `config/erp.yaml` with every value in section 2 (return reasons, radius, ping interval, wastage threshold, fence buffer, planned visit, tolerance).
- A generic tenancy test that walks every new table and proves company A's rows are invisible to B.
- **Accept:** `alembic upgrade head` and `downgrade -1` both work on a fresh Neon branch; the existing pytest suite still passes.

### F2. Roles, phone login, admin rule — blocked by F1
- Roles `production`, `dealer`, `sr`; `users.phone`, `salesman_id`, `dealer_id`; `require_role(...)` dependency.
- Login by email or phone.
- NFR-02: admin gets 403 on company business endpoints. Admin UI loses any "open company data" path. Update `test_admin_api.py` and `test_tenancy.py`.
- Admin "add user" form supports the new roles and links (salesman / dealer pickers).
- **Accept:** role matrix tests from section 4 pass.

### F3. CI, agent docs, lane scaffolding — blocked by F1
- `.github/workflows/ci.yml`: backend job (temporary Neon branch, `alembic upgrade head`, single-head check, `ruff check` on changed files, `pytest` with `pytest-cov`, delete branch); frontend job (`npm ci`, lint, typecheck, Vitest, `next build`). Add the missing dev tools, pinned: Vitest (frontend unit tests), ruff and pytest-cov (a backend dev requirements file). The repo has none of them today. **Needs the repo owner** to add secret `NEON_API_KEY` and variable `NEON_PROJECT_ID` (write access can't add secrets). Check the Neon GitHub Action versions against current docs when writing it.
- `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` already exist (label work queues, engineering practices, PR template). F3 adds the commands for the new tools and any still-valid master-prompt rule they miss.
- `GLOSSARY.md` from SRS 1.4 (SKU, MRP, SR, dealer, lifting, primary/secondary/IMS, market, route, starting point, geo-fence, push, return, wastage, hotspot).
- Register empty routers and pages and the nav entries per role (5.1); `LOADERS` registry in `uploads.py`.
- **Accept:** a dummy PR runs both CI jobs green; new nav entries open empty pages per role.

### F4. Alerts, report frame, Bangla helper, demo seed entry point — blocked by F2, F3
- Alerts API: list (filters: day, kind, SR, market), unread count, mark seen. Writing alerts is a helper the lanes call.
- Management alert bell in `Shell.tsx`: polls every 30 s; red badge (NFR-08); a toast pop-up for `on_time_arrival` (FR-CHK-03).
- Report frame (backend helper + `ReportPage` component): date range, text search (SRS section 4 "searchable"), group by **person** (SR), **area** (market), **region** (district of the shop's admin unit) or **overall** (SRS L297/L299), table, CSV export, loading state.
- `lib/i18n.ts`: Bangla/English strings for `/sr` and `/dealer` only, Bangla default.
- `python -m simulator.erp --company <slug>` calls each lane's seeder (empty stubs for now).
- **Accept:** a test report built on the frame groups and searches correctly; the alert bell shows a seeded alert.

---

## 7. Lanes

Effort: S (< half a day for an agent), M (about a day), L (more than a day). "Blocked by" lists hard blocks only; lanes test against fixture rows, so most cross-lane needs are soft (data appears once the other lane merges).

### Lane A — Factory and data (production, company stock, Excel import, SR targets, scale check)

**A1. Raw materials and daily production entry** — M — blocked by F2, F3
- Raw materials list: add/edit, CSV/Excel upload, search; 100+ items (FR-PRD-02).
- `/production` daily form: date; raw material lines (material, kg) (FR-PRD-03, FR-PRD-05); manpower head count (FR-PRD-06); finished goods lines (product, cartons, kg) (FR-PRD-07). Kg is pre-filled from cartons × `case_size` × `weight_g` when the weight is in grams; editable otherwise (ml products).
- Product picker searches 100+ products (FR-PRD-01).
- One production day per date; editing replaces lines.
- **Accept:** entering 100 kg in and 70 kg out stores both and shows 30 kg wastage on the form.

**A2. Raw material consumption and wastage reports, high-wastage alert** — M — blocked by A1, F4
- RPT-01: daily consumption per raw material (FR-PRD-04), chart and table.
- RPT-02: per day input kg, output kg, wastage kg and % (FR-PRD-08), trend line with direction (rising/falling over the selected period) (FR-PRD-09).
- When a saved day's wastage % exceeds the threshold, write a `high_wastage` alert (FR-PRD-09).
- **Accept:** SRS examples: 100→70 gives 30 kg, 30 %; 200→180 gives 20 kg, 10 %; with threshold 15 % only the first alerts.

**A3. Company stock ledger and delivery rate** — M — blocked by F2, F3
- Ledger per product per day as defined in section 3: opening, sold, closing, damaged, returned (FR-STK-01), in cartons (FR-STK-02).
- Damaged stock entry (production and management roles) and opening stock entry.
- Delivered cartons per product = lifted cartons (FR-STK-03); delivery rate = delivered / produced over the period (FR-STK-04).
- RPT-03 ledger part: page `/company/factory/stock`.
- Seeder: SRS 6.3 example (100 cartons produced, 50 delivered = 50 %).
- **Accept:** ledger arithmetic test on fixture rows from production, liftings, returns and adjustments; the 100/50 example shows 50 %.

**A4. Company stock run-out risk and holding cost** — S — blocked by A3
- Days of cover = closing cartons / average daily lifted cartons (last 28 days); flag products below the delivery lead time (FR-STK-05).
- Holding cost per month = closing cartons × carton cost × `holding_pct_year` / 12, reusing the existing inventory input (no new rate).
- RPT-03 run-out and holding columns.
- **Accept:** unit test with fixed numbers; values tagged `estimated`.

**A5. Excel and raw-file import with column mapping** — L — blocked by F3
- Accept `.xlsx` (openpyxl, installed) and `.xls` (add pinned `xlrd`; the client's files are `.xls`) for every upload kind (FR-DAT-01).
- Header-row step: auto-detect the header row (first row matching most template columns), user can change it (the price list has two header rows).
- Column mapping step: map each template column to a file column; mapping saved per company and kind in `companies.profile` and reused next time (FR-DAT-02).
- Value cleaning: `Tk. 55.00` → 55.00; `75 GM` → `weight_g` 75; `170 ML` → kept in `attrs`, weight empty; numeric codes `1501.0` → `1501`; text codes keep leading zeros (`0227`).
- Products: `sku` optional; missing SKUs get a stable code from name + weight (FR-DAT-04). Price list maps: name, pack → `case_size`, trade price per piece → `ptr`, MRP → `mrp`.
- Fixtures: made-up `.xls`/`.xlsx` files in the Kohinoor layouts (real files stay out of git).
- **Accept:** the fixture price list imports all rows with correct MRP, pack and weight; a second upload reuses the saved mapping without asking.

**A6. Company stock uploads and daily updates** — S — blocked by A3, A5
- Upload kinds `opening_stock` (day, sku, cartons), `damaged_stock`, `company_delivery` (day, sku, cartons, optional dealer code → `liftings` with null dealer) to match the client data in SRS 6.1.
- FR-DAT-03: test that a company with `interval_days = 1` can upload daily sales on consecutive days, and that production, lifting and order entry are not limited by the window. Document it in the upload page help.
- **Accept:** the three templates download and load; the daily-update test passes.

**A7. Targets per SR per product** — M — blocked by F4 (should)
- Management sets a target per SR, product and month (form and CSV/Excel upload) (FR-TGT-01).
- Achievement report: target vs ordered qty vs delivered qty, by person, area, region and overall.
- The existing engine targets (per shop) stay as they are; this page links to them.
- **Accept:** setting 100 pcs and seeding 60 ordered shows 60 %.

**A8. Scale check (NFR-05)** — M — blocked by A3, B6, B8, C5 (run late)
- On a Neon branch, seed 100 products, 100 dealers, 1,500 SRs and 5,000 shop visits a day for 30 days, with pings for those SRs.
- Time every report endpoint; add indexes (one additive migration) where p95 > 2 s.
- Output `reports/erp_scale.txt` with timings before and after.
- **Accept:** every report endpoint p95 < 2 s on the seeded branch, or the gap is written up with its cause.

### Lane B — Trade (dealers, lifting, cash, dealer portal, delivery, returns, sales reports)

**B1. Dealers** — S — blocked by F2, F3
- Dealer list with area and contact (FR-DST-01): add/edit, CSV/Excel upload (kind `dealers`), search; 100+ dealers.
- Link a dealer to the markets it serves (sets `markets.dealer_id`); the dealer's area = its markets (FR-DST-06).
- Create dealer logins (uses F2).
- **Accept:** upload of 100 dealers; a dealer login sees only its own profile.

**B2. Lifting (primary sales)** — M — blocked by B1
- Lifting entry modelled on the Kohinoor order format: pick dealer and date, product list with carton column; amount = cartons × `case_size` × `ptr`, editable (FR-DST-02, FR-DST-03).
- Upload kind `lifting` (day, dealer code, sku, cartons, amount optional).
- Records are primary sales (FR-SAL-01 primary half).
- **Accept:** a 3-product lifting stores cartons and amounts; ledger (A3) shows them as sold once A3 is merged.

**B3. Dealer cash book and daily trade summary** — M — blocked by B2, F4
- Cash entry per dealer per day: cash in, cash out, note (FR-DST-04 cash).
- RPT-05 daily: cash in, cash out, total sales (lifting value), total delivery (cartons lifted) (FR-DST-04).
- RPT-04: lifting per dealer per product per day; today's count of dealers who lifted and the total value (FR-DST-05).
- **Accept:** fixture with 3 dealers, 2 lifting today, shows "2 dealers, ৳X".

**B4. Dealer portal: order inbox and print** — M — blocked by B1, F4
- `/dealer`: orders for the delivery day (default tomorrow), grouped by market and route (FR-ORD-06 receiving side).
- Print view per order (shop, owner, phone, lines, prices, total) and print-all for the day, Bangla by default (FR-ORD-07).
- **Accept:** a dealer sees only its markets' orders; print CSS gives one order per page.

**B5. Delivery and returns at delivery** — M — blocked by B4
- Per order: delivered qty per line (default = ordered), amount collected (FR-ORD-08).
- Kick-back: returned qty per line with reason from the list and a note (FR-RTN-03, FR-RTN-05), stored in `returns` with `entered_role = dealer` (FR-RTN-04 dealer half).
- Order status becomes `delivered` or `part_delivered`; delivered lines are secondary sales (FR-SAL-01 secondary half).
- **Accept:** deliver 8 of 10 with 2 returned "no demand": order is `part_delivered`, secondary value counts 8, a return row exists.

**B6. Primary vs secondary and returns reports** — M — blocked by B2, B5, F4
- RPT-06: primary (lifting value) next to secondary (delivered value) by day, week, product and dealer (FR-SAL-02).
- RPT-10: returns by shop, product, reason, person, area and region, with counts and value.
- **Accept:** fixture numbers reconcile with B2 and B5 tests.

**B7. Dealer map of stores and supply route** — S — blocked by B4 (soft: C1 data)
- `/dealer/map`: the dealer's markets, their shops coloured by route, each route drawn in `seq` order (FR-RTE-03). Reuse the existing road-line helper if it fits; otherwise straight lines with a `shortcut:` comment.
- **Accept:** fixture with 2 routes shows both in order; no other dealer's shops.

**B8. SR order, top-seller and failed-push reports** — M — blocked by F4 (soft: C3 data)
- RPT-07: order value per SR and the market each SR visited today; most-ordered products today (FR-ORD-09, FR-ORD-10).
- RPT-08: first, second and third best-selling products per route (FR-ORD-11).
- RPT-09: failed pushes by product, person, area, region and overall, with count of shops that refused each product (SRS example: 500 shops refused).
- **Accept:** fixture rows give the expected rankings and totals.

### Lane C — Field force (markets, SR app, check-in, tracking, geo-fence, visit time)

**C1. Markets, routes, shops on routes, SR mobile numbers and daily assignment** — L — blocked by F2, F3
- Market: name, dealer, starting point (map click or lat/lon), start radius, working hours (FR-CHK-02, FR-GEO-02).
- Fence per market: auto = buffered convex hull of its route shops; replace by GeoJSON upload (FR-GEO-01).
- Routes in a market, with an ordered shop list (FR-ORD-01); shops get owner name and mobile (FR-ORD-02). Upload kind `route_shops` (market, route, seq, shop_id or new shop fields).
- SR mobile numbers (FR-CHK-01); SR login creation (uses F2).
- Daily SR → market assignment, form and upload kind `sr_assignments` (FR-ORD-03). Since ADR 0003 this is only for salesmen without a dealer; a dealer plans its own salesmen shop by shop.
- Field route view `/company/field/routes`: market fence, start point, route shops in order (base for FR-TRK-04).
- **Accept:** a market with 2 routes of 50 shops each gets an auto fence that contains all its shops; 500 assignments upload in one file.

**C2. SR app shell, start-point check-in and attendance** — M — blocked by C1, F4
- `/sr` mobile layout, phone login, Bangla default, few taps (NFR-07).
- First use: consent screen saying location is shared only during working hours (NFR-03).
- "Check in" sends GPS; inside the start radius → attendance row `on_time` (before `work_start`) or `late` (FR-CHK-03, FR-CHK-04, FR-ATT-01); outside → "not at the starting point", retry.
- Alerts: `on_time_arrival` (toast "Hasan, on the location, on time") and `late_arrival` (red mark) (FR-CHK-03, FR-CHK-04, NFR-08).
- RPT-13 on-time arrival and RPT-14 attendance, by person, area, region.
- **Accept:** check-in 50 m from the start point at 8:55 with work start 9:00 is on time; at 9:10 is late; 500 m away is refused.

**C3. Order taking, failed pushes, SR returns and visit timing** — L — blocked by C2
- Flow: today's market → route → shop → product list → quantities → submit (FR-ORD-04, FR-ORD-05). Shops listed in route order.
- Opening a shop starts a visit (`visits.visit_ts`, arrive point, distance to shop); submit or "no order" ends it (`left_at`) (FR-VST-02).
- Each line can be marked "shop refused"; cancelling the order marks all lines. Refused lines become `failed_pushes` (FR-RTN-01).
- One `failed_push` alert per SR per day, updated with the count ("tried to push 10 products today and could not") (FR-RTN-02).
- Order gets `dealer_id` from the market and `delivery_day` = tomorrow (FR-ORD-06).
- SR return entry on the shop screen: product, qty, reason (FR-RTN-04 SR half, FR-RTN-05).
- **Accept:** an order with 3 lines, 1 refused, stores 2 order lines and 1 failed push; visit duration is recorded; the dealer's inbox (B4 API) lists it.

**C4. GPS tracking, live map, search by mobile, today's path and route adherence** — L — blocked by C2
- After check-in until `work_end` or "End day", the page sends a ping every 60 s while open; the server ignores pings outside working hours (FR-TRK-01, NFR-03). The Android app (`mobile/android/`, 2026-12-22) also tracks with the screen off and sends the points it kept while offline (`POST /field/sr/pings`); their time comes from the phone, corrected to the server clock, and must lie between the check-in and the end of work.
- `/company/field/live`: SRs with last ping time, search by mobile number, current position on the map (FR-TRK-02, RPT-15).
- Click an SR: today's path, visited shops in visit order, planned shops of the routes they worked marked visited or missed, visits outside the assigned market flagged (FR-TRK-03).
- Field route view shows the selected SR's path and current position, refreshed every 30 s (FR-TRK-04).
- **Accept:** a seeded day of pings draws the path; search by mobile finds the SR; adherence lists missed shops.

**C5. Geo-fence breach detection** — M — blocked by C4
- On each ping in working hours: outside the market fence → open a `geofence_exit` alert with name, time and current route; back inside → close it with return time (FR-GEO-03, NFR-06).
- Red mark on the field route view and in the live list (NFR-08).
- RPT-12: breaches with SR, time out, time back, route, by person, area, region.
- **Accept:** pings leaving the fence at 12:00 and returning at 13:10 give one breach of 70 min; pings after `work_end` give none.

**C6. Visit time alerts and visit time vs orders** — M — blocked by C3 (should)
- Planned visit minutes and tolerance in company settings (FR-VST-01).
- On visit end: `visit_short` or `visit_long` alert (FR-VST-03).
- RPT-11: visit minutes next to order value per visit, per SR, area, region (FR-VST-04; SRS example 30 min → ৳10,000 vs 20 min → ৳5,000).
- **Accept:** planned 20, tolerance 10: a 9-min visit alerts short, a 31-min visit alerts long, a 25-min visit doesn't.

### Release

**Z1. Live migration, Kohinoor demo company and live check** — M — blocked by all Must tickets
- Live Neon main at head; Render redeployed.
- Kohinoor demo company: management, production, 2 dealers, 3 SRs; price list imported through A5; opening stock (real sheet if it has arrived, else `simulated`); demo flows seeded and tagged `simulated` (SRS 6.3).
- Live Playwright run (`live.spec.ts` extended for one flow per lane); README and PROGRESS_LOG updated.
- **Accept:** the live site shows each Must report with data, the SR flow works on a phone, and NFR-09 badges mark simulated numbers.

---

## 8. Traceability matrix

### 8.1 Functional requirements (71)

| SRS ID | Ticket | Note |
| --- | --- | --- |
| FR-PRD-01 | A1, A5 | 100+ products: picker search, price-list import |
| FR-PRD-02 | A1 | |
| FR-PRD-03 | A1 | |
| FR-PRD-04 | A2 | RPT-01 |
| FR-PRD-05 | A1 | Input lines = material issued to the floor |
| FR-PRD-06 | A1 | Head count (decision 12) |
| FR-PRD-07 | A1 | |
| FR-PRD-08 | A2 | |
| FR-PRD-09 | A2 | Trend + `high_wastage` alert |
| FR-STK-01 | A3 | |
| FR-STK-02 | A3 | |
| FR-STK-03 | A3, A6 | Lifted cartons; `company_delivery` upload |
| FR-STK-04 | A3 | |
| FR-STK-05 | A4 | Company level; shop level already built |
| FR-DST-01 | B1 | |
| FR-DST-02 | B2 | |
| FR-DST-03 | B2 | |
| FR-DST-04 | B3 | Decision 11 |
| FR-DST-05 | B3 | RPT-04 |
| FR-DST-06 | B1, C1 | Dealer area = its markets |
| FR-SAL-01 | B2, B5 | Primary = lifting, secondary = delivered lines |
| FR-SAL-02 | B6 | RPT-06 |
| FR-ORD-01 | C1 | |
| FR-ORD-02 | C1 | `shops.owner_name`, `shops.phone` |
| FR-ORD-03 | C1 | |
| FR-ORD-04 | C3 | |
| FR-ORD-05 | C3 | |
| FR-ORD-06 | C3, B4 | C3 routes it, B4 receives it |
| FR-ORD-07 | B4 | |
| FR-ORD-08 | B5 | |
| FR-ORD-09 | B8 | RPT-07 |
| FR-ORD-10 | B8 | RPT-07 |
| FR-ORD-11 | B8 | RPT-08 |
| FR-RTN-01 | C3 | |
| FR-RTN-02 | C3 | Daily per-SR alert, F4 bell |
| FR-RTN-03 | B5 | |
| FR-RTN-04 | B5, C3 | Dealer half, SR half |
| FR-RTN-05 | B5, C3 | Reason list in `config/erp.yaml` (F1) |
| FR-ATT-01 | C2 | Phone check-in (decision 3) |
| FR-TRK-01 | C4 | Foreground browser GPS (decision 4) |
| FR-TRK-02 | C4 | |
| FR-TRK-03 | C4 | |
| FR-TRK-04 | C4 | Shown on the new field route view (C1); the engine routes page shows engine territories, not real SRs |
| FR-TRK-05 | **Won't** | Decision 7 (MAC unreadable and randomised; NFR-04) |
| FR-GEO-01 | C1 | Auto fence + GeoJSON upload (decision 8) |
| FR-GEO-02 | C1 | Per market |
| FR-GEO-03 | C5 | |
| FR-CHK-01 | C1 | `salesmen.phone` |
| FR-CHK-02 | C1 | |
| FR-CHK-03 | C2, F4 | Toast pop-up |
| FR-CHK-04 | C2 | |
| FR-VST-01 | C6 | Setting; C3 stores `planned_min` per visit |
| FR-VST-02 | C3 | |
| FR-VST-03 | C6 | |
| FR-VST-04 | C6 | RPT-11 |
| FR-TGT-01 | A7 | **SRS says built; code has only engine shop targets** |
| FR-TGT-02 | Built | `engines/targets.py` headcount; no work |
| FR-RTE-01 | Built | `engines/routes.py`, engine territories; not linked to the new markets (see 10) |
| FR-RTE-02 | Built | Routes page salesman/territory selector; no work |
| FR-RTE-03 | B7 | Needs the new dealer role |
| FR-LOG-01 | Built | `engines/distribution.py`; no work |
| FR-LOG-02 | Built | no work |
| FR-LOG-03 | Built | no work |
| FR-LOG-04 | Built | no work |
| FR-LOG-05 | Built | no work |
| FR-LOG-06 | Built | no work |
| FR-HOT-01 | Built | `engines/hotspots.py`; no work |
| FR-DAT-01 | A5 | |
| FR-DAT-02 | A5 | |
| FR-DAT-03 | A6 | Window already allows 1 day; test and document |
| FR-DAT-04 | A5 | SKU optional, generated when missing |

### 8.2 Reports (15) and the section 4 rules

| SRS ID | Ticket |
| --- | --- |
| RPT-01 | A2 |
| RPT-02 | A2 |
| RPT-03 | A3 (ledger), A4 (run-out, holding) |
| RPT-04 | B3 |
| RPT-05 | B3 |
| RPT-06 | B6 |
| RPT-07 | B8 |
| RPT-08 | B8 |
| RPT-09 | B8 |
| RPT-10 | B6 |
| RPT-11 | C6 |
| RPT-12 | C5 |
| RPT-13 | C2 |
| RPT-14 | C2 |
| RPT-15 | C4 |
| "Every report searchable" | F4 report frame, used by every report ticket |
| "SR, push and return reports person-, area-, region-wise and overall" | F4 frame; RPT-07, 09, 10, 11, 12, 13 use all four groupings |

### 8.3 Non-functional requirements (10)

| SRS ID | Where |
| --- | --- |
| NFR-01 | F1 generic tenancy test; every ticket's tenancy and role tests (5.4) |
| NFR-02 | F2 (decision 5) |
| NFR-03 | C2 consent screen, C4 working-hours-only pings |
| NFR-04 | FR-TRK-05 won't; shopkeeper mobile stored as contact only, never tracked |
| NFR-05 | F1 indexes, A8 scale check |
| NFR-06 | Alerts written at ping/check-in/visit time (C2, C4, C5, C6); F4 bell polls every 30 s |
| NFR-07 | C3 flow in 4 steps |
| NFR-08 | F4 red badge and toast; C2, C5 red marks |
| NFR-09 | F1 `source_tag` on every table; seeders tag `simulated`; 5.4 item 3 |
| NFR-10 | 5.4 item 4; reports are SQL aggregates, not engine runs; A8 timings |

### 8.4 Data (SRS section 6)

| SRS item | Where |
| --- | --- |
| 6.1 SKU list with price / MRP | A5 |
| 6.1 Stock per product in cartons | A6 `opening_stock` |
| 6.1 Delivery per product in cartons | A6 `company_delivery` |
| 6.2 No shop data | Demo shops from the existing simulator/public shops, owners and phones `simulated` (C1 seeder) |
| 6.3 Imaginary production and delivery | A3 seeder (100/50), Z1 |
| 6.4 all 16 entities | F1 (section 3 table, last column) |

### 8.5 SRS open questions (15)

All 15 are answered in section 2. Questions 14 and 15 are person tasks, not tickets.

---

## 9. Ticket list and order

| Ticket | Lane | Effort | Priority | Blocked by |
| --- | --- | --- | --- | --- |
| F1 Schema, models, config | Foundation | L | Must | — |
| F2 Roles, phone login, admin rule | Foundation | M | Must | F1 |
| F3 CI, agent docs, scaffolding | Foundation | M | Must | F1 |
| F4 Alerts, report frame, i18n, seed entry | Foundation | M | Must | F2, F3 |
| A1 Raw materials and production entry | A | M | Must | F2, F3 |
| A2 Consumption and wastage reports | A | M | Must | A1, F4 |
| A3 Company stock ledger | A | M | Must | F2, F3 |
| A4 Run-out and holding cost | A | S | Must | A3 |
| A5 Excel import and column mapping | A | L | Must | F3 |
| A6 Company stock uploads, daily updates | A | S | Must | A3, A5 |
| A7 Targets per SR per product | A | M | Should | F4 |
| A8 Scale check | A | M | Must | A3, B6, B8, C5 |
| B1 Dealers | B | S | Must | F2, F3 |
| B2 Lifting | B | M | Must | B1 |
| B3 Cash book and daily trade summary | B | M | Must | B2, F4 |
| B4 Dealer inbox and print | B | M | Must | B1, F4 |
| B5 Delivery and returns | B | M | Must | B4 |
| B6 Primary vs secondary, returns reports | B | M | Must | B2, B5, F4 |
| B7 Dealer map | B | S | Must | B4 |
| B8 SR order, top-seller, failed-push reports | B | M | Must | F4 |
| C1 Markets, routes, SR numbers, assignment | C | L | Must | F2, F3 |
| C2 SR app shell, check-in, attendance | C | M | Must | C1, F4 |
| C3 Order taking, failed push, visits | C | L | Must | C2 |
| C4 Tracking, live map, path, adherence | C | L | Must | C2 |
| C5 Geo-fence breaches | C | M | Must | C4 |
| C6 Visit time alerts and report | C | M | Should | C3 |
| Z1 Release and Kohinoor demo | Release | M | Must | all Must tickets |

Waves (what can run at the same time):

| Wave | Lane A | Lane B | Lane C |
| --- | --- | --- | --- |
| 0 | F1 → F2 + F3 → F4 (`azm1ne-claude`) | waits | waits |
| 1 (after F3) | A1, A3, A5 | B1 → B2 | C1 |
| 2 (after F4) | A2, A4, A6 | B3, B4, B8 | C2 |
| 3 | A7 | B5, B7 | C3, C4 |
| 4 | A8 | B6 | C5, C6 |
| 5 | Z1 (merger) | | |

Roles and work-queue labels (confirmed 20 Dec 2026). Each agent's queue is one GitHub label; telling an agent "implement the `<label>` issues following `AGENTS.md`" is enough to start it.

| Label | Agent | Tickets |
| --- | --- | --- |
| `azm1ne-claude` | Main Claude Code session: **orchestrator and lane C implementer** | F1–F4, C1–C6, Z1; also reviews and merges every PR, migrates the live Neon branch, appends `PROGRESS_LOG.md` |
| `neon` | Gemini + Neon agent | A1–A8 (database-heavy reports, Excel import, the Neon scale check) |
| `ikat5-claude` | ikat5's Claude agent | B1–B8 |

The orchestrator also writes code, so its own PRs get a fresh-context review (the mattpocock `code-review` skill, run in sub-agents) and green CI before it merges them.

---

## 10. Not built in this upgrade (named, not lost)

- FR-TRK-05 shop link by mobile or MAC (decision 7).
- Native SR app and background tracking (decision 4).
- Fingerprint or iris attendance hardware (decision 3).
- Push notifications or SMS; alerts are in-app.
- A drawing tool for fences (auto fence + GeoJSON upload instead).
- A consolidated loading list (picklist) for dealers; per-order print only.
- Feeding delivered orders into `sales_weekly` so the forecast engine learns from app orders. Follow-up candidate.
- Linking the routes engine (engine territories) to the new markets and routes; the SR app lists shops in route order. Follow-up candidate.
- Bangla for management pages.
- A retention policy for location pings.
- New hotspot, logistics or forecast work.

## 11. Risks

| Risk | Mitigation |
| --- | --- |
| Free Render serves one request at a time; pings from many SRs queue behind report requests. | 60 s ping interval; pings are one insert + one PostGIS check; A8 measures. Demo uses a few SRs. A paid instance is the real fix. |
| Three agents edit shared files. | Section 5.1 ownership; F3 pre-registers routers, nav and loaders. |
| Two Alembic heads. | CI single-head check; rebase rule. |
| Live API runs code ahead of the schema. | Additive migrations applied to live before merge. |
| Client data leaks through the public repo. | Real files never committed; fixtures are made up. |
| Interpretations in section 2 differ from what the advisor meant. | Every interpreted number in `config/erp.yaml`; list sent to the advisor for confirmation. |
| CI needs Neon secrets that only the repo owner can add. | Owner task before F3 can close. |
| Gemini cannot run the Claude Code skills. | Tickets and `AGENTS.md` are self-contained; review happens here. |
