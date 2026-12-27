# 0004: One order path; stock and money are lists of entries

Date: 2026-12-27. Status: proposed (built, waits for the project owner's review).

## Context

Orders come from the shop's phone, from a salesman in the shop, and by phone to the dealer. Goods arrive in parts, come back, or get damaged. Shops pay a part, pay later, or pay in advance. A stored balance that somebody edits cannot explain itself.

## Decision

- **One path.** An order of a shop or a salesman is `requested` until the dealer accepts it. A salesman's order states how the shop agreed. An order the dealer writes itself is accepted at once.
- **An order, a delivery, a payment and a return are separate records.** Every try to deliver is a row in `delivery_trips`; `deliveries` holds their sum, so the reports work as before.
- **Dealer stock is a list of moves** (`stock_moves`) between the places company, dealer, salesman, shop, damaged and lost. A balance is the sum of its moves. An accepted order reserves goods. Goods cannot leave a place that does not have them. Damaged goods never go back to sellable stock.
- **Stock is checked only after the dealer's first entry.** A dealer who never counted can still sell.
- **What a shop owes is computed** from deliveries and `shop_ledger`. An entry is never changed or deleted; a mistake is taken back by a second entry with a reason.
- **The day closing** (`sr_closings`) compares the cash and goods a salesman hands over with the records since the last accepted closing. The dealer accepts it, with a reason if something differs.
- **A key from the phone** (`client_key`) makes a second sending of the same work harmless.

## Consequences

- The factory keeps its own stock record. Goods sent by the company are not compared with what the dealer receives.
- Wallet payments (bKash, Nagad, Rocket) are written down, not checked with the wallet.
- There is no numbered invoice yet (ticket ORD-007).
