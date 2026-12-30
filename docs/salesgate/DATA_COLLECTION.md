# Automatic data collection

What is kept of every order for later demand forecasting. Nothing here forecasts, and no order waits for it. Code: `backend/app/collect/`. Pages: `/company/data`.

## The way of an order
```text
shop owner or salesman saves an order (one transaction)
  ├─ orders, order_lines, order_events          as before
  ├─ order_snapshots, order_line_snapshots      the facts of this moment, never changed later
  └─ data_events                                 one row per event key, status "waiting"
                 │
worker (inside every loop of app.jobs, when no other job waits)
  ├─ 50 events a round: market near the shop, stock before the order, company stock
  ├─ shop_product_daily of that shop, counted again from the records
  ├─ every 10 minutes: orders without a snapshot, changed names, areas and prices (master_history)
  └─ weather when it is due
```
- The snapshot is written in a savepoint of the order's transaction. A fault there is logged and the order is still saved; the 10-minute round makes the missing copy and marks it `late`.
- A failed event waits 1, 2, 4 … minutes. After `data_event_tries` (8) it stays as **failed** with its error until a person presses "Try again". Nothing is deleted.
- `data_events.key` is unique. The same message sent twice adds one to `repeats` and counts nothing.
- Daily numbers are counted from the records each time, not added up. Working off an event twice gives the same result.

## What each quantity means
| Word | Meaning |
|---|---|
| ordered | what the shop asked for first; a later change by the dealer does not alter it |
| accepted | what the dealer agreed to |
| delivered | what the shop took |
| refused | brought to the shop and not taken |
| cancelled | closed without delivery |
| still open | not decided yet |
| given back | returned after the delivery; accepted by the dealer |

ordered = delivered + refused + cancelled + still open. A test checks it. What the shop sold to its customers is not known and is not estimated.

## Tables (migration `0022`, only adds)
| Table | One row for |
|---|---|
| `order_snapshots` | an order: time, channel, visit, shop, place, dealer, salesman, route as they were |
| `order_line_snapshots` | a product of an order: first quantity, prices, product facts, campaign, stock before the order |
| `data_events` | an event to work off: status, tries, next try, error, repeats |
| `shop_product_daily` | a shop, product and day with any movement |
| `calendar_days` | a day: Bengali date, season, Ramadan, Eid, Durga Puja, public holidays, confirmed or not |
| `weather_daily` (more columns) | an upazila and day: the weather that was seen |
| `weather_forecasts` | an upazila, day and time of forecasting: what was expected then |
| `promotions` | a campaign the company wrote down; it changes no price |
| `master_history` | a former value of a shop, product, dealer or salesman |

New optional columns: `products.brand`, `subcategory`, `launched_on`, `created_at`; `shops.created_at`. Existing rows stay empty: the real day is not known.
Times are stored in UTC and shown in Bangladesh time. Days are Bangladesh days.

## Unknown stays empty
Missing values are never filled with a guess or zero. The page Quality counts them and leads to the order lines. Examples: a shop without a position, a dealer who keeps no stock in the app, a product without a launch date. The stock inside a shop is never known.

## Weather
- Source: Open-Meteo, CC BY 4.0, one point in the middle of each upazila with orders. Asked every 12 hours, and after 30 minutes when it failed.
- **The free address is for non-commercial use only.** For a commercial service buy a key and set `OPEN_METEO_KEY`; then the paid address is used.
- A day is final after 2 days. Forecasts are kept with the time they were made, so training can use what was known then.
- No order waits for the weather.

## Calendar
- Fixed holidays: `config/calendar_bd.yaml`. Moon dates: the table `calendar_events`, "expected" until the platform admin confirms the day under Admin, Data.
- Not included: smaller holidays that follow the moon (Shab-e-Barat, Ashura and others). The first day of Ramadan can be wrong by one day.

## For the later forecasting model
`GET /data/table/weekly` (shop, product, week) and `/data/table/area-weekly` (upazila, product, week), also as CSV or Excel.
- Finished weeks only, Monday to Sunday. Weeks without an order are there with zero.
- `stockout_days` marks weeks in which the dealer had none. Zero there is not zero demand. Empty means the stock is not known.
- Each number stands in the week it happened. Shop and product facts come from the time of the order, prices from the order line.
- **Against looking into the future:** for a forecast made on day D use rows with `week_start + 7 <= D`, weather from `weather_forecasts` with `issued_at <= D`, and only confirmed or fixed calendar days. Rows marked `late` carry the shop and product facts of the day they were copied, not of the order day.
- Keep `source_tag`: simulated orders must not train a model for real shops.

## Limits
- A file holds at most 20,000 rows; more is refused with a message, never cut.
- Orders from before the collection are copied 500 at a time. Their stock is worked out from the stock moves where they exist.
- All companies share one worker. 500 events took about 3 seconds on a laptop.
