# Decisions and questions

## Questions for the owner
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
