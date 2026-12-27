# 0005: The salesman works without internet

Date: 2026-12-27. Status: proposed (built, waits for the project owner's review).

## Decision

- A service worker (`frontend/public/sw.js`, only for `/sr`) keeps the salesman's pages. The last answers of the day are kept per user in the phone's browser storage and deleted at sign-out. A copy of an earlier day is not shown.
- A visit with its order, a delivery, a failed try, a payment, a return and a problem report wait on the phone (`frontend/src/lib/outbox.ts`) and are sent in order. Each piece of trade work has its own key, so it is booked once.
- **The phone's clock is not trusted.** The phone sends how many seconds the work waited, and the server subtracts them from its own time. This decides which day's list of shops counts and the times of a visit. Money and goods are booked when they arrive at the server, so they fall into the next closing. The limit is 48 hours (`offline_max_h` in `config/erp.yaml`, our assumption).
- The server checks late work like any other. What it refuses stays on the phone with the reason until the salesman tries again or removes it.
- The page says "saved on this phone, not sent yet" and never calls that work saved by the server.

## Consequences

- Work is sent only while the app is open. If the app's data is deleted before that, the unsent work is lost.
- A salesman could claim that work is up to 48 hours older than it is. The visit still needs a shop of that day's list and a position.
- Signing in, the check-in, signing up a new shop and the hand-over need internet.
- No other role works without internet.
