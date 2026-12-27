# Implementation plan (AUD-006)

Order after the audit. One ticket is one branch and one pull request. Status is in `docs/backlog/archive/TICKETS-2026-12.md`.

## Now: the Shop Owner flow

A shop signs up, a salesman visits, the dealer approves, the shop orders, the dealer accepts and delivers.

| Step | Tickets | Existing code it builds on |
|---|---|---|
| 1 | ARC-001, ARC-002, AUTH-001, AUTH-002 | `backend/app/security.py`, `backend/app/models.py`, `backend/app/config.py` |
| 2 | SHOP-001, SHOP-002, SHOP-003 | `backend/app/uploads.py` (area lookup), `backend/app/blobs.py`, `frontend/src/components/PlaceSearch.tsx` |
| 3 | SHOP-004, SHOP-005 | `backend/app/routers/field.py` (markets), `backend/app/alerts.py` |
| 4 | SHOP-006 | `backend/app/field/checkin.py` (distance), `frontend/src/app/sr/` |
| 5 | SHOP-007, SHOP-009, SHOP-008 | `frontend/src/app/dealer/`, `route_shops` |
| 6 | ORD-001, ORD-002, ORD-003 | `backend/app/field/orders.py`, `frontend/src/lib/order.ts` |
| 7 | ORD-004, ORD-005, ORD-006 | `backend/app/trade/inbox.py`, `backend/app/trade/delivery_router.py` |
| 8 | UX-004, AUTH-004 | `mobile/android/`, `frontend/src/components/Shell.tsx` |
| 9 | QA-002 (this flow) | `frontend/e2e/` |

Rules for this flow:

- A request stays out of `shops` until it is approved, because the engines read every row there.
- A shop's order starts as `requested`. Accepting makes it `placed`, and the present delivery flow takes over.
- Every reader of `orders` must leave out `requested`: `trade/inbox.py`, `trade/sales.py`, `trade/reports.py`, `trade/delivery_router.py`, `routers/factory.py`.
- `SITE_COMPANY` names the one company of the website. Sign-up goes there and the admin page has no "Add company".

## Epics and the code they build on

Proof per ticket is in `FEATURE_GAP.md`; endpoints are in `API_AUDIT.md`.

| Epic | Existing code | Existing API |
|---|---|---|
| ARC, AUTH | `backend/app/security.py`, `backend/app/routers/auth.py`, `backend/app/routers/admin.py` | `/auth`, `/admin` |
| UX | `frontend/src/components/`, `frontend/src/lib/nav.ts` | none |
| SHOP | `backend/app/uploads.py`, `backend/app/blobs.py` | none yet |
| ORD | `backend/app/field/orders.py`, `backend/app/trade/inbox.py` | `/field/sr`, `/trade/dealer/orders` |
| DEAL | `backend/app/trade/`, `frontend/src/app/dealer/` | `/trade` |
| INV, FACT | `backend/app/factory/` | `/factory` |
| ROUTE | `backend/engines/routes.py`, `backend/app/routers/field.py` | `/engines/routes`, `/field` |
| FIELD, GPS, OFF | `backend/app/field/`, `mobile/android/` | `/field/sr` |
| FIN | `backend/app/trade/cash.py` | `/trade/cash` |
| AI, BI | `backend/engines/`, `backend/app/report_frame.py` | `/engines`, `/trade/reports` |
| NTF | `backend/app/alerts.py`, `frontend/src/components/AlertBell.tsx` | `/alerts` |
| QA | `backend/tests/`, `frontend/e2e/`, `.github/workflows/ci.yml` | none |

## Later, in this order

1. Dealer stock and stock movements (INV, DEAL-004, FACT-002, FACT-003).
2. Invoices, payments and balance per shop (FIN, ORD-007, DEAL-005).
3. Offline visits and orders (OFF).
4. Notifications, dealer reports, KPI list, forecast from delivered orders (NTF, DEAL-001, DEAL-006, BI, AI-002).
5. Device tests, monitoring, tested restore, sign-off (QA-003, QA-004, QA-006).

## Open questions

- Who records a delivery: the dealer (today) or the salesman (backlog)?
- When is stock reserved: on order, or when the dealer accepts?

## Blockers

- CI needs the secret `NEON_API_KEY` and the variable `NEON_PROJECT_ID` from the repository owner.
- The live database is near the size limit of a free Neon plan. See `DATABASE_AUDIT.md`.
