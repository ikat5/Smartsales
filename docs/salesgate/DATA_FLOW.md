# How goods and money move

One record per fact. Every screen of the company, dealer, salesman and shop reads the same rows, so they cannot disagree.

## Goods
Stock is never stored: it is the sum of `stock_moves` (source, destination, product, pieces).

```text
company --receive--> dealer --issue--> salesman --deliver--> shop
                       ^                  |  ^                 |
                       |                  |  +----collect------+   (return, not in the dealer's stock)
                       +----take_back-----+
                       |
                       +--damage / lost (never free for sale)
```

| Step | Record | Stock changes |
|---|---|---|
| Dealer asks the company for goods | `company_orders` | nothing |
| Company approves, sends | `company_orders`, `dealer_liftings` | nothing |
| Dealer counts what came, in one or more parts | `receipt_parts`, then `lifting_receipts` when the day is complete | company to dealer |
| Dealer gives goods in the morning | `handovers` (state "waits") | dealer to salesman, so the store cannot promise them twice |
| Salesman counts and confirms | `handovers.confirmed_at` | nothing; only now the screens say "handed over" |
| Dealer accepts a different count | `handovers.settled_at` | the difference goes back or follows |
| Salesman delivers | `delivery_trips`, `order_lines.delivered_qty` | salesman to shop |
| Salesman collects a return | `returns.collected_at` | shop to "return with the salesman" (`sr_ret`), which nobody can sell |
| Dealer verifies the return | `returns.status` | `sr_ret` (or shop) to dealer, or to damaged; rejected: back to the shop |
| Salesman hands in the evening | `sr_closings` | nothing |
| Dealer accepts | `sr_closings.accepted_at` | salesman to dealer, missing pieces to lost |

## Money
What a shop owes = deliveries at the price on the order line + older dues − payments − credits (`dues.py`). It is worked
out from the entries each time and never stored.

```text
shop --payment--> salesman --hand-over accepted--> dealer --payment--> company
```

A payment is counted once, when the shop pays. The hand-over moves the same money to another hand; it is not income.

## Prices
| Event | Price |
|---|---|
| Order, delivery, return, shop's due | `order_lines.unit_price`, copied when the order is written |
| Goods with a salesman or in the dealer's store | today's trade price; the screens say "at trade price" |
| Order to the company, receipt, dealer's due | the dealer price copied on the company order's line |

Amounts are `Decimal`, rounded to two places half up (`trade/amounts.py`). An order without a price for a product cannot be
written; a product without a price shows no amount instead of zero.

## Repeats and loss of internet
Each write from a phone has a `client_key`; the same key again returns the first result. The phone's time and the server's
time are both kept.

## Copies for later analysis
Each order and each later event also leaves a row in `data_events`. The worker fills the copies from it. They are read-only
and change no stock, price or due: `DATA_COLLECTION.md`.
