# 0003: The dealer plans the salesman's day, shop by shop

Date: 2026-12-27. Status: accepted (request of the project owner).

## Context

The company gave each salesman one market a day, and the salesman saw every shop of it. One company cannot do this daily for many dealers. The dealer knows which shop owes money, when it promised to pay, and when its goods arrive.

## Decision

- A salesman can belong to a dealer (`salesmen.dealer_id`). The company sets this link once. From then on only that dealer plans the salesman's days; the company's form and upload refuse such a salesman.
- A plan is a list of shops per salesman and day (`sr_day_shops`). The market of the day stays in `sr_assignments`, so check-in, tracking and reports work as before. A salesman without a dealer still works the whole market.
- The server suggests the lists. Points per reason are in `config/erp.yaml` (`plan_points`): a payment promised for the day, a late promise, goods that arrive, a shop never visited, unpaid money without a day, a shop missed last time, the time since the last visit, the usual order rhythm, and a haat the next day.
- Nobody asks for money before the promised day.
- Without a saved plan, the suggestion becomes the plan at `plan_auto_time` (21:00) of the evening before. The first person who opens that day after this time stores it. The host sleeps when nobody uses it, so a timed job would not run.
- What a shop owes is computed: delivered goods minus money collected, plus older dues, minus later payments (`shop_ledger`). A delivery without a collected amount is unknown. It is counted apart and never taken as unpaid.

## Consequences

- The points, the 40 shops a day and the visit gaps are our assumptions. A web search found no published numbers for Bangladesh. Dealers should correct them after some weeks of use.
- Closed days and haat days differ per market and no public list was found, so the dealer enters them.
- When a list holds a shop of another market, that salesman gets no "left the market" alert that day.
- Until someone opens the app after 21:00, the company's live map shows no market for the next day.
