Read and follow AGENTS.md before doing anything in this repo.

@AGENTS.md

## Project context

**Update this section at the end of every piece of work, before the last commit.** Rewrite "Now" in place, correct what changed in the rest, and keep it short: history belongs in `PROGRESS_LOG.md`. The repo is public, so no logins, secrets or personal data here.

### What it is
Salesgate (Smartsales): sales and distribution software for consumer goods companies in Sylhet, Bangladesh. Four kinds of people use it:

| Who | Pages | Does |
|---|---|---|
| Company | `/company`, `/production`, `/admin` | dealers, areas, products, prices, supply to dealers, analyses, collected data |
| Dealer | `/dealer` | orders, stock, routes, morning goods, hand-ins, cash, dues, attendance |
| Salesman | `/sr` | the day: start work, route, deliver, collect money, returns, hand in |
| Shop owner | `/shop` | orders, pending goods, returns, account |

Goods and money move company → dealer → salesman → shop, and back as payments and returns: `docs/salesgate/DATA_FLOW.md`.

### How it is built
- `backend/`: FastAPI, SQL through SQLAlchemy `text()`, Alembic, Postgres with PostGIS. Code by area in `app/trade`, `app/field`, `app/factory`, `app/shops`, `app/collect` (data behind each order); endpoints in `app/routers`; analyses in `engines`.
- `frontend/`: Next.js 15, React 19, Tailwind 4. Logic in `src/lib`, shared parts in `src/components/app`. Bangla and English.
- `mobile/android`: one Kotlin app that shows the website's pages. Current version 1.7 (version code 8).
- Hosting: Render redeploys when `main` is pushed to the remote `smartsales`; `origin` is kept the same. The database is on Neon.

### How it works, easy to get wrong
- Stock is the sum of `stock_moves`; there is no stored total to edit.
- A phone may send the same thing twice: writes carry a `client_key` and count once. Offline work waits in an outbox.
- Pages ask for new data every 10 seconds; there is no live push of data.
- Every product quantity shows its amount in taka, calculated by the server.
- The dealer's yes to the salesman's hand-in ends the salesman's day. There is no "Finish day" button.
- Every order leaves a copy that is never changed (`order_snapshots`) and an event (`data_events`) that the job loop works off. A fault there never stops an order.
- A map shows the real road route or no line, never a straight line.

### Now (2026-12-31)
- **Live:** commit `51adcfd`, database at migration `0021`. Steps A1 to J18 of `features.json`.
- **Finished on `salesgate-android`, not live:** K1 to K6, automatic data collection behind every order and the company's section Data Management (`/company/data`). It makes no forecasts. See `docs/salesgate/DATA_COLLECTION.md`.
- **Next:** the owner decides about the release. Order: migration `0022` on the live database, push, restart the laptop's worker. The owner also tries J1 to J18 on a phone with the demo people.
- **Not checked:** the live site with a login, a real phone, `live.spec.ts`, `live-erp.spec.ts`, the weather collection with real shops.
- **Known limits:** a purchase from the company is valued at the trade price, because there is no separate company price. The free weather address is for non-commercial use only (`OPEN_METEO_KEY` for the paid one).
- **Tests:** 37 server tests fail on a local database without the reference data; that is known and not new. `test_trade_cash`, `test_trade_dealers`, `test_factory_production` and `test_tenancy` disturb each other in one database and pass alone.

### Where to read more
`docs/salesgate/PROGRESS.md` (latest steps), `docs/salesgate/DECISIONS.md` (why), `GLOSSARY.md` (words), end of `PROGRESS_LOG.md` (history). `STATE.md` is from 2026-12-21 and out of date.

### After every piece of work
1. Add an entry to `PROGRESS_LOG.md`: request, what was done, database, checks, what was not done.
2. Update `docs/salesgate/PROGRESS.md` and, if a step or a decision changed, `features.json` and `DECISIONS.md`.
3. Update "Now" above, and the rest of this section if it is no longer true.
4. Commit. Push only with the owner's yes.

## The Android redesign (branch `salesgate-android`)

When the owner says continue, read MASTER_PROMPT.md section 2 and follow it.

- Working files: `docs/salesgate/` (`features.json`, `PROGRESS.md`, `DECISIONS.md`, `AUDIT.md`). Design: `design/screens/`, exact sizes in `design/html/`.
- One Android app (`mobile/android`, Kotlin) shows the website's pages `/sr`, `/dealer` and `/shop`. New screens therefore need a deployment, not a new APK.
- Checks: `TEST_DATABASE_URL=<throwaway database on this computer> scripts/check.sh`, or `scripts/check.sh quick`. Pictures at 360×800: `scripts/screens.sh bn dark`.
- The `.env` file points at the live database. Never migrate, seed or test there.

Rules that always hold:
1. Extend, never rebuild. Do not delete, rename or replace a working function, table or API.
2. Database changes only add things.
3. Money, stock and route history is never edited or deleted. A correction is a new entry.
4. The server decides: visit status, stock, prices, credit, routes, permissions.
5. A step is done only when its checks pass, its screenshots were compared, and it is committed.
6. Never claim something works without evidence.
7. No fake data in the product.
8. Never commit secrets. Never release without the owner's yes.
9. Do not weaken, skip or delete a check to make a step pass.
10. No colour or size written in a screen: use the classes of `frontend/src/app/app.css` and the parts in `frontend/src/components/app/`. `appLook.test.ts` checks this.
