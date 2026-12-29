# Audit of the three apps (2026-12-28)

What the code did before the redesign, and what was added. Paths are from the repo root.

## Stack
| Part | What it is |
|---|---|
| Apps | One Android app, `mobile/android` (Kotlin, `com.salesgate.sr`). After sign-in it shows the website's pages of the role: `/sr`, `/dealer`, `/shop`. It does check-in, position tracking and push messages itself |
| Website | `frontend/`: Next.js 15, React 19, Tailwind 4 |
| Server | `backend/`: FastAPI, SQLAlchemy, Alembic migrations |
| Database | Postgres with PostGIS (Neon). **The `.env` file points at the live database** |
| Offline | IndexedDB queue (`frontend/src/lib/outbox.ts`) and a service worker (`frontend/public/sw.js`) |
| Map | MapLibre with a light style; road routes from the server |
| Sign-in | Token per user; role and company are checked by the server on every request |
| Tests | pytest, Vitest, Playwright with a faked API |
| APK | expo.dev, profile `preview` in `mobile/eas.json`, signed with a local key that is not in git |

## Functions
| Step | Before | Now | Code | Tests |
|---|---|---|---|---|
| Routes and stops | Partial: routes per market, no stored stop per day, no result | Works | `backend/app/trade/day_plan_store.py`, `backend/app/trade/missed_store.py` | `test_day_plan_api.py`, `test_missed_api.py` |
| Visit proof | Partial: only the start position | Works | `backend/app/field/verdict.py` | `test_verdict.py` |
| Missed shops | Missing | Works, section 5 with its 12 tests | as above | `test_missed_rules.py`, `test_missed_api.py` |
| Stock ledger (C1) | Worked: moves only added, rows locked, opening by a count | Unchanged | `backend/app/trade/stock.py` | `test_distribution_flow.py` |
| One order engine (C2) | Worked | Unchanged | `backend/app/shops/orders.py` | `test_shops_api.py`, `test_distribution_flow.py` |
| Salesman adds a shop (C3) | Worked, without the claim by SMS | Same; SMS needs a provider and a key | `backend/app/routers/shops.py` | `test_shops_api.py` |
| Dealer buys from the company (C6) | Missing | Works: ask, approve all or part, numbered challan, count, damaged pieces with a photo | `backend/app/trade/company_orders*.py`, `receipts.py` | `test_company_orders.py`, `test_morning.py` |
| Morning goods (C7) | Missing; the evening existed | Works, counted by both | `backend/app/trade/handover.py`, `closing.py` | `test_morning.py`, `test_distribution_flow.py` |
| Follow the delivery (C8) | Partial: no position | Works, only while this shop is next | `backend/app/shops/track.py` | `test_shop_track.py` |
| Credit limit (D1) | Partial: a warning only | An order above the limit needs a separate yes, which is recorded. Limits of dealers wait for the owner | `backend/app/trade/dues.py` | `test_morning.py` |
| Balanced books (D2) | Missing | Worked out from the same records, so old balances are in it from the start | `backend/app/trade/books.py` | `test_morning.py` |
| Bills, returns, payment numbers (D3 to D5) | Worked | Unchanged | `backend/app/trade/dues.py`, `messages.py` | `test_plan_rest_api.py`, `test_distribution_flow.py` |
| Suggestions (E1 to E4) | Missing for the dealer | Work, with the reason in one line | `company_orders.py`, `handover.py`, `tips.py` | `test_company_orders.py`, `test_morning.py` |

## Risks
- Nothing of this has been tried on a real phone yet. The owner tests the APK.
- The app shows the live website, so new screens need a deployment: migrations 0016 to 0018 first, then the code.
- Analyses run on the owner's laptop, not on the server.
- Accuracy of the suggestions on real sales is not proven; all sales in the database are simulated.
- Alembic reports one old difference between model and database (`sales_daily.shop_id`), from before this work.

# Audit against the full distribution workflow (2026-12-30)

What the owner's master prompt and the quantity-and-taka rule ask for, against the code of commit `d286678`.

| Step | Works already | Gap |
|---|---|---|
| J1 Part delivery | Trips, delivered quantity per line, repeats by key | Without a next day the rest was closed; it must stay pending |
| J2 Returns | Request, dealer's decision, credit, stock move | The salesman's collection and the hand-over to the dealer were not recorded |
| J3 Dealer's orders | Accept, reject, events | No new delivery date, no cancel after acceptance |
| J4 Company orders | Ask, approve, challan, count | One count per day: no part receipts, no expected day, suggestion ignores goods on the way |
| J5 Amounts | Unit price copied on the order line; invoices | Stock, morning goods, hand-in and receipts show pieces only |
| J6 Order page | Board of orders, stock page, buy page | Not on one page; the page offers "Deliver" and "Return" by hand |
| J7 Morning goods | Need, suggestion, count by both | Only today; no opening and closing stock, no extra goods, no return summary |
| J8 Handing in | Cash and goods against the books | A separate "Finish day"; a difference needs no word of the dealer; no breakdown |
| J9 Today's route | Live map, day of a salesman, emergencies | Emergencies and visits to check are separate pages |
| J10 Next day's route | Suggestion, leave, edit, save | Open at any time; no coverage check; the list of other shops has no filters |
| J11 Salesman's day | Route map, visit, order, deliver, collect | No product boxes, no payment receipt, no list of all orders of the day |
| J12 My month | Four sums and targets | No graphs, no earlier months |
| J13 New shops | Sign-up, visit, approval | **Bug found:** a shop gets a dealer only from a market with a place within 15 km. Without one, `dealer_id` stays empty and no dealer sees the shop. A phone number is required |
| J14 Shop owner | Orders, invoices, statement, returns | Pending pieces and their amount, collection of a return |
| J15 Attendance | Days with start, end, exits | No orders, deliveries, money; no graph |
| J16 Accounts, cash | Ledgers of shops and of the company | The shop list has no sums; the cash book has only entries with the company |
| J17 Report | Any period | No filters, no comparison of months |

Not changed, because they work: sign-in, roles, visit proof, routes on real roads, missed shops, offline queue, company
areas, holidays, price list, books, invoices, Android tracking.
