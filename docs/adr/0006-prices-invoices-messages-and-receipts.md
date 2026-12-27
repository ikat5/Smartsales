# 0006: Prices with a start day, invoices, messages about money, goods received

Date: 2026-12-27. Status: proposed (built, waits for the project owner's review).

## Decision

- **A price starts on a day** (`product_prices`). An order takes the price of its day and keeps it. The website host has no timed jobs, so a planned price is copied to the product by the first write after its day; every reader already uses the dated price. A product with orders is taken off sale, not deleted.
- **An invoice is not stored.** It is computed from one delivery (`delivery_trips`): what was delivered, at the price of the order. Its number is the order number plus the number of the delivery, for example `261220-9/2`. Returns and credits are later entries of the shop's account and do not change an invoice.
- **A shop's message never changes the account** (`shop_messages`). A reported payment is booked when the dealer says that the money was found. A disputed ledger entry is taken back with a second entry; a disputed delivery gets a credit (`adjust`). A refusal needs a reason.
- **Money pays the oldest due first.** The open part of each entry is computed, not stored.
- **The credit limit only warns.** The dealer decides about each order.
- **The dealer counts what the company sent** (`lifting_receipts`). A difference needs a note. After the count, that lifting can no longer be changed.
- **News is read from the records** (`backend/app/news.py`), so nothing is written twice. Only the time up to which a user has read is stored.
- **Refill suggestions** come from delivered goods only: the usual gap between deliveries and the pace before the last one. They are shown as suggestions, with the numbers behind them. The limits are in `config/erp.yaml` and are our assumptions.
- **Delivered goods feed the forecast** as weekly sales, only full weeks directly after the last uploaded week. If a week is missing between them, delivered goods are not used, because the hole would look like a week without demand.

## Consequences

- An invoice has no tax lines. Whether it is enough for VAT was not checked.
- Payments by bKash, Nagad or Rocket are compared by a person, not by the wallet.
- News reaches a closed phone through Firebase (`backend/app/push.py`), only in the Android app from version 1.2. After every saved change the server sends what is newer than the last message of each phone. A failed message is not sent again; the bell still shows it. The order number, the shop's name and the note pass through Google.
- Photos of deliveries and returns need internet. The delivery itself is saved without it.
