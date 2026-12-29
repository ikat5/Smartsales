# Plan: the full distribution workflow (2026-12-30)

The owner's two requests: the master prompt (dealer, salesman, shop owner and company workflow) and the rule that every
product quantity also shows its amount in taka. The gaps are in `AUDIT.md`, the reasons in `DECISIONS.md`, the movement
of goods and money in `DATA_FLOW.md`. Each step is one ticket on GitHub and one entry in `features.json`.

| Phase | Steps |
|---|---|
| 1 Core records | J1 the rest of a part delivery stays pending · J2 returns go shop, salesman, dealer · J3 the dealer moves or cancels an order · J4 company orders arrive in parts · J5 amounts come from the server |
| 2 Dealer: order and buy | J6 the order page |
| 3 Dealer: the day | J7 morning goods by date · J8 handing in ends the day |
| 4 Dealer: routes | J9 today's route with emergencies · J10 the next day's route |
| 5 Salesman | J11 daily work, order lists, receipts · J12 my month |
| 6 Shops | J13 new shops, also without a phone · J14 shop owner |
| 7 Money and reports | J15 attendance and performance · J16 accounts and cash book · J17 reports by month |
| 8 Checks | J18 scenarios A to J and the twelve money tests |

Rules for every step: test first, server decides, only adding migrations, Bangla and English, 360 px, no new place for
stock or money. Nothing is pushed or deployed before the owner says so.
