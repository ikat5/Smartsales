# Decisions and questions

## Questions for the owner
All five were answered on 2026-12-28; see "Areas, payments, holidays, emergencies, claims" at the end.
1. **Deployment.** The new screens need migrations 0016, 0017 and 0018 on the live database (they only add), then a push. Recommendation: do it on a quiet evening, migrations first.
2. **Where does a dealer's route start?** Dealers have no saved place. Now the route starts at the start point of the market. Options: add a place to each dealer (recommended), or keep it.
3. **Weekly holiday.** Default is Friday, a setting of each dealer. Is that right for all?
4. **Credit limit of a dealer with the company (D1).** The system keeps no payments from dealers to the company, so a limit would be a guess. Options: record those payments first (recommended), or leave it out. It is not on any screen now.
5. **Claim of a shop by SMS (C3).** Needs an SMS provider, a key and money per message. Until then the dealer approves the owner's sign-up.

## Decisions about how it works
- One Android app stays one app for the three roles, showing the website's pages. Rebuilding it as three native apps would replace working functions.
- No Android emulator: the owner's laptop has 8 GB. `scripts/screens.sh` takes pictures in Chromium at 360×800, and the owner tests the APK.
- The day is closed when somebody opens a page after 22:00, not by a timed job, because the free server has none. The result is the same however often it runs.
- Extra road distance of a moved shop is the straight distance times a detour factor. The exact road is only used for the final route.
- A map never shows a straight line between shops: the real road, or no line. The dealer's plan therefore shows numbered stops only.
- A visit to a shop without a pin, or without an accuracy, "needs a check".
- A route holds at most 25 shops (it was 40).
- Two company orders sent to one dealer on one day are counted together when they arrive.
- **Morning goods** move to the salesman when the dealer gives them. If the salesman counts another number, stock changes only when the dealer accepts it.
- **Above the credit limit** the server refuses with a clear message, and the dealer may accept with a second, named button. The amount above the limit is kept in the history of the order.
- **Books** are worked out from deliveries, payments, returns and discounts; there is no second table that could differ from them.
- **Late payers** need a sign: a missed promised day, or a bill older than `late_pay_days` (30, our assumption). **Run out** uses the usual gap between deliveries and leaves out what is already ordered.
- Voice input is left to the phone's keyboard.
- Smallest text is 13; the note in the design kit about 12 was not followed, because section 3 says 13.
- The website's tap colours: a button in the app colour, but text in the app colour is lighter in the dark look, so that it can be read.

## Where each function went
**Salesman.** The phone header is gone; news, language, look, sign-out, month, new shops, problem report, sync and check-in are on Me. The bottom menu is hidden during a task. Map options, shop list and legend are behind "more" on Today. Refusing one line and cancelling all are in the review step of an order. Reasons for no order have their own screen. Payment day, note and other methods are under Details on Collect. Counting morning goods is on top of the hand-over page. In the Android app, "Start work" and "Stop work" are one slim row instead of a large button.

**Dealer.** The plan opens from "Routes" on the home page; the other pages from "Other pages". Language, look and sign-out are in Settings. The order board, totals, filters and printing are behind "All orders and printing" on phones. The day of the plan is picked in the title bar. A shop without a salesman goes to the salesman on screen; others from the stop's sheet. Details of a salesman are under Details. Balanced books are under the report.

**Shop owner.** Status, corrections, photos, history and settings are on Me. Products are the home page, with the search. The cart stays on the phone and has its own page. Cancel, order again, history and invoices are on the tracking page. The details of an account line, and "this is wrong", open on a tap. "I paid" opens as a sheet. The limit warning is on the cart page. There is no discount line, because the system has no such function.

## Areas, payments, holidays, emergencies, claims (2026-12-28)
The owner answered the open questions: payments of dealers are recorded, there is no SMS provider, the company registers where a dealer is, and the company sets the holidays.

- **An invoice** is what a dealer was sent on one day (the liftings). Payments live in the cash book that was there already (`dealer_cash`), with new columns; there is no second payment table. A payment pays the invoice it names, then the oldest one.
- **Taking back** writes an opposite entry. Money a salesman hands to the dealer in the evening is marked and is not a payment to the company.
- **Credit limit:** the company chooses if open and approved orders count, and if the limit can be passed with a second yes.
- **Claims:** the number on file is shown as a hint only. Until the dealer says how it was checked, the account sees nothing of the shop. Only the company moves a shop that has an account.
- **Areas:** what counts for the rest of the system stays `markets.dealer_id`; `dealer_territories` keeps who had what, since when and why. A change for a later day is applied when somebody opens a page on or after that day, because the free server has no timed jobs. Distances in a suggestion are straight distance times the detour factor.
- **Holidays:** no weekday is a holiday by itself. The migration keeps the weekly days that dealers had saved, as company holidays for those dealers. A dealer who never saved that setting had Friday by default; that default is gone.
- **Emergencies:** the old "report a problem" goes through the same code. A report never touches the attendance; missed shops of that day get the reason "emergency". Goods and cash stay with the salesman in the books until the other one has counted them. Evidence is supporting information, not proof.
- A dealer can still enter leave for a salesman. That is not a holiday.
- **Where reporting is on the salesman's first page:** a round button at the top. A line above the next shop pushed the main button under the menu; the line now shows only when a report is open or goods wait to be counted.
- **Video evidence** is at most 8 MB. App 1.5 offers the camera for a short video of low quality; app 1.4 offers photos only.

## Dashboards (2026-12-28)
- **First page of each app** is a grid of boxes, eight at first and the rest behind "See more". The dealer's list "Other pages" and its four quick buttons became these boxes. The shop owner's goods moved to their own page and menu entry.
- **Salesman:** the map, the next step and the list of shops are one page, "Daily work". The map alone is no page any more.
- **Start and End work** are buttons of the page. The Android app does the work behind them and still asks before it stops. Its own bar comes back when the page does not open, or when the page does not know these buttons, so work can always be stopped. The new app therefore also works with the old website.
- **End work and Finish day** stay two things: the first stops the location, the second gives the reasons for missed shops.
- **An order for a shop without a visit** has the salesman's name on it, needs a "yes" of the shop in person or by phone, and waits for the dealer's answer. It counts in the salesman's sales of that day, not as a visit.
- **Sales of a past day** are the value of the orders the salesman took that day, without cancelled ones: the same rule as on the day-end page.

## Office, assigning, hours (2026-12-28)
- **Where work starts:** the dealer's office (`dealers.point`) or the start point of the market, whichever is nearer. Before, only the market counted, so a start at the office was refused and the dealer's map stayed empty.
- **Positions** count from Start work. Before, everything ahead of the office hours was dropped. After the office hours nothing is stored, as before.
- **Left the market:** when work started outside the market, the way there does not count. A later exit does.
- **No route by itself:** the rule that turned the suggestion into the plan at 21:00 is off (`plan_by_itself` in `config/erp.yaml`). Its code and tests stay. This is the owner's decision; a dealer who forgets to assign has salesmen without shops.
- **Attendance** is the dealer's work now. The company's menu, first page, live map and alert list no longer show it for salesmen who have a dealer. The records and the report endpoints stay. Old addresses lead to Salesmen.
- **Offline:** app 1.7 records no position without internet, so the walked line has a gap there. Visits, orders and money are still kept on the phone and sent later.
- **Company maps** use one colour for dealers and the name on each area, because many dealers cannot have colours that everybody can tell apart. A dealer without a registered place is a hollow circle in the middle of its markets; that place is never used for anything else.

## Start work, orders in sync, removing people (2026-12-28)
- **Start work first:** with internet the server refuses a visit, a delivery, money and returns before Start work. After End work a new visit needs a new start; money and goods can still be written, because the day's end needs them.
- **Without internet** the start may have been impossible, so a visit kept on the phone is taken. It is not counted as checked: the dealer sees "Visited before Start work, without internet" and decides. The time it happened is the phone's own statement, as for all offline work.
- **Not behind Start work:** an order by phone for a shop, and signing up a new shop. Neither says that the salesman was at a shop on the list.
- **Orders appear by themselves** because the open page asks again every 10 seconds and when the person comes back to it. The salesman sees all open orders of the dealer's shops; those not on today's list are shown apart and cannot be delivered from there.
- **Removing** a dealer, a salesman or a shop deletes the login and hides the person (`removed_at`). Orders, money, stock and visits stay, so old reports do not change. Open orders of a removed dealer or shop are cancelled with a reason; the orders a removed salesman wrote go on. The code and mobile number are free for a new person.
- A removed dealer with an open balance stays in the list of what dealers owe.
- There is no button to bring a removed person back.

## The full distribution workflow (2026-12-30)
Where the new specification and the working system disagreed, the smallest change that keeps old records right was taken.

**Goods and orders**
- **Handed over** is shown only after the salesman has counted. The books move the goods when the dealer gives them (state "waits"), as before, so nobody can promise the same pieces twice.
- **A part delivery** leaves the rest pending. Closing the rest is a separate act (`close_rest`). A trip with nothing delivered is a failed delivery, not a part delivery.
- **Collected returns** lie in their own stock place (`sr_ret`) and cannot be sold. Only the dealer's check moves them to the store or to damaged goods. A rejected return goes back to the shop in the books.
- **Parts of a company delivery** are kept in `receipt_parts`; `lifting_receipts` stays the final record of the day. Pieces of a day fill the oldest purchase order first. The company sends the approved quantity whole.
- **Suggestion to buy** = pace x (days to cover + safety days) - free stock - goods on the way, rounded up to cartons. The safety days are `buy_safety_days` in `config/erp.yaml`.
- **The dealer's delivery and return by hand** left the order page only. Their endpoints and the returns page stay.

**Money**
- **One rounding rule:** `app/trade/amounts.py`, decimal, half up, two places. The server sends every amount; the screens do not calculate the amounts of a record.
- **Stock and morning goods** are valued at today's trade price and say so. Orders, deliveries, invoices and dues keep the price of their own order line for ever.
- **A purchase of a dealer** is valued at the trade price of a carton, because the system has no separate company price.
- **A payment that a salesman hands in** changes who holds the cash. It is shown in the cash book, but it is not income a second time.
- **Transaction numbers** are shown exactly as they were typed, also in Bangla.

**The day**
- **The dealer's yes to the hand-in ends the salesman's day** and the tracking. This replaces "End work and Finish day stay two things" of 2026-12-28. The reasons for missed shops are sent with the hand-in.
- **Without a hand-in** the dealer can end a day only with a reason; it is kept in the change log.
- **The next day's route** opens at 22:00 (`next_route_from`). Saving earlier needs a reason, which is kept. A salesman on leave gets no suggestion and cannot be assigned.
- **The coverage check** warns and asks for a second yes; it does not forbid, because a dealer may have a reason to leave a shop out.
- **Attendance:** absent means that there was a route and no start. No internet alone never makes somebody absent.
- **The salesman of a shop** is the one who had it on a list last.

**Pages**
- `/dealer/emergencies` leads to the live route, where the emergency is part of the salesman's details. `/sr/day-end` leads to the hand-in page. `/dealer/visits` stays, reachable from the live route.
- **The bottom menu of the dealer** has six entries: Settings came in and Stock stayed.
- **A new shop far from every market** reached no dealer before, so nobody saw it. It now goes to the nearest dealer office in reach, or to the only dealer. Requests that were stuck appear by themselves.
- **Updates** come from asking again every 10 seconds, as before. The free server does not keep connections open reliably.

## 2026-12-31, data collection
- **The outbox is a table** (`data_events`), worked off by the existing job loop. No queue service was added: the free host has none, and one table keeps the order and its event in one transaction.
- **The copy is made inside the order's transaction**, in a savepoint. Only facts that need more work (market near the shop, stock, weather) wait for the worker.
- **`shop_product_daily` is counted again from the records**, never added up. A repeat or a late event cannot make it wrong. A daily table per dealer was left out, because `stock_moves` already gives it.
- **The first ordered quantity** is kept apart from what the dealer accepted. The model needs what the shop wanted.
- **The dealer's stock** is empty, not zero, when the dealer never kept stock in the app. The stock inside a shop is unknown and nobody is asked for it.
- **A campaign is a record only.** Prices still come from the price list.
- **Weather** comes from Open-Meteo, one point per upazila. NASA POWER rows that are already there stay.
- **Company portal in English**, as before; the section also shows its Bangla name.
