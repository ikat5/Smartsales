# SmartSales — Unified Ticket Backlog & Build Status

> **Purpose:** This is the single source of truth for implementing SmartSales ticket by ticket. It combines the complete business/technical blueprint with the UI/UX and dashboard specification.
>
> **Created:** 2026-12-26  
> **Audited:** 2026-12-27. Each ticket has an audit line: working, partial or missing. `working` is not `DONE`; that needs the acceptance criteria shown.  
> **Important:** This file is a plan and status ledger, not evidence that code has already been built.

## Product scope and non-negotiable decisions

- One central backend and shared PostgreSQL database, with strict multi-company data isolation.
- One shared Android APK for **Shop Owner, Dealer and Salesman**. Role-specific dashboards and permissions are resolved from authenticated backend identity.
- Existing web portals remain for Platform Admin, Company Admin and Factory operations; preserve and extend existing working functionality.
- Shop Owners self-register. New shops start as `PENDING_VERIFICATION`; a salesman physically visits and submits evidence. Authorized dealer/company reviewers decide approval or exception cases. Ordering is blocked until activation.
- Keep orders, dispatches, deliveries, returns, inventory movements and payments as distinct traceable records.
- Use actual delivered sales as the primary realized-demand and target-achievement signal.
- Inventory uses a traceable ledger; never silently overwrite stock balances.
- GPS tracking is visible and limited to authorized work sessions. Offline field actions use durable, idempotent synchronization.
- Preserve the existing technology stack and modules unless the audit proves a change is necessary. Prefer a modular monolith over unnecessary microservices.
- Factory scope is finished goods only; do not add raw-material inventory/wastage workflows.
- Support Bangladesh-friendly UX: Bangla/English, BDT, Bangladesh phone/address formats, low-end Android devices and unreliable connectivity.

## Roles

| Role | Main experience |
|---|---|
| Shop Owner | Self-registration, shop verification status, catalog, ordering, delivery, invoices, payments |
| Dealer | Shops, verification queue, salesmen, orders, inventory, route review/publishing, collections |
| Salesman | Work session, assigned route, shop visits, verification, delivery, returns, collections, offline sync |
| Company Admin | Company-wide operations, factory/warehouse, dealers, products, inventory, finance, analytics |
| Factory User | Finished-goods production, batches, dispatch and factory stock |
| Platform Super Admin | Company/user administration, platform health, security and platform configuration |

## Ticket workflow and status definitions

Use exactly these status values:
- `NOT_STARTED` — no work has begun.
- `IN_PROGRESS` — implementation is actively underway.
- `BLOCKED` — cannot proceed; blocker and owner must be recorded.
- `IN_REVIEW` — implementation is ready for review but not accepted.
- `DONE` — acceptance criteria pass, tests pass, code is committed, and evidence is recorded.
- `DEFERRED` — explicitly postponed with a reason and approval.

**Never mark a ticket DONE because code was merely written.** A ticket is DONE only after its acceptance criteria are demonstrated and tests/evidence are recorded. If existing code already satisfies a ticket, audit it and attach proof before marking DONE.

## Ticket dependency policy

- Work in dependency order, not by whichever screen looks easiest.
- Phase 0 audit tickets are mandatory before feature implementation.
- Existing code, schema and APIs must be inspected before creating replacements.
- Split any ticket that is too large to complete and verify in one focused work session. Keep parent ticket open until child tickets are accepted.
- Do not silently change product scope or business rules. Record proposed changes in the decision log.

## Progress summary

| Metric | Count |
|---|---:|
| Total tickets | 117 |
| Done | 0 |
| In progress | 5 |
| Blocked | 0 |
| In review | 56 |
| Not started | 56 |

## Epic summary

| Epic | Tickets | Status |
|---|---:|---|
| Phase 0 — Existing-system audit | 6 | 6 IN_REVIEW |
| Foundation and architecture | 5 | 2 IN_REVIEW, 3 NOT_STARTED |
| Design system and experience | 10 | 1 IN_REVIEW, 9 NOT_STARTED |
| Identity, roles and tenant security | 5 | 3 IN_REVIEW, 2 NOT_STARTED |
| Shop onboarding and verification | 9 | 9 IN_REVIEW |
| Catalog and shop ordering | 7 | 7 IN_REVIEW |
| Dealer operations | 6 | 4 IN_REVIEW, 2 NOT_STARTED |
| Inventory and stock ledger | 7 | 7 IN_REVIEW |
| Route optimization and planning | 6 | 6 NOT_STARTED |
| Salesman field operations | 6 | 3 IN_REVIEW, 3 NOT_STARTED |
| GPS tracking and geofencing | 5 | 5 NOT_STARTED |
| Offline-first mobile | 5 | 5 IN_REVIEW |
| Factory and distribution | 4 | 4 NOT_STARTED |
| Finance and collections | 5 | 5 IN_REVIEW |
| Forecast, hotspots and targets | 5 | 1 IN_REVIEW, 4 NOT_STARTED |
| Analytics and recommendations | 5 | 5 NOT_STARTED |
| Notifications | 3 | 3 IN_REVIEW |
| Security, quality and release | 6 | 1 IN_REVIEW, 5 NOT_STARTED |
| Field operations and trade: real cases (2026-12-27) | 12 | 12 IN_REVIEW |

## Detailed ticket backlog

### Phase 0 — Existing-system audit

#### AUD-001 — Inventory repository, apps and environments

- **Status:** `IN_REVIEW`
- **Description:** Inspect all repositories, branches, build systems, environment configuration and deployed applications. Identify Android apps, web portals, backend services and background workers.
- **Acceptance criteria:**
  - A repository map exists; each app/service has its framework, entry point, build command and deployment target documented. No code is changed.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Implementation notes:** See audit/SYSTEM_AUDIT.md. Waits for the owner's approval.
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AUD-002 — Audit database schema and data ownership

- **Status:** `IN_REVIEW`
- **Description:** Inspect PostgreSQL schema, migrations, relationships, indexes, tenant identifiers, PostGIS usage and existing records.
- **Acceptance criteria:**
  - DATABASE_AUDIT.md documents existing tables, relationships, constraints, migration history, data risks and reusable entities. Duplicate tables are not proposed without evidence.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Implementation notes:** See audit/DATABASE_AUDIT.md. Waits for the owner's approval.
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AUD-003 — Audit authentication and authorization

- **Status:** `IN_REVIEW`
- **Description:** Trace login, OTP, token/session lifecycle, roles, permissions, API middleware and frontend route guards.
- **Acceptance criteria:**
  - SECURITY_AUDIT.md documents current auth flows and authorization gaps; tests or reproducible checks demonstrate current behavior.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Implementation notes:** See audit/SECURITY_AUDIT.md. Waits for the owner's approval.
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AUD-004 — Audit business modules and API contracts

- **Status:** `IN_REVIEW`
- **Description:** Inspect shop, dealer, salesman, product, order, inventory, delivery, finance, factory, route, GPS, forecast, hotspot and target modules.
- **Acceptance criteria:**
  - API_AUDIT.md and FEATURE_GAP.md classify each capability as working, partial, missing or broken, with exact routes and code locations.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Implementation notes:** See audit/API_AUDIT.md and audit/FEATURE_GAP.md. Waits for the owner's approval.
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AUD-005 — Create baseline build and test report

- **Status:** `IN_REVIEW`
- **Description:** Run existing builds, lint, unit tests, integration tests and Android builds without altering behavior.
- **Acceptance criteria:**
  - SYSTEM_AUDIT.md records commands, pass/fail results, blockers and baseline screenshots/logs. Existing failures are distinguished from newly introduced failures.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Implementation notes:** See audit/SYSTEM_AUDIT.md. Waits for the owner's approval.
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AUD-006 — Approve implementation map and ticket dependencies

- **Status:** `IN_REVIEW`
- **Description:** Convert audit findings into a repository-specific implementation map and adjust this backlog only where evidence requires it.
- **Acceptance criteria:**
  - IMPLEMENTATION_PLAN.md maps every epic to existing files/APIs and identifies blockers. No feature work starts before audit approval.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Implementation notes:** See audit/IMPLEMENTATION_PLAN.md. Waits for the owner's approval.
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Foundation and architecture

#### ARC-001 — Define multi-tenant domain and ownership model

- **Status:** `IN_REVIEW`
- **Description:** Document company, factory, warehouse, dealer, salesman, territory, shop and user relationships using the existing schema as the starting point.
- **Acceptance criteria:**
  - A reviewed ERD and ownership matrix define which tenant owns each record and which roles can access it.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Ownership is by `company_id` on every table; no ERD or ownership matrix. Now one company per website. Proof: `backend/app/models.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: docs/adr/0002, `SITE_COMPANY`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ARC-002 — Define role and permission matrix

- **Status:** `IN_REVIEW`
- **Description:** Define platform admin, company admin, factory user, dealer, salesman and shop owner capabilities, including role scopes.
- **Acceptance criteria:**
  - A permission matrix exists and every protected use case maps to backend permissions and data scope.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Roles table in the master plan; guards in code. No `shop` role. Proof: `docs/plan/MASTER_PLAN.md`, `backend/app/security.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: role table in docs/adr/0002; `backend/app/security.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ARC-003 — Define API conventions and error contract

- **Status:** `NOT_STARTED`
- **Description:** Standardize API versioning, validation errors, pagination, filtering, idempotency and OpenAPI documentation.
- **Acceptance criteria:**
  - API conventions are documented and applied to one representative endpoint with contract tests.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. OpenAPI and Pydantic everywhere. No written convention for paging or idempotency. Proof: `backend/app/main.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### ARC-004 — Define audit and business-event strategy

- **Status:** `NOT_STARTED`
- **Description:** Specify immutable audit events for verification, order, stock, delivery, payment, route and permission changes.
- **Acceptance criteria:**
  - Audit event schema and retention/access rules are documented; sensitive state changes capture actor, timestamp, entity and before/after context.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Alerts and engine runs are stored. No event history of orders, stock or permissions. Proof: `backend/app/alerts.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### ARC-005 — Define background jobs and realtime boundaries

- **Status:** `NOT_STARTED`
- **Description:** Map long-running route optimization, notifications, sync processing and live tracking to workers/events using existing infrastructure.
- **Acceptance criteria:**
  - Job lifecycle, retries, idempotency and failure visibility are documented; no unnecessary microservices are introduced.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Job queue on Postgres with a worker; no retry rule is written down. Proof: `backend/app/jobs.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Design system and experience

#### UX-001 — Create UI/UX reference board and product direction

- **Status:** `NOT_STARTED`
- **Description:** Use the supplied dashboard, merchant/mobile and field-route references as inspiration. Record selected patterns and avoid copying brand assets.
- **Acceptance criteria:**
  - Reference board includes source links, selected principles and role-specific design rationale.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Reference list with links and chosen principles. Proof: `docs/design/REFERENCES.md`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### UX-002 — Define design tokens and typography

- **Status:** `NOT_STARTED`
- **Description:** Implement shared colors, typography, spacing, radii, borders, elevation, icon sizes and responsive breakpoints.
- **Acceptance criteria:**
  - Tokens are centralized and consumed by at least one web and one mobile screen; no duplicated arbitrary token values.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Tokens in one place, tested. The phone app shows the same website pages. Proof: `frontend/src/lib/tokens.test.ts`, `docs/design/DESIGN_SYSTEM.md`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### UX-003 — Build shared component library

- **Status:** `NOT_STARTED`
- **Description:** Create reusable navigation, cards, badges, tables, mobile record cards, forms, dialogs, toasts, skeletons, empty/error states and business components.
- **Acceptance criteria:**
  - Documented components support default, focus, disabled, loading, error and success states where applicable.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Shared component kit. Proof: `frontend/src/components/kit/status-pill.tsx`, `frontend/src/components/ui.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### UX-004 — Design unified APK navigation shell

- **Status:** `IN_REVIEW`
- **Description:** Create role-aware mobile app shell with app bar, profile/notifications and 3–5 role-specific primary destinations.
- **Acceptance criteria:**
  - All mobile roles use the same design system and shell primitives; unauthorized destinations are not exposed.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Bottom tabs per role on the website. The APK accepts salesmen only. Proof: `frontend/src/components/Shell.tsx`, `mobile/android/app/src/main/java/com/salesgate/sr/MainActivity.kt`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `nav.ts`, `RoleShell`; one app for three roles. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### UX-005 — Design responsive web dashboard shell

- **Status:** `NOT_STARTED`
- **Description:** Create responsive desktop/tablet layout with sidebar, header, breadcrumbs, filters, tables and detail drawers.
- **Acceptance criteria:**
  - Layouts work at supported breakpoints without horizontal overflow; keyboard focus and navigation are usable.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Side menu, header, filters, drawers; no overflow at 360 px in the tests. Proof: `frontend/src/components/Shell.tsx`, `frontend/e2e/shell.spec.ts`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### UX-006 — Design Shop Owner dashboard and states

- **Status:** `NOT_STARTED`
- **Description:** Design shop overview, verification state, balances, orders, products, reorder and support actions.
- **Acceptance criteria:**
  - Pending, verified, rejected and review-required states are clear; ordering actions reflect server authorization.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No shop owner screens.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### UX-007 — Design Dealer dashboard and workflows

- **Status:** `NOT_STARTED`
- **Description:** Design KPI overview, verification queue, salesman, orders, stock, routes, collection and reporting views.
- **Acceptance criteria:**
  - Dealer's primary daily tasks are reachable quickly; filters and drill-downs work at mobile and desktop widths.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Orders, cash and map. No verification queue, stock or salesmen for the dealer. Proof: `frontend/src/app/dealer/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### UX-008 — Design Salesman field dashboard and workflows

- **Status:** `NOT_STARTED`
- **Description:** Design route progress, next shop, check-in, verification, order/delivery, collection and offline status.
- **Acceptance criteria:**
  - Primary field actions are one-hand friendly, high contrast and usable outdoors; offline and permission states are visible.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Route map, check-in, shops, orders. No verification or collection. Proof: `frontend/src/app/sr/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### UX-009 — Design Company Admin and Super Admin dashboards

- **Status:** `NOT_STARTED`
- **Description:** Separate company operations analytics from platform-level administration.
- **Acceptance criteria:**
  - Company and platform data are never visually or functionally mixed; drill-down hierarchy is documented.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Admin and company portals are separate; an admin gets 403 on business data. Proof: `frontend/src/app/admin/page.tsx`, `backend/tests/test_roles.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### UX-010 — Create screen inventory and screen-to-API map

- **Status:** `NOT_STARTED`
- **Description:** Map every required screen to role, permission, API, loading/empty/error/offline states and ticket.
- **Acceptance criteria:**
  - No screen is considered complete without a real API or an explicitly labelled unavailable state.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No screen-to-API map.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Identity, roles and tenant security

#### AUTH-001 — Implement or adapt shared authentication

- **Status:** `IN_REVIEW`
- **Description:** Reuse existing login and session infrastructure; support phone/password and OTP where already required or approved.
- **Acceptance criteria:**
  - Shop Owner, Dealer and Salesman authenticate through the same identity service; token/session expiry and refresh are tested.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. One sign-in by email or mobile for 5 roles. No shop owner, no token refresh. Proof: `backend/app/routers/auth.py`, `backend/tests/test_auth.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: role `shop`, sign-in limit; `test_auth.py`, `test_shops_api.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### AUTH-002 — Implement backend RBAC enforcement

- **Status:** `IN_REVIEW`
- **Description:** Enforce permissions and role scopes in backend middleware/service layer, not only navigation.
- **Acceptance criteria:**
  - Negative tests prove each role cannot invoke unauthorized APIs even by direct request.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Every company endpoint names its roles; negative tests exist. Proof: `backend/app/security.py`, `backend/tests/test_roles.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `test_roles.py`, `test_shops_api.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### AUTH-003 — Enforce company and dealer data isolation

- **Status:** `NOT_STARTED`
- **Description:** Derive tenant and dealer scope from authenticated server context; use RLS where suitable.
- **Acceptance criteria:**
  - Cross-company and cross-dealer access tests fail safely; client-supplied company_id cannot widen access.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Company and dealer come from the server, never from the request. Proof: `backend/tests/test_tenancy.py`, `backend/tests/test_trade_delivery.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AUTH-004 — Implement role-aware APK landing and navigation

- **Status:** `IN_REVIEW`
- **Description:** Resolve the authenticated user's roles and assignments from the backend and load the correct dashboard.
- **Acceptance criteria:**
  - Role is not trusted from a client-selected dropdown; multiple/changed assignments are handled safely.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. The website opens the right portal per role. The APK refuses other roles. Proof: `frontend/src/lib/nav.ts`, `mobile/android/app/src/main/java/com/salesgate/sr/MainActivity.kt`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `mobile/android` 1.1. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### AUTH-005 — Implement account lifecycle and recovery

- **Status:** `NOT_STARTED`
- **Description:** Support invite/activation, suspended/disabled states, password recovery and session revocation according to existing policies.
- **Acceptance criteria:**
  - Disabled users cannot continue using protected APIs; recovery and activation flows are tested.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Admin can reset a password or remove a user. No suspended state; a reset does not end old sessions. Proof: `backend/app/routers/admin.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Shop onboarding and verification

#### SHOP-001 — Implement Shop Owner self-registration

- **Status:** `IN_REVIEW`
- **Description:** Create phone verification and owner/shop profile registration without requiring an admin-created account.
- **Acceptance criteria:**
  - A shop owner can create an account; server creates a PENDING_VERIFICATION application and records ownership.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No self sign-up.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `/join`, `POST /shops/join`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-002 — Capture shop address, category and GPS

- **Status:** `IN_REVIEW`
- **Description:** Collect structured Bangladesh address, category and location, with permission explanation and accuracy display.
- **Acceptance criteria:**
  - Coordinates, accuracy, capture timestamp and address are validated and stored; denied GPS has a clear manual review path.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Uploads place a shop in its union from latitude and longitude. No owner form. Proof: `backend/app/uploads.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: GPS or map pin; `ShopForm.tsx`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-003 — Implement shop photo/document upload

- **Status:** `IN_REVIEW`
- **Description:** Support secure image/document upload with size/type validation and ownership checks.
- **Acceptance criteria:**
  - Uploaded evidence is linked to the registration, access-controlled and retrievable by authorized reviewers.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No photo upload.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: photos only, no documents; `ShopPhotos.tsx`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-004 — Route verification request to dealer/territory

- **Status:** `IN_REVIEW`
- **Description:** Determine the responsible company/dealer from approved territory coverage rules.
- **Acceptance criteria:**
  - A submitted application creates one traceable verification request and routes it to an eligible dealer queue; unassigned cases are visible.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No verification request.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: nearest market with a dealer; `store.nearest_market`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-005 — Assign field verification task to salesman

- **Status:** `IN_REVIEW`
- **Description:** Allow authorized dealer users to assign or reassign verification tasks to eligible salesmen.
- **Acceptance criteria:**
  - Assignment history, due status and salesman notification are recorded; duplicate active assignments are prevented.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No verification task.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `/dealer/shops`, `/company/trade/shops`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-006 — Build salesman physical verification workflow

- **Status:** `IN_REVIEW`
- **Description:** Capture visit timestamp, GPS accuracy, actual location, photos, checklist, owner/contact confirmation and notes.
- **Acceptance criteria:**
  - Evidence is immutable/audited; server validates assignment and location policy; GPS alone cannot auto-approve a shop.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No verification visit.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `/sr/verify`. Needs internet; offline is the offline epic. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-007 — Build dealer/company verification review

- **Status:** `IN_REVIEW`
- **Description:** Provide evidence review and approve, reject or request-review actions for authorized reviewers.
- **Acceptance criteria:**
  - Only authorized reviewers can decide; reason is mandatory where required; decision and evidence history are retained.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No review.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `ShopRequests.tsx`, `store.decide`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-008 — Build owner verification tracking and appeals

- **Status:** `IN_REVIEW`
- **Description:** Show application timeline, status explanation, missing information and re-verification/appeal request.
- **Acceptance criteria:**
  - Owner receives status updates; pending/rejected states do not expose restricted ordering; appeals are auditable.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No status page.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `/shop`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-009 — Prevent duplicate and fraudulent shop records

- **Status:** `IN_REVIEW`
- **Description:** Implement duplicate candidate checks using phone, location and business attributes with human review.
- **Acceptance criteria:**
  - Potential duplicates are flagged, not silently merged; reviewer decisions are audited.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No duplicate check on shops.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: same mobile number, or close by with a similar name; `rules.duplicate_signs`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

### Catalog and shop ordering

#### ORD-001 — Implement product catalog and price visibility

- **Status:** `IN_REVIEW`
- **Description:** Expose company/dealer-approved products, categories, units, images, prices and availability to eligible shops.
- **Acceptance criteria:**
  - Catalog is tenant-scoped and only active/authorized products and price lists are shown.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Salesmen see priced products. No shop view, images or availability. Proof: `backend/app/field/orders.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: trade price and retail price; no product pictures exist. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ORD-002 — Implement product detail, cart and quantity validation

- **Status:** `IN_REVIEW`
- **Description:** Build product detail and cart with unit, price, stock and quantity rules.
- **Acceptance criteria:**
  - Cart totals are calculated server-side at submission; invalid or unavailable quantities are rejected clearly.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Cart and server prices for the salesman only. Proof: `frontend/src/lib/order.ts`, `backend/app/field/orders.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: cart in `/shop/buy`; no separate product page. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ORD-003 — Implement order placement and idempotency

- **Status:** `IN_REVIEW`
- **Description:** Allow verified/active shops to submit orders with unique request keys.
- **Acceptance criteria:**
  - Pending or unverified shops cannot place orders; retrying the same request does not create duplicate orders.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. A visit can end once, so a salesman cannot double an order. Shops cannot order. Proof: `backend/app/field/orders.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `client_key`; `test_shops_api.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ORD-004 — Implement dealer order queue and decision workflow

- **Status:** `IN_REVIEW`
- **Description:** Allow dealer to accept, reject or partially fulfill according to business rules.
- **Acceptance criteria:**
  - Every decision has actor, timestamp, reason where applicable and order status history.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. An order goes straight to delivery; the dealer cannot accept or reject.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: accept, lower, reject; `OrderDrawer.tsx`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ORD-005 — Implement order status timeline and notifications

- **Status:** `IN_REVIEW`
- **Description:** Expose order lifecycle to shop owner and dealer with clear timestamps.
- **Acceptance criteria:**
  - Statuses are driven by backend events; clients cannot arbitrarily advance order state.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. Status only, no timeline.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: timeline done; push notifications are the NOTIF epic. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ORD-006 — Implement reorder and purchase history

- **Status:** `IN_REVIEW`
- **Description:** Show past orders and allow safe reorder using current price/availability validation.
- **Acceptance criteria:**
  - Reorder creates a new order and does not copy stale price or stock assumptions.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No history or reorder for shops.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: `/shop/orders`, order again at today's price. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ORD-007 — Implement invoice linkage for delivered quantities

- **Status:** `IN_REVIEW`
- **Description:** Generate or link invoice records using actual delivery and approved financial rules.
- **Acceptance criteria:**
  - Ordered quantity is not treated as delivered sale; invoice calculations are reproducible and tested.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No invoices.
- **Implementation notes:** One invoice for each delivery, numbered, computed from delivered quantities and the price of the order; shop, dealer and salesman can open and print it. ADR 0006.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

### Dealer operations

#### DEAL-001 — Build Dealer dashboard with live operational KPIs

- **Status:** `IN_REVIEW`
- **Description:** Connect shop, verification, salesman, order, inventory, route and collection metrics to real data.
- **Acceptance criteria:**
  - KPI definitions are documented; filters respect dealer scope and date range.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Totals of orders, delivery and collection. No dashboard. Proof: `frontend/src/app/dealer/page.tsx`.
- **Implementation notes:** Page Today: waiting, late and today's orders, money owed, salesmen, problems on the way, low stock, returns, hand-overs. `GET /trade/dealer/today`.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`, `distribution.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### DEAL-002 — Implement salesman invitation and profile management

- **Status:** `NOT_STARTED`
- **Description:** Create/invite salesmen, activate/suspend accounts and maintain assignments.
- **Acceptance criteria:**
  - Only authorized dealer/company users can manage assigned salesmen; audit trail exists.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. The company adds salesmen and logins; the dealer cannot. Proof: `frontend/src/app/company/field/salesmen/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### DEAL-003 — Implement shop assignment and territory management

- **Status:** `NOT_STARTED`
- **Description:** Manage shop ownership/coverage and salesman territory assignment.
- **Acceptance criteria:**
  - No ambiguous overlapping ownership is introduced; assignment history and effective dates are recorded.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Markets per dealer, shops per route, salesman per day. No history. Proof: `backend/app/routers/field.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### DEAL-004 — Implement dealer order processing and dispatch preparation

- **Status:** `IN_REVIEW`
- **Description:** Prepare accepted orders for picking/dispatch and handle shortages.
- **Acceptance criteria:**
  - Dispatch preparation is distinct from order acceptance and delivery; inventory reservation rules are explicit.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No picking or dispatch step.
- **Implementation notes:** Accepting reserves stock; loading a salesman and delivering are separate steps. `delivering.py`, `stock.py`.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### DEAL-005 — Implement dealer collections and reports

- **Status:** `IN_REVIEW`
- **Description:** Show receivables, collection history, daily summaries and salesman collections.
- **Acceptance criteria:**
  - Financial data is scoped, reconciled and sourced from transaction records.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Cash book and collected amount per order. No receivables. Proof: `backend/app/trade/cash.py`.
- **Implementation notes:** Dues page, shop statement, payments by method, hand-over of the day's money. `dues.py`, `closing.py`.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### DEAL-006 — Implement dealer operational reports

- **Status:** `IN_REVIEW`
- **Description:** Provide sales, shop coverage, salesman, order and stock reports with filters/export if supported.
- **Acceptance criteria:**
  - Reports reconcile to source records and enforce dealer-level access.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Reports exist for the company, not for the dealer. Proof: `backend/app/trade/reports_router.py`.
- **Implementation notes:** Report over any period: goods, money, credits, orders, products, shops and who delivered. **Not built:** export to a file.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

### Inventory and stock ledger

#### INV-001 — Audit and define inventory locations and ledger model

- **Status:** `IN_REVIEW`
- **Description:** Map factory, company warehouse, dealer, salesman and any shop stock locations to existing schema.
- **Acceptance criteria:**
  - Approved stock-flow model defines source/destination, transaction types, batch/lot needs and ownership.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Company stock and uploaded shop stock. No dealer or salesman stock. Proof: `backend/app/factory/stock_ledger.py`.
- **Implementation notes:** Places company, dealer, salesman, shop, damaged, lost and count; see ADR 0004.
- **Test/evidence:** 2026-12-27: ADR 0004. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### INV-002 — Implement immutable inventory movement ledger

- **Status:** `IN_REVIEW`
- **Description:** Record every receipt, transfer, allocation, delivery, return, damage and adjustment.
- **Acceptance criteria:**
  - No stock quantity can change without a ledger movement; movements are transactional and auditable.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Company balance is computed from movements. There is no single movement table. Proof: `backend/app/factory/stock_ledger.py`, `backend/tests/test_factory_stock_ledger.py`.
- **Implementation notes:** Table `stock_moves`; a balance is the sum of its moves and no balance is stored. For dealer stock. The factory keeps its own ledger.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### INV-003 — Implement warehouse receiving and dealer transfers

- **Status:** `IN_REVIEW`
- **Description:** Receive factory finished goods and transfer stock to dealers.
- **Acceptance criteria:**
  - Source stock cannot go negative unless explicitly allowed; partial receipt and discrepancy handling are tested.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Lifting records what a dealer takes. No receipt step. Proof: `backend/app/trade/liftings.py`.
- **Implementation notes:** The dealer counts each lifting of the company; a difference needs a note and the company sees it. **Not built:** a dispatch document of the factory warehouse.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### INV-004 — Implement dealer stock and salesman allocation

- **Status:** `IN_REVIEW`
- **Description:** Receive dealer stock, allocate to salesman and reconcile balances.
- **Acceptance criteria:**
  - Transfers have source/destination, reference, actor and status; duplicate processing is prevented.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No dealer stock.
- **Implementation notes:** Load to and return from a salesman, with a key against doubles.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### INV-005 — Implement stock reservation and order availability

- **Status:** `IN_REVIEW`
- **Description:** Reserve or allocate inventory according to approved order workflow.
- **Acceptance criteria:**
  - Concurrent orders cannot oversell stock; cancellation releases reservations correctly.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No reservation.
- **Implementation notes:** An accepted order reserves; a cancelled one releases. One writer per dealer at a time. Works after the first stock entry of the dealer.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### INV-006 — Implement delivery, returns and damaged stock movements

- **Status:** `IN_REVIEW`
- **Description:** Post actual delivered quantities, returns and damage to ledger.
- **Acceptance criteria:**
  - Delivery, return and damage movements reconcile to order/dispatch and preserve original history.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Delivered and returned quantities are stored; they do not move any dealer stock. Proof: `backend/app/trade/delivery.py`.
- **Implementation notes:** Deliveries, returns and damage are moves. Damaged goods never go back to sellable stock.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### INV-007 — Implement low-stock and reconciliation views

- **Status:** `IN_REVIEW`
- **Description:** Provide stock balances, ledger history, discrepancies and low-stock alerts.
- **Acceptance criteria:**
  - Balances can be recomputed from ledger and match displayed balances in tests.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Run-out risk for company stock. Proof: `backend/app/factory/stock_risk.py`.
- **Implementation notes:** Balances, reserved, free and low stock on page Stock; the day closing explains differences.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

### Route optimization and planning

#### ROUTE-001 — Audit existing route engine and mapping services

- **Status:** `NOT_STARTED`
- **Description:** Inspect current OSRM, OR-Tools, map, route, territory and assignment implementations.
- **Acceptance criteria:**
  - Existing functionality and constraints are documented; no parallel engine is built without justification.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Engines and maps are described in the phase notes; no single audit yet. Proof: `PHASE_4_NOTES.md`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### ROUTE-002 — Build travel-time/distance matrix integration

- **Status:** `NOT_STARTED`
- **Description:** Integrate existing or approved OSRM routing to calculate road costs for eligible stops.
- **Acceptance criteria:**
  - Matrix handles invalid/unreachable coordinates, rate limits and caching; no straight-line distance is misrepresented as road distance.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. OSRM with road-graph fallback, tested. Proof: `backend/etl/osrm.py`, `backend/tests/test_roads_osrm.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### ROUTE-003 — Implement constrained route optimization

- **Status:** `NOT_STARTED`
- **Description:** Use existing or approved OR-Tools model for salesman assignment and stop order with capacity and working-hour constraints.
- **Acceptance criteria:**
  - Solver output is validated against constraints; infeasible/unassigned stops are explained.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. OR-Tools with working hours; dropped visits are listed. No load capacity. Proof: `backend/engines/routes.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### ROUTE-004 — Build dealer route review and publishing UI

- **Status:** `NOT_STARTED`
- **Description:** Display salesman, stops, sequence, distance, time, capacity, warnings and unassigned shops.
- **Acceptance criteria:**
  - Dealer can adjust and publish a reviewed route; publication creates immutable route version.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. Routes are edited by the company; the dealer cannot review or publish.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### ROUTE-005 — Implement route versioning and notifications

- **Status:** `NOT_STARTED`
- **Description:** Track drafts, published versions, changes and salesman acknowledgements.
- **Acceptance criteria:**
  - Re-optimization cannot silently overwrite active route; changes are auditable and users notified.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No route versions.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### ROUTE-006 — Implement route execution comparison

- **Status:** `NOT_STARTED`
- **Description:** Compare planned and actual stop sequence, time and distance.
- **Acceptance criteria:**
  - Deviation and completion metrics use timestamped field events and clearly expose missing data.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Planned against visited shops and order. No time or distance comparison. Proof: `backend/app/field/tracking.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Salesman field operations

#### FIELD-001 — Build Salesman dashboard and daily work session

- **Status:** `NOT_STARTED`
- **Description:** Show route, visits, targets, next stop, verification tasks and work-session controls.
- **Acceptance criteria:**
  - Dashboard prioritizes field actions; start/end work session is validated and audited.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Map, next shop, start and stop work. No targets or tasks. Proof: `frontend/src/app/sr/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### FIELD-002 — Implement attendance and work sessions

- **Status:** `NOT_STARTED`
- **Description:** Record start/end attendance with server timestamps and policy-compliant location evidence.
- **Acceptance criteria:**
  - Duplicate sessions and invalid transitions are rejected; corrections require authorized audit trail.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Server time, one check-in a day, start radius, stop. No correction screen. Proof: `backend/app/field/attendance.py`, `backend/tests/test_field_attendance.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### FIELD-003 — Implement shop visit check-in/check-out

- **Status:** `NOT_STARTED`
- **Description:** Capture visit arrival/departure, GPS accuracy, route and result.
- **Acceptance criteria:**
  - Visit belongs to assigned salesman/route; geofence is a signal, not standalone proof of visit.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Arrival, end, distance; only shops of the assigned market. Proof: `backend/app/field/orders.py`, `backend/tests/test_field_orders.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### FIELD-004 — Implement delivery confirmation and partial delivery

- **Status:** `IN_REVIEW`
- **Description:** Capture actual quantities, refusals, shortages and customer confirmation.
- **Acceptance criteria:**
  - Delivered quantities cannot exceed authorized dispatch; partial delivery has explicit reason and status.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. The dealer records part deliveries, not the salesman. No reason for a shortage. Proof: `backend/app/trade/delivery.py`.
- **Implementation notes:** Delivery in parts, a failed try with its reason, the rest later or closed. `delivery_trips`.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`, `distribution.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### FIELD-005 — Implement product returns and end-of-day reconciliation

- **Status:** `IN_REVIEW`
- **Description:** Record returns and reconcile salesman stock at end of session.
- **Acceptance criteria:**
  - Return condition/reason and inventory movement are linked; unresolved discrepancies remain visible.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Returns with a reason. No end-of-day stock check. Proof: `backend/app/field/orders.py`.
- **Implementation notes:** Returns with reason and condition; page Hand over compares cash and goods, and the dealer accepts with a written reason for a difference.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### FIELD-006 — Implement salesman target and daily summary view

- **Status:** `IN_REVIEW`
- **Description:** Show delivered sales, visit completion, collections and target progress.
- **Acceptance criteria:**
  - Metrics use defined actual delivered sales and source records; no hardcoded sample KPIs in production.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. The salesman sees no targets or daily summary.
- **Implementation notes:** Page "My month": targets against delivered goods, visits, visits with an order, money collected.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

### GPS tracking and geofencing

#### GPS-001 — Implement consent-aware tracking session lifecycle

- **Status:** `NOT_STARTED`
- **Description:** Start tracking only during authorized work sessions and make tracking state visible to salesman.
- **Acceptance criteria:**
  - Tracking begins/ends with session policy; permissions and disclosure are clear; no background tracking outside allowed session.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Only between Start and Stop, with a visible notice. Proof: `mobile/android/app/src/main/java/com/salesgate/sr/TrackService.kt`, `backend/tests/test_field_tracking_api.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### GPS-002 — Implement location collection and secure ingestion

- **Status:** `NOT_STARTED`
- **Description:** Capture coordinates, timestamp, accuracy and device/session metadata at configurable intervals.
- **Acceptance criteria:**
  - Backend validates authenticated session and scope; poor accuracy and stale/out-of-order points are handled.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Role, working hours, accuracy and time are checked. Proof: `backend/app/field/tracking_api.py`, `backend/tests/test_field_tracking.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### GPS-003 — Implement offline GPS queue and history

- **Status:** `NOT_STARTED`
- **Description:** Persist points locally and synchronize safely after connectivity returns.
- **Acceptance criteria:**
  - Unique point IDs prevent duplicate ingestion; history is retained separately from latest location.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Points are kept in a file and sent later; a repeat adds nothing. Proof: `mobile/android/app/src/main/java/com/salesgate/sr/Points.kt`, `backend/tests/test_field_tracking_api.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### GPS-004 — Build live dealer/company map and location history

- **Status:** `NOT_STARTED`
- **Description:** Display authorized active salesman locations, planned/actual route and last update time.
- **Acceptance criteria:**
  - Access is role-scoped; stale location is visibly labelled; no unauthorized user can query another dealer's team.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Live map for the company. Not for the dealer. Proof: `frontend/src/app/company/field/live/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### GPS-005 — Tune battery, interval and Android background behavior

- **Status:** `NOT_STARTED`
- **Description:** Test foreground service, locked screen, battery optimization and configurable update intervals.
- **Acceptance criteria:**
  - Documented device test matrix meets agreed accuracy/battery targets and complies with Android permissions.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Foreground service tried on an emulator. No real phone, battery not measured. Proof: `mobile/android/app/src/main/java/com/salesgate/sr/TrackService.kt`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Offline-first mobile

#### OFF-001 — Define offline capability and conflict policy

- **Status:** `IN_REVIEW`
- **Description:** Specify which routes, shops and actions are available offline and how conflicts resolve.
- **Acceptance criteria:**
  - Offline data scope, retention, conflict rules and user-visible sync states are approved.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No written policy.
- **Implementation notes:** Rules in ADR 0005; they need the owner's approval.
- **Test/evidence:** 2026-12-27: ADR 0005. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### OFF-002 — Implement local cache for assigned routes and shops

- **Status:** `IN_REVIEW`
- **Description:** Persist authorized route and essential shop details for field use.
- **Acceptance criteria:**
  - User can open downloaded assignments without connectivity; sensitive data is minimized and protected.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. Pages need a connection.
- **Implementation notes:** The pages of the salesman and today's lists open without internet; copies are deleted at sign-out. Not tried in the Android app on a phone.
- **Test/evidence:** 2026-12-27: `offline.spec.ts`, `outbox.test.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### OFF-003 — Implement durable transaction outbox

- **Status:** `IN_REVIEW`
- **Description:** Queue visits, deliveries, returns and collections with unique transaction IDs/idempotency keys.
- **Acceptance criteria:**
  - Queued actions survive app restart and cannot create duplicates when retried.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Only GPS points and Stop work wait on the phone. Visits and orders do not. Proof: `mobile/android/app/src/main/java/com/salesgate/sr/Points.kt`.
- **Implementation notes:** Visit, order, delivery, failed try, payment, return and problem report wait on the phone and are sent in order. **Not offline:** photos of a new shop, the hand-over. `outbox.ts`, `POST /field/sr/offline-visit`.
- **Test/evidence:** 2026-12-27: `offline.spec.ts`, `outbox.test.ts`, `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### OFF-004 — Implement background sync and conflict resolution

- **Status:** `IN_REVIEW`
- **Description:** Synchronize queued actions with server validation and visible retry/error state.
- **Acceptance criteria:**
  - Sync is resumable, idempotent and reports accepted, rejected and needs-review items.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. For GPS points only. Proof: `mobile/android/app/src/main/java/com/salesgate/sr/TrackService.kt`.
- **Implementation notes:** Sent when the internet is back and the app is open; a refused item stays with the server's reason. It is not sent while the app is closed.
- **Test/evidence:** 2026-12-27: `offline.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### OFF-005 — Implement offline UX and sync status

- **Status:** `IN_REVIEW`
- **Description:** Show offline banner, pending count, last sync and actionable failure messages.
- **Acceptance criteria:**
  - Users can distinguish saved locally from confirmed by server; no false success claims.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. The app shows how many points wait. Proof: `mobile/android/app/src/main/java/com/salesgate/sr/MainActivity.kt`.
- **Implementation notes:** "Saved on this phone, not sent yet" is separate from saved.
- **Test/evidence:** 2026-12-27: `offline.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

### Factory and distribution

#### FACT-001 — Implement finished-goods production entry

- **Status:** `NOT_STARTED`
- **Description:** Record product, batch, production date and finished quantity only.
- **Acceptance criteria:**
  - Production records create corresponding finished-goods inventory movements; raw-material workflows are not added to scope.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Finished cartons per day feed the company stock. No batch. Raw materials exist and stay. Proof: `backend/app/factory/production.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### FACT-002 — Implement factory dispatch and warehouse receiving

- **Status:** `NOT_STARTED`
- **Description:** Create dispatch, shipment and receiving confirmation between factory and company warehouse.
- **Acceptance criteria:**
  - Dispatch and receipt are separate states; quantity discrepancies and damaged goods are traceable.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No dispatch or warehouse receipt.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### FACT-003 — Connect warehouse to dealer replenishment

- **Status:** `NOT_STARTED`
- **Description:** Allow authorized company users to allocate and ship finished goods to dealers.
- **Acceptance criteria:**
  - Dealer stock increases only on confirmed receipt under approved transfer rules.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Lifting only; no confirmed receipt. Proof: `backend/app/trade/liftings.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### FACT-004 — Build factory and distribution dashboards

- **Status:** `NOT_STARTED`
- **Description:** Show production, finished-goods stock, dispatches, receipts and exceptions.
- **Acceptance criteria:**
  - All metrics derive from production and inventory records; role permissions are enforced.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Production and stock pages. No dispatch. Proof: `frontend/src/app/company/factory/stock/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Finance and collections

#### FIN-001 — Define financial ledger and invoice rules

- **Status:** `IN_REVIEW`
- **Description:** Document invoice basis, payment allocation, returns, adjustments, reversals and outstanding balance formula.
- **Acceptance criteria:**
  - Finance rules are approved and consistent with delivery-based sales; no silent mutation of posted transactions.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No finance rules for shops.
- **Implementation notes:** Append-only ledger, corrected by a reversal; ADR 0004.
- **Test/evidence:** 2026-12-27: ADR 0004, `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### FIN-002 — Implement invoice generation from actual delivery

- **Status:** `IN_REVIEW`
- **Description:** Create invoices according to approved delivered-quantity and price rules.
- **Acceptance criteria:**
  - Partial deliveries and returns produce correct invoice/adjustment records with reproducible calculations.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No invoices.
- **Implementation notes:** See ORD-007. Returns and credits are entries of the account, they do not change an invoice. **Not checked:** VAT rules.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### FIN-003 — Implement payments and partial collections

- **Status:** `IN_REVIEW`
- **Description:** Record cash/other approved payment methods, allocation, receipt and collector.
- **Acceptance criteria:**
  - Duplicate payment requests are prevented; payment records are immutable with reversal workflow.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. One collected amount per delivery and the dealer cash book. No payment records. Proof: `backend/app/trade/cash.py`.
- **Implementation notes:** Part payment, advance, payment without a delivery, cash, bKash, Nagad, Rocket and bank, reversal with a reason. No link to the wallets: the method is written down.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### FIN-004 — Implement outstanding balance and reconciliation

- **Status:** `IN_REVIEW`
- **Description:** Calculate shop/dealer balances and provide transaction history and reconciliation.
- **Acceptance criteria:**
  - Balance equals invoices minus allocated payments/credits; automated tests cover partial payments and returns.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No balance per shop.
- **Implementation notes:** Owed = delivered goods minus payments and credits, computed each time.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### FIN-005 — Build finance reports and permissions

- **Status:** `IN_REVIEW`
- **Description:** Provide collection, receivable, salesman and dealer reports.
- **Acceptance criteria:**
  - Reports reconcile to ledger and respect company/dealer/shop access boundaries.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Daily trade and lifting reports. Proof: `backend/app/trade/cash_api.py`.
- **Implementation notes:** Dealer report over a period, the company's page of all dealers (owed, overdue, late) and a list of who did what.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

### Forecast, hotspots and targets

#### AI-001 — Audit and preserve existing forecasting module

- **Status:** `NOT_STARTED`
- **Description:** Inspect current eight-week forecast, inputs, models, metrics and user-facing behavior.
- **Acceptance criteria:**
  - Existing forecast behavior is documented and regression tests protect working functionality.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. Described and protected by golden tests. Proof: `PHASE_3_NOTES.md`, `backend/tests/test_engines_golden.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AI-002 — Connect forecasts to actual delivered sales

- **Status:** `IN_REVIEW`
- **Description:** Use actual delivered sales as primary demand signal and preserve time-based evaluation.
- **Acceptance criteria:**
  - Forecast data lineage is clear; no order-only quantities are silently treated as realized demand.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. The forecast reads uploaded sales; delivered orders do not feed it.
- **Implementation notes:** Delivered goods follow the last uploaded week as weekly sales; orders never count. A gap in between is not filled. ADR 0006.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### AI-003 — Audit and improve geographic hotspots

- **Status:** `NOT_STARTED`
- **Description:** Use PostGIS/H3 and explainable criteria for demand, coverage gaps and opportunity areas.
- **Acceptance criteria:**
  - Hotspots show input period, methodology, confidence/limitations and explainable reason.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** working. H3, Gi*, reasons and source tags. Proof: `backend/engines/hotspots.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AI-004 — Implement target recommendation and approval

- **Status:** `NOT_STARTED`
- **Description:** Recommend salesman targets using history, forecast, territory, shops and working days.
- **Acceptance criteria:**
  - Management approval is required; target version and rationale are auditable.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Targets per shop, and manual targets per salesman. No approval or version. Proof: `backend/engines/targets.py`, `backend/app/factory/sr_targets.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### AI-005 — Build forecast/hotspot/target dashboards

- **Status:** `NOT_STARTED`
- **Description:** Present forecast vs actual, WAPE/MAE/bias, map hotspots and target achievement.
- **Acceptance criteria:**
  - Filters and drill-downs work; uncertainty and simulated data are clearly labelled.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Forecast, accuracy, hotspots, targets with tags. Proof: `frontend/src/app/company/forecast/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Analytics and recommendations

#### BI-001 — Define company KPI dictionary

- **Status:** `NOT_STARTED`
- **Description:** Define delivered sales, fulfillment, partial delivery, returns, coverage, route and collection formulas.
- **Acceptance criteria:**
  - Each KPI has formula, source tables, time basis, owner and test cases.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No KPI dictionary.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### BI-002 — Build Company Admin dashboard

- **Status:** `NOT_STARTED`
- **Description:** Connect sales, dealers, salesmen, shops, inventory, production, route and finance views.
- **Acceptance criteria:**
  - Company-level KPIs reconcile to source records and drill down within tenant boundary.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Dashboard with sales, alerts and analyses. Proof: `frontend/src/app/company/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### BI-003 — Build platform Super Admin dashboard

- **Status:** `NOT_STARTED`
- **Description:** Show company/user counts, platform health, jobs, security and audit events.
- **Acceptance criteria:**
  - Platform-only data is separated from tenant business data and access is restricted.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Company and login counts. No health or audit view. Proof: `frontend/src/app/admin/page.tsx`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### BI-004 — Implement explainable business recommendations

- **Status:** `NOT_STARTED`
- **Description:** Provide replenishment, overstock, stockout, assortment, shop opportunity and performance recommendations.
- **Acceptance criteria:**
  - Every recommendation includes rationale, data period, expected benefit, confidence/uncertainty and approval requirement.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Stock, range and hotspot advice with reasons. No approval. Proof: `backend/engines/inventory.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### BI-005 — Implement exports and report scheduling where required

- **Status:** `NOT_STARTED`
- **Description:** Provide controlled export and scheduled reports for authorized roles.
- **Acceptance criteria:**
  - Exports respect filters and access scopes; sensitive data is not exposed across tenants.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. CSV export of targets, stock and reports. No schedule. Proof: `backend/app/report_frame.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

### Notifications

#### NTF-001 — Implement device token registration and notification preferences

- **Status:** `IN_REVIEW`
- **Description:** Register Android devices and manage user notification preferences securely.
- **Acceptance criteria:**
  - Tokens are associated with authenticated user/device and can be revoked; preferences are respected.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No push notifications.
- **Implementation notes:** A phone is registered at sign-in in the Android app 1.2 and removed at sign-out. The phone's own settings turn messages off; there is no choice per kind of news. **Not tried** on a real phone.
- **Test/evidence:** 2026-12-27: `test_push.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md.
- **Commit/PR:** _Not available._

#### NTF-002 — Implement business event notifications

- **Status:** `IN_REVIEW`
- **Description:** Notify users about verification, orders, routes, stock, payments and targets using backend events.
- **Acceptance criteria:**
  - Notifications are role/tenant scoped, deduplicated and deep-link to authorized screens.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Alerts for company management only. Proof: `backend/app/alerts.py`.
- **Implementation notes:** Push messages through Firebase for all news of shops, dealers and salesmen; a tap opens the page. **Missing:** a message for a new shop request and for the automatic plan at 21:00. **Not tried** on a real phone.
- **Test/evidence:** 2026-12-27: `test_push.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md.
- **Commit/PR:** _Not available._

#### NTF-003 — Implement in-app notification center

- **Status:** `IN_REVIEW`
- **Description:** Show read/unread state, history and navigation to relevant records.
- **Acceptance criteria:**
  - Unread count and read state persist across devices and respect authorization.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Bell with read state for company management only. Proof: `frontend/src/components/AlertBell.tsx`.
- **Implementation notes:** Bell with unread count, the last 14 days and a link to the page. The read state is kept per user on the server.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

### Security, quality and release

#### QA-001 — Build automated authorization and tenant-isolation tests

- **Status:** `NOT_STARTED`
- **Description:** Test direct API access, cross-company, cross-dealer, shop ownership and role boundaries.
- **Acceptance criteria:**
  - Critical negative-access tests run in CI and fail on any data leakage.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Tests exist; CI cannot run them until the Neon secret is added. Proof: `backend/tests/test_tenancy.py`, `.github/workflows/ci.yml`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### QA-002 — Build end-to-end business workflow tests

- **Status:** `IN_REVIEW`
- **Description:** Test factory receipt → dealer stock → shop registration/verification → order → route → delivery → payment → analytics.
- **Acceptance criteria:**
  - Workflow passes against test data; stock and financial ledgers reconcile at each step.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Upload and analysis journey. Not the shop-to-payment flow. Proof: `frontend/e2e/app.spec.ts`.
- **Implementation notes:** _Not started._
- **Test/evidence:** 2026-12-27: this flow only; `e2e/shop.spec.ts` and a real run on the test branch. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### QA-003 — Build Android device and offline test matrix

- **Status:** `NOT_STARTED`
- **Description:** Test low-end devices, screen sizes, GPS permissions, background tracking, network loss and sync.
- **Acceptance criteria:**
  - Supported-device matrix is documented; critical workflows pass on physical devices/emulators.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. One emulator only; no device list.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### QA-004 — Implement monitoring, backups and operational runbooks

- **Status:** `NOT_STARTED`
- **Description:** Configure error monitoring, logs, metrics, backups, restore test and incident procedures using existing infrastructure.
- **Acceptance criteria:**
  - Restore is tested; alerts and runbooks exist; secrets are not committed.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. No monitoring, tested restore or runbook.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### QA-005 — Prepare Sylhet demo dataset and walkthrough

- **Status:** `NOT_STARTED`
- **Description:** Create clearly labelled simulated company, factory, warehouse, 3 dealers, 10 salesmen and 100 shops.
- **Acceptance criteria:**
  - Demo covers end-to-end workflow and visibly distinguishes simulated from real operational data.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** partial. Demo seeders exist; not with the numbers in this ticket. Proof: `backend/simulator/erp/kohinoor.py`.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._

#### QA-006 — Production readiness and release sign-off

- **Status:** `NOT_STARTED`
- **Description:** Complete regression, performance, security, migration and release checks.
- **Acceptance criteria:**
  - All release-blocking tests pass; known limitations and rollback plan are approved.
- **Dependencies:** Confirm from repository audit and ticket dependency map before starting.
- **Audit 2026-12-27:** missing. After all other tickets.
- **Implementation notes:** _Not started._
- **Test/evidence:** _Not available._
- **Commit/PR:** _Not available._


### Field operations and trade: real cases (2026-12-27)

#### ORD-008 — One approval path for shop and salesman orders

- **Status:** `IN_REVIEW`
- **Description:** Orders of a shop and of a salesman wait for the dealer in one queue. Each order stores who made it, by which way, and how the shop agreed.
- **Acceptance criteria:**
  - A salesman's order states how the shop agreed (spoken or by phone) and is not sale until the dealer accepts it.
  - The salesman sees the open orders of the shop before writing a new one.
  - Two requests with the same key make one order.
- **Dependencies:** ORD-004.
- **Implementation notes:** `orders.channel`, `created_by`, `confirmed_how`; migration `0011`.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`, `test_field_orders.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ORD-009 — Shop cancels an order; dealer writes a phone order

- **Status:** `IN_REVIEW`
- **Description:** A shop can cancel before anything is delivered. A dealer can write an order that came by phone.
- **Acceptance criteria:**
  - Cancelling after a delivery is refused.
  - A cancelled order releases its stock.
  - A dealer writes orders only for its own shops.
- **Dependencies:** ORD-008.
- **Implementation notes:** `POST /shops/me/orders/{id}/cancel`, `POST /trade/dealer/shops/{id}/orders`.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`, `shop.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### ORD-010 — Several deliveries of one order, failed tries and the rest

- **Status:** `IN_REVIEW`
- **Description:** An order can arrive in parts. Every try is kept.
- **Acceptance criteria:**
  - The sum of the deliveries never exceeds the order.
  - A failed try needs a reason and can carry a new day.
  - The rest stays open, or is closed with a reason.
- **Dependencies:** ORD-008, INV-005.
- **Implementation notes:** Table `delivery_trips`.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`, `distribution.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### RET-001 — Returns with approval, refund, replacement or credit

- **Status:** `IN_REVIEW`
- **Description:** The shop or the salesman asks; the dealer decides.
- **Acceptance criteria:**
  - Every return has a reason and a condition.
  - A credit appears in the ledger, a refund as money paid out.
  - Damaged goods never return to sellable stock.
- **Dependencies:** ORD-010, INV-006.
- **Implementation notes:** `returned.py`; page Returns.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### FIN-006 — The shop sees its own account

- **Status:** `IN_REVIEW`
- **Description:** Balance and every entry behind it, for the shop owner.
- **Acceptance criteria:**
  - Shop, salesman and dealer see the same balance.
  - Another shop's account is never visible.
- **Dependencies:** FIN-004.
- **Implementation notes:** `GET /shops/me/account`; page Account and the home page.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`, `distribution.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### FIN-007 — Disputes about an entry

- **Status:** `IN_REVIEW`
- **Description:** A shop marks an entry of its account as wrong and the dealer answers.
- **Acceptance criteria:**
  - A dispute never changes the ledger by itself.
  - The dealer closes it with a reversal or a reason.
- **Dependencies:** FIN-006.
- **Implementation notes:** The shop marks an entry as wrong or reports a payment; the dealer accepts with a reversal or credit, or refuses with a reason.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### DAY-001 — The salesman's day closing

- **Status:** `IN_REVIEW`
- **Description:** Money and goods handed over at the end of the day, accepted by the dealer.
- **Acceptance criteria:**
  - Expected cash and goods are computed from the day's records.
  - A difference needs a written reason and the dealer's acceptance.
  - Work that arrives after the closing counts in the next one.
- **Dependencies:** INV-004, FIN-003.
- **Implementation notes:** Table `sr_closings`; pages Hand over and Closings.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### PLAN-001 — The dealer's daily plan of shops

- **Status:** `IN_REVIEW`
- **Description:** The dealer decides each evening which salesman visits which shops; at 21:00 the suggestion counts by itself.
- **Acceptance criteria:**
  - Every suggested shop shows its reasons.
  - Promised payment days and arriving goods count.
  - The company cannot overwrite a dealer's plan.
- **Dependencies:** DEAL-003.
- **Implementation notes:** ADR 0003; migration `0010`; pages Plan and Dues.
- **Test/evidence:** 2026-12-27: `test_day_plan_rules.py`, `test_day_plan_api.py`, `dealer-plan.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### SHOP-010 — A salesman signs up a shop without a smartphone

- **Status:** `IN_REVIEW`
- **Description:** One form with details, place, checklist and photos. The dealer decides.
- **Acceptance criteria:**
  - The visit is stored with the request.
  - A mobile number with an open request is refused.
  - The shop counts only after the dealer's approval.
- **Dependencies:** SHOP-006, SHOP-007.
- **Implementation notes:** `POST /shops/tasks/new`; page `/sr/verify/new`. It needs internet.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### VEH-001 — Problem on the way

- **Status:** `IN_REVIEW`
- **Description:** The salesman reports a broken vehicle, a closed road or an accident.
- **Acceptance criteria:**
  - The dealer sees it on the page Today, management in the alerts.
  - Another dealer never sees it.
- **Dependencies:** FIELD-002.
- **Implementation notes:** Alert kind `problem_report`; `POST /field/sr/problem`. Goods stay with the salesman until the dealer moves them.
- **Test/evidence:** 2026-12-27: `test_distribution_flow.py`, `distribution.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### PRC-001 — Prices with a start date

- **Status:** `IN_REVIEW`
- **Description:** A price change counts from a day on; old orders keep their price.
- **Acceptance criteria:**
  - An order takes the price of its day.
  - A future price is visible to the company only.
- **Dependencies:** ORD-001.
- **Implementation notes:** Company page "Products and prices": a price from a day on, its history, withdraw, stop selling.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

#### AI-006 — Refill suggestions from delivered sales

- **Status:** `IN_REVIEW`
- **Description:** Suggest an order per shop from what was delivered before.
- **Acceptance criteria:**
  - Only delivered quantities count.
  - A shop with too few deliveries gets no suggestion, and the page says so.
- **Dependencies:** AI-002, ORD-010.
- **Implementation notes:** Suggestions on the order pages of the shop and the salesman, with the usual gap and the number of deliveries behind them.
- **Test/evidence:** 2026-12-27: `test_plan_rest_rules.py`, `test_plan_rest_api.py`, `trading.spec.ts`. Results in PROGRESS_LOG.md. Waits for the owner's review.
- **Commit/PR:** _Not available._

## Build status update protocol

After every ticket attempt, update this file in the same change/PR as the implementation:
1. Change the ticket status.
2. Add implementation notes with changed modules/files and migration/API names.
3. Record exact test commands and pass/fail results.
4. Add commit hash or pull-request reference.
5. Record any remaining limitations.
6. Update the progress summary and epic summary.
7. Add a dated entry to the build log below.

Do not claim that ChatGPT or Claude has built or tested anything unless the repository changes and test evidence are actually available in the current work session.

## Build log

| Date | Ticket(s) | Status change | Summary | Test evidence | Commit/PR |
|---|---|---|---|---|---|
| 2026-12-26 | — | Initialized | Combined project blueprint and UI/UX plan into ticket backlog. No source-code implementation has been performed. | Not applicable | — |
| 2026-12-27 | AUD-001 to AUD-006 | NOT_STARTED to IN_REVIEW | Audit of the existing system; an audit line on every ticket. | audit/SYSTEM_AUDIT.md | branch docs/backlog-audit |
| 2026-12-27 | ORD-008 to 010, RET-001, FIN-006, DAY-001, PLAN-001, SHOP-010, VEH-001 and 24 older tickets | to IN_REVIEW or IN_PROGRESS | Orders, stock, money, returns, day closing, the dealer's pages, work without internet. | PROGRESS_LOG.md, 2026-12-27 | branch lane-b/dealer-daily-plan, not committed |
| 2026-12-27 | ORD-007, DEAL-006, INV-003, FIELD-006, FIN-002, FIN-005, FIN-007, NTF-003, AI-002, AI-006, PRC-001 | to IN_REVIEW | Invoices, messages about money, goods received, prices by day, reports, news, refill suggestions. NTF-002 stays in progress (no phone push). | PROGRESS_LOG.md, 2026-12-27 | branch lane-b/dealer-daily-plan, not committed |

## Decision log

| Date | Decision | Reason / evidence | Approved by |
|---|---|---|---|
| 2026-12-27 | One website = one company. Another customer gets its own copy and database. Replaces "strict multi-company data isolation". `company_id` stays in the tables. | Owner's answer | Project owner |
| 2026-12-27 | No mobile verification (OTP) in version 1. | No SMS provider; added later | Project owner |
| 2026-12-27 | After the audit, build the Shop Owner flow first. | Largest missing part | Project owner |
| 2026-12-27 | The company is Alsaim LTD, with one admin login to maintain the project. Old companies and admins are deleted. On the live database only after a second confirmation. | Owner's request | Project owner |
| 2026-12-27 | Raw materials and wastage stay as they are; nothing is added. | They work and SRS FR-PRD needs them | Approved plan |
| 2026-12-26 | Treat the existing codebase as source of truth; audit before rewriting. | Prevents duplicate systems and loss of working functionality. | Pending project owner confirmation |
| 2026-12-26 | One Android APK for Shop Owner, Dealer and Salesman. | Core product requirement. | Project blueprint |
| 2026-12-26 | Shop Owner self-registration followed by physical salesman verification and authorized review. | Core onboarding and trust workflow. | Project blueprint |

## Claude execution prompt

You are the implementation lead for SmartSales. Read this entire file before touching code.

1. Inspect the actual repository and complete `AUD-001` through `AUD-006` first. Do not start feature coding before the audit is complete and the implementation map is documented.
2. Use this file as the authoritative ticket backlog. Work on **one ticket at a time** in dependency order.
3. Before starting a ticket, confirm its dependencies and inspect existing implementation. If existing code already satisfies it, provide evidence rather than rewriting it.
4. For each ticket, make the smallest safe change that satisfies its acceptance criteria. Preserve working features and current stack.
5. Add/update migrations, API documentation, automated tests and UI states as appropriate.
6. Run relevant tests and report exact commands and results. Never fabricate test results, screenshots, commits or completion.
7. Update this file after every ticket: status, implementation notes, test evidence, files changed, commit/PR, blockers, progress counts and build log.
8. Do not mark a ticket `DONE` until all acceptance criteria pass. If blocked, mark `BLOCKED` and explain what is needed.
9. Keep backend authorization authoritative. Frontend role-based navigation is not security.
10. Do not use fake production metrics or simulated records without clearly labelling them.
11. Do not implement multiple tickets in a single change unless they are inseparable prerequisites; explain the reason and update each ticket independently.
12. At the end of each work session, report: ticket ID, what changed, tests run, result, remaining work, next ticket and updated status-file path.

### First action

Start with `AUD-001 — Inventory repository, apps and environments`. Report what repository/files are actually available. If the source repository is not mounted or connected, stop and request access rather than inventing its structure.

## Ticket list index

| ID | Epic | Title |
|---|---|---|
| AUD-001 | Phase 0 — Existing-system audit | Inventory repository, apps and environments |
| AUD-002 | Phase 0 — Existing-system audit | Audit database schema and data ownership |
| AUD-003 | Phase 0 — Existing-system audit | Audit authentication and authorization |
| AUD-004 | Phase 0 — Existing-system audit | Audit business modules and API contracts |
| AUD-005 | Phase 0 — Existing-system audit | Create baseline build and test report |
| AUD-006 | Phase 0 — Existing-system audit | Approve implementation map and ticket dependencies |
| ARC-001 | Foundation and architecture | Define multi-tenant domain and ownership model |
| ARC-002 | Foundation and architecture | Define role and permission matrix |
| ARC-003 | Foundation and architecture | Define API conventions and error contract |
| ARC-004 | Foundation and architecture | Define audit and business-event strategy |
| ARC-005 | Foundation and architecture | Define background jobs and realtime boundaries |
| UX-001 | Design system and experience | Create UI/UX reference board and product direction |
| UX-002 | Design system and experience | Define design tokens and typography |
| UX-003 | Design system and experience | Build shared component library |
| UX-004 | Design system and experience | Design unified APK navigation shell |
| UX-005 | Design system and experience | Design responsive web dashboard shell |
| UX-006 | Design system and experience | Design Shop Owner dashboard and states |
| UX-007 | Design system and experience | Design Dealer dashboard and workflows |
| UX-008 | Design system and experience | Design Salesman field dashboard and workflows |
| UX-009 | Design system and experience | Design Company Admin and Super Admin dashboards |
| UX-010 | Design system and experience | Create screen inventory and screen-to-API map |
| AUTH-001 | Identity, roles and tenant security | Implement or adapt shared authentication |
| AUTH-002 | Identity, roles and tenant security | Implement backend RBAC enforcement |
| AUTH-003 | Identity, roles and tenant security | Enforce company and dealer data isolation |
| AUTH-004 | Identity, roles and tenant security | Implement role-aware APK landing and navigation |
| AUTH-005 | Identity, roles and tenant security | Implement account lifecycle and recovery |
| SHOP-001 | Shop onboarding and verification | Implement Shop Owner self-registration |
| SHOP-002 | Shop onboarding and verification | Capture shop address, category and GPS |
| SHOP-003 | Shop onboarding and verification | Implement shop photo/document upload |
| SHOP-004 | Shop onboarding and verification | Route verification request to dealer/territory |
| SHOP-005 | Shop onboarding and verification | Assign field verification task to salesman |
| SHOP-006 | Shop onboarding and verification | Build salesman physical verification workflow |
| SHOP-007 | Shop onboarding and verification | Build dealer/company verification review |
| SHOP-008 | Shop onboarding and verification | Build owner verification tracking and appeals |
| SHOP-009 | Shop onboarding and verification | Prevent duplicate and fraudulent shop records |
| ORD-001 | Catalog and shop ordering | Implement product catalog and price visibility |
| ORD-002 | Catalog and shop ordering | Implement product detail, cart and quantity validation |
| ORD-003 | Catalog and shop ordering | Implement order placement and idempotency |
| ORD-004 | Catalog and shop ordering | Implement dealer order queue and decision workflow |
| ORD-005 | Catalog and shop ordering | Implement order status timeline and notifications |
| ORD-006 | Catalog and shop ordering | Implement reorder and purchase history |
| ORD-007 | Catalog and shop ordering | Implement invoice linkage for delivered quantities |
| DEAL-001 | Dealer operations | Build Dealer dashboard with live operational KPIs |
| DEAL-002 | Dealer operations | Implement salesman invitation and profile management |
| DEAL-003 | Dealer operations | Implement shop assignment and territory management |
| DEAL-004 | Dealer operations | Implement dealer order processing and dispatch preparation |
| DEAL-005 | Dealer operations | Implement dealer collections and reports |
| DEAL-006 | Dealer operations | Implement dealer operational reports |
| INV-001 | Inventory and stock ledger | Audit and define inventory locations and ledger model |
| INV-002 | Inventory and stock ledger | Implement immutable inventory movement ledger |
| INV-003 | Inventory and stock ledger | Implement warehouse receiving and dealer transfers |
| INV-004 | Inventory and stock ledger | Implement dealer stock and salesman allocation |
| INV-005 | Inventory and stock ledger | Implement stock reservation and order availability |
| INV-006 | Inventory and stock ledger | Implement delivery, returns and damaged stock movements |
| INV-007 | Inventory and stock ledger | Implement low-stock and reconciliation views |
| ROUTE-001 | Route optimization and planning | Audit existing route engine and mapping services |
| ROUTE-002 | Route optimization and planning | Build travel-time/distance matrix integration |
| ROUTE-003 | Route optimization and planning | Implement constrained route optimization |
| ROUTE-004 | Route optimization and planning | Build dealer route review and publishing UI |
| ROUTE-005 | Route optimization and planning | Implement route versioning and notifications |
| ROUTE-006 | Route optimization and planning | Implement route execution comparison |
| FIELD-001 | Salesman field operations | Build Salesman dashboard and daily work session |
| FIELD-002 | Salesman field operations | Implement attendance and work sessions |
| FIELD-003 | Salesman field operations | Implement shop visit check-in/check-out |
| FIELD-004 | Salesman field operations | Implement delivery confirmation and partial delivery |
| FIELD-005 | Salesman field operations | Implement product returns and end-of-day reconciliation |
| FIELD-006 | Salesman field operations | Implement salesman target and daily summary view |
| GPS-001 | GPS tracking and geofencing | Implement consent-aware tracking session lifecycle |
| GPS-002 | GPS tracking and geofencing | Implement location collection and secure ingestion |
| GPS-003 | GPS tracking and geofencing | Implement offline GPS queue and history |
| GPS-004 | GPS tracking and geofencing | Build live dealer/company map and location history |
| GPS-005 | GPS tracking and geofencing | Tune battery, interval and Android background behavior |
| OFF-001 | Offline-first mobile | Define offline capability and conflict policy |
| OFF-002 | Offline-first mobile | Implement local cache for assigned routes and shops |
| OFF-003 | Offline-first mobile | Implement durable transaction outbox |
| OFF-004 | Offline-first mobile | Implement background sync and conflict resolution |
| OFF-005 | Offline-first mobile | Implement offline UX and sync status |
| FACT-001 | Factory and distribution | Implement finished-goods production entry |
| FACT-002 | Factory and distribution | Implement factory dispatch and warehouse receiving |
| FACT-003 | Factory and distribution | Connect warehouse to dealer replenishment |
| FACT-004 | Factory and distribution | Build factory and distribution dashboards |
| FIN-001 | Finance and collections | Define financial ledger and invoice rules |
| FIN-002 | Finance and collections | Implement invoice generation from actual delivery |
| FIN-003 | Finance and collections | Implement payments and partial collections |
| FIN-004 | Finance and collections | Implement outstanding balance and reconciliation |
| FIN-005 | Finance and collections | Build finance reports and permissions |
| AI-001 | Forecast, hotspots and targets | Audit and preserve existing forecasting module |
| AI-002 | Forecast, hotspots and targets | Connect forecasts to actual delivered sales |
| AI-003 | Forecast, hotspots and targets | Audit and improve geographic hotspots |
| AI-004 | Forecast, hotspots and targets | Implement target recommendation and approval |
| AI-005 | Forecast, hotspots and targets | Build forecast/hotspot/target dashboards |
| BI-001 | Analytics and recommendations | Define company KPI dictionary |
| BI-002 | Analytics and recommendations | Build Company Admin dashboard |
| BI-003 | Analytics and recommendations | Build platform Super Admin dashboard |
| BI-004 | Analytics and recommendations | Implement explainable business recommendations |
| BI-005 | Analytics and recommendations | Implement exports and report scheduling where required |
| NTF-001 | Notifications | Implement device token registration and notification preferences |
| NTF-002 | Notifications | Implement business event notifications |
| NTF-003 | Notifications | Implement in-app notification center |
| QA-001 | Security, quality and release | Build automated authorization and tenant-isolation tests |
| QA-002 | Security, quality and release | Build end-to-end business workflow tests |
| QA-003 | Security, quality and release | Build Android device and offline test matrix |
| QA-004 | Security, quality and release | Implement monitoring, backups and operational runbooks |
| QA-005 | Security, quality and release | Prepare Sylhet demo dataset and walkthrough |
| QA-006 | Security, quality and release | Production readiness and release sign-off |
| ORD-008 | Field operations and trade: real cases (2026-12-27) | One approval path for shop and salesman orders |
| ORD-009 | Field operations and trade: real cases (2026-12-27) | Shop cancels an order; dealer writes a phone order |
| ORD-010 | Field operations and trade: real cases (2026-12-27) | Several deliveries of one order, failed tries and the rest |
| RET-001 | Field operations and trade: real cases (2026-12-27) | Returns with approval, refund, replacement or credit |
| FIN-006 | Field operations and trade: real cases (2026-12-27) | The shop sees its own account |
| FIN-007 | Field operations and trade: real cases (2026-12-27) | Disputes about an entry |
| DAY-001 | Field operations and trade: real cases (2026-12-27) | The salesman's day closing |
| PLAN-001 | Field operations and trade: real cases (2026-12-27) | The dealer's daily plan of shops |
| SHOP-010 | Field operations and trade: real cases (2026-12-27) | A salesman signs up a shop without a smartphone |
| VEH-001 | Field operations and trade: real cases (2026-12-27) | Problem on the way |
| PRC-001 | Field operations and trade: real cases (2026-12-27) | Prices with a start date |
| AI-006 | Field operations and trade: real cases (2026-12-27) | Refill suggestions from delivered sales |
