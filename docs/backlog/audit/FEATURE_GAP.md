# Feature gap

Audit of 2026-12-27 against the 99 build tickets: **16 working, 51 partial, 32 missing**. No ticket was classed as broken. "Working" means the code and its proof were found, not that every acceptance criterion was shown.

| Ticket | Title | State | Finding | Proof |
|---|---|---|---|---|
| ARC-001 | Define multi-tenant domain and ownership model | partial | Ownership is by `company_id` on every table; no ERD or ownership matrix. Now one company per website. | `backend/app/models.py` |
| ARC-002 | Define role and permission matrix | partial | Roles table in the master plan; guards in code. No `shop` role. | `docs/plan/MASTER_PLAN.md`<br>`backend/app/security.py` |
| ARC-003 | Define API conventions and error contract | partial | OpenAPI and Pydantic everywhere. No written convention for paging or idempotency. | `backend/app/main.py` |
| ARC-004 | Define audit and business-event strategy | partial | Alerts and engine runs are stored. No event history of orders, stock or permissions. | `backend/app/alerts.py` |
| ARC-005 | Define background jobs and realtime boundaries | working | Job queue on Postgres with a worker; no retry rule is written down. | `backend/app/jobs.py` |
| UX-001 | Create UI/UX reference board and product direction | working | Reference list with links and chosen principles. | `docs/design/REFERENCES.md` |
| UX-002 | Define design tokens and typography | working | Tokens in one place, tested. The phone app shows the same website pages. | `frontend/src/lib/tokens.test.ts`<br>`docs/design/DESIGN_SYSTEM.md` |
| UX-003 | Build shared component library | working | Shared component kit. | `frontend/src/components/kit/status-pill.tsx`<br>`frontend/src/components/ui.tsx` |
| UX-004 | Design unified APK navigation shell | partial | Bottom tabs per role on the website. The APK accepts salesmen only. | `frontend/src/components/Shell.tsx`<br>`mobile/android/app/src/main/java/com/salesgate/sr/MainActivity.kt` |
| UX-005 | Design responsive web dashboard shell | working | Side menu, header, filters, drawers; no overflow at 360 px in the tests. | `frontend/src/components/Shell.tsx`<br>`frontend/e2e/shell.spec.ts` |
| UX-006 | Design Shop Owner dashboard and states | missing | No shop owner screens. |  |
| UX-007 | Design Dealer dashboard and workflows | partial | Orders, cash and map. No verification queue, stock or salesmen for the dealer. | `frontend/src/app/dealer/page.tsx` |
| UX-008 | Design Salesman field dashboard and workflows | partial | Route map, check-in, shops, orders. No verification or collection. | `frontend/src/app/sr/page.tsx` |
| UX-009 | Design Company Admin and Super Admin dashboards | working | Admin and company portals are separate; an admin gets 403 on business data. | `frontend/src/app/admin/page.tsx`<br>`backend/tests/test_roles.py` |
| UX-010 | Create screen inventory and screen-to-API map | missing | No screen-to-API map. |  |
| AUTH-001 | Implement or adapt shared authentication | partial | One sign-in by email or mobile for 5 roles. No shop owner, no token refresh. | `backend/app/routers/auth.py`<br>`backend/tests/test_auth.py` |
| AUTH-002 | Implement backend RBAC enforcement | working | Every company endpoint names its roles; negative tests exist. | `backend/app/security.py`<br>`backend/tests/test_roles.py` |
| AUTH-003 | Enforce company and dealer data isolation | working | Company and dealer come from the server, never from the request. | `backend/tests/test_tenancy.py`<br>`backend/tests/test_trade_delivery.py` |
| AUTH-004 | Implement role-aware APK landing and navigation | partial | The website opens the right portal per role. The APK refuses other roles. | `frontend/src/lib/nav.ts`<br>`mobile/android/app/src/main/java/com/salesgate/sr/MainActivity.kt` |
| AUTH-005 | Implement account lifecycle and recovery | partial | Admin can reset a password or remove a user. No suspended state; a reset does not end old sessions. | `backend/app/routers/admin.py` |
| SHOP-001 | Implement Shop Owner self-registration | missing | No self sign-up. |  |
| SHOP-002 | Capture shop address, category and GPS | partial | Uploads place a shop in its union from latitude and longitude. No owner form. | `backend/app/uploads.py` |
| SHOP-003 | Implement shop photo/document upload | missing | No photo upload. |  |
| SHOP-004 | Route verification request to dealer/territory | missing | No verification request. |  |
| SHOP-005 | Assign field verification task to salesman | missing | No verification task. |  |
| SHOP-006 | Build salesman physical verification workflow | missing | No verification visit. |  |
| SHOP-007 | Build dealer/company verification review | missing | No review. |  |
| SHOP-008 | Build owner verification tracking and appeals | missing | No status page. |  |
| SHOP-009 | Prevent duplicate and fraudulent shop records | missing | No duplicate check on shops. |  |
| ORD-001 | Implement product catalog and price visibility | partial | Salesmen see priced products. No shop view, images or availability. | `backend/app/field/orders.py` |
| ORD-002 | Implement product detail, cart and quantity validation | partial | Cart and server prices for the salesman only. | `frontend/src/lib/order.ts`<br>`backend/app/field/orders.py` |
| ORD-003 | Implement order placement and idempotency | partial | A visit can end once, so a salesman cannot double an order. Shops cannot order. | `backend/app/field/orders.py` |
| ORD-004 | Implement dealer order queue and decision workflow | missing | An order goes straight to delivery; the dealer cannot accept or reject. |  |
| ORD-005 | Implement order status timeline and notifications | missing | Status only, no timeline. |  |
| ORD-006 | Implement reorder and purchase history | missing | No history or reorder for shops. |  |
| ORD-007 | Implement invoice linkage for delivered quantities | missing | No invoices. |  |
| DEAL-001 | Build Dealer dashboard with live operational KPIs | partial | Totals of orders, delivery and collection. No dashboard. | `frontend/src/app/dealer/page.tsx` |
| DEAL-002 | Implement salesman invitation and profile management | partial | The company adds salesmen and logins; the dealer cannot. | `frontend/src/app/company/field/salesmen/page.tsx` |
| DEAL-003 | Implement shop assignment and territory management | partial | Markets per dealer, shops per route, salesman per day. No history. | `backend/app/routers/field.py` |
| DEAL-004 | Implement dealer order processing and dispatch preparation | missing | No picking or dispatch step. |  |
| DEAL-005 | Implement dealer collections and reports | partial | Cash book and collected amount per order. No receivables. | `backend/app/trade/cash.py` |
| DEAL-006 | Implement dealer operational reports | partial | Reports exist for the company, not for the dealer. | `backend/app/trade/reports_router.py` |
| INV-001 | Audit and define inventory locations and ledger model | partial | Company stock and uploaded shop stock. No dealer or salesman stock. | `backend/app/factory/stock_ledger.py` |
| INV-002 | Implement immutable inventory movement ledger | partial | Company balance is computed from movements. There is no single movement table. | `backend/app/factory/stock_ledger.py`<br>`backend/tests/test_factory_stock_ledger.py` |
| INV-003 | Implement warehouse receiving and dealer transfers | partial | Lifting records what a dealer takes. No receipt step. | `backend/app/trade/liftings.py` |
| INV-004 | Implement dealer stock and salesman allocation | missing | No dealer stock. |  |
| INV-005 | Implement stock reservation and order availability | missing | No reservation. |  |
| INV-006 | Implement delivery, returns and damaged stock movements | partial | Delivered and returned quantities are stored; they do not move any dealer stock. | `backend/app/trade/delivery.py` |
| INV-007 | Implement low-stock and reconciliation views | partial | Run-out risk for company stock. | `backend/app/factory/stock_risk.py` |
| ROUTE-001 | Audit existing route engine and mapping services | partial | Engines and maps are described in the phase notes; no single audit yet. | `PHASE_4_NOTES.md` |
| ROUTE-002 | Build travel-time/distance matrix integration | working | OSRM with road-graph fallback, tested. | `backend/etl/osrm.py`<br>`backend/tests/test_roads_osrm.py` |
| ROUTE-003 | Implement constrained route optimization | partial | OR-Tools with working hours; dropped visits are listed. No load capacity. | `backend/engines/routes.py` |
| ROUTE-004 | Build dealer route review and publishing UI | missing | Routes are edited by the company; the dealer cannot review or publish. |  |
| ROUTE-005 | Implement route versioning and notifications | missing | No route versions. |  |
| ROUTE-006 | Implement route execution comparison | partial | Planned against visited shops and order. No time or distance comparison. | `backend/app/field/tracking.py` |
| FIELD-001 | Build Salesman dashboard and daily work session | partial | Map, next shop, start and stop work. No targets or tasks. | `frontend/src/app/sr/page.tsx` |
| FIELD-002 | Implement attendance and work sessions | working | Server time, one check-in a day, start radius, stop. No correction screen. | `backend/app/field/attendance.py`<br>`backend/tests/test_field_attendance.py` |
| FIELD-003 | Implement shop visit check-in/check-out | working | Arrival, end, distance; only shops of the assigned market. | `backend/app/field/orders.py`<br>`backend/tests/test_field_orders.py` |
| FIELD-004 | Implement delivery confirmation and partial delivery | partial | The dealer records part deliveries, not the salesman. No reason for a shortage. | `backend/app/trade/delivery.py` |
| FIELD-005 | Implement product returns and end-of-day reconciliation | partial | Returns with a reason. No end-of-day stock check. | `backend/app/field/orders.py` |
| FIELD-006 | Implement salesman target and daily summary view | missing | The salesman sees no targets or daily summary. |  |
| GPS-001 | Implement consent-aware tracking session lifecycle | working | Only between Start and Stop, with a visible notice. | `mobile/android/app/src/main/java/com/salesgate/sr/TrackService.kt`<br>`backend/tests/test_field_tracking_api.py` |
| GPS-002 | Implement location collection and secure ingestion | working | Role, working hours, accuracy and time are checked. | `backend/app/field/tracking_api.py`<br>`backend/tests/test_field_tracking.py` |
| GPS-003 | Implement offline GPS queue and history | working | Points are kept in a file and sent later; a repeat adds nothing. | `mobile/android/app/src/main/java/com/salesgate/sr/Points.kt`<br>`backend/tests/test_field_tracking_api.py` |
| GPS-004 | Build live dealer/company map and location history | partial | Live map for the company. Not for the dealer. | `frontend/src/app/company/field/live/page.tsx` |
| GPS-005 | Tune battery, interval and Android background behavior | partial | Foreground service tried on an emulator. No real phone, battery not measured. | `mobile/android/app/src/main/java/com/salesgate/sr/TrackService.kt` |
| OFF-001 | Define offline capability and conflict policy | missing | No written policy. |  |
| OFF-002 | Implement local cache for assigned routes and shops | missing | Pages need a connection. |  |
| OFF-003 | Implement durable transaction outbox | partial | Only GPS points and Stop work wait on the phone. Visits and orders do not. | `mobile/android/app/src/main/java/com/salesgate/sr/Points.kt` |
| OFF-004 | Implement background sync and conflict resolution | partial | For GPS points only. | `mobile/android/app/src/main/java/com/salesgate/sr/TrackService.kt` |
| OFF-005 | Implement offline UX and sync status | partial | The app shows how many points wait. | `mobile/android/app/src/main/java/com/salesgate/sr/MainActivity.kt` |
| FACT-001 | Implement finished-goods production entry | partial | Finished cartons per day feed the company stock. No batch. Raw materials exist and stay. | `backend/app/factory/production.py` |
| FACT-002 | Implement factory dispatch and warehouse receiving | missing | No dispatch or warehouse receipt. |  |
| FACT-003 | Connect warehouse to dealer replenishment | partial | Lifting only; no confirmed receipt. | `backend/app/trade/liftings.py` |
| FACT-004 | Build factory and distribution dashboards | partial | Production and stock pages. No dispatch. | `frontend/src/app/company/factory/stock/page.tsx` |
| FIN-001 | Define financial ledger and invoice rules | missing | No finance rules for shops. |  |
| FIN-002 | Implement invoice generation from actual delivery | missing | No invoices. |  |
| FIN-003 | Implement payments and partial collections | partial | One collected amount per delivery and the dealer cash book. No payment records. | `backend/app/trade/cash.py` |
| FIN-004 | Implement outstanding balance and reconciliation | missing | No balance per shop. |  |
| FIN-005 | Build finance reports and permissions | partial | Daily trade and lifting reports. | `backend/app/trade/cash_api.py` |
| AI-001 | Audit and preserve existing forecasting module | working | Described and protected by golden tests. | `PHASE_3_NOTES.md`<br>`backend/tests/test_engines_golden.py` |
| AI-002 | Connect forecasts to actual delivered sales | missing | The forecast reads uploaded sales; delivered orders do not feed it. |  |
| AI-003 | Audit and improve geographic hotspots | working | H3, Gi*, reasons and source tags. | `backend/engines/hotspots.py` |
| AI-004 | Implement target recommendation and approval | partial | Targets per shop, and manual targets per salesman. No approval or version. | `backend/engines/targets.py`<br>`backend/app/factory/sr_targets.py` |
| AI-005 | Build forecast/hotspot/target dashboards | partial | Forecast, accuracy, hotspots, targets with tags. | `frontend/src/app/company/forecast/page.tsx` |
| BI-001 | Define company KPI dictionary | missing | No KPI dictionary. |  |
| BI-002 | Build Company Admin dashboard | partial | Dashboard with sales, alerts and analyses. | `frontend/src/app/company/page.tsx` |
| BI-003 | Build platform Super Admin dashboard | partial | Company and login counts. No health or audit view. | `frontend/src/app/admin/page.tsx` |
| BI-004 | Implement explainable business recommendations | partial | Stock, range and hotspot advice with reasons. No approval. | `backend/engines/inventory.py` |
| BI-005 | Implement exports and report scheduling where required | partial | CSV export of targets, stock and reports. No schedule. | `backend/app/report_frame.py` |
| NTF-001 | Implement device token registration and notification preferences | missing | No push notifications. |  |
| NTF-002 | Implement business event notifications | partial | Alerts for company management only. | `backend/app/alerts.py` |
| NTF-003 | Implement in-app notification center | partial | Bell with read state for company management only. | `frontend/src/components/AlertBell.tsx` |
| QA-001 | Build automated authorization and tenant-isolation tests | partial | Tests exist; CI cannot run them until the Neon secret is added. | `backend/tests/test_tenancy.py`<br>`.github/workflows/ci.yml` |
| QA-002 | Build end-to-end business workflow tests | partial | Upload and analysis journey. Not the shop-to-payment flow. | `frontend/e2e/app.spec.ts` |
| QA-003 | Build Android device and offline test matrix | missing | One emulator only; no device list. |  |
| QA-004 | Implement monitoring, backups and operational runbooks | missing | No monitoring, tested restore or runbook. |  |
| QA-005 | Prepare Sylhet demo dataset and walkthrough | partial | Demo seeders exist; not with the numbers in this ticket. | `backend/simulator/erp/kohinoor.py` |
| QA-006 | Production readiness and release sign-off | missing | After all other tickets. |  |
