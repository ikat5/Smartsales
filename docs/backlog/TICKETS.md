# Tickets

Started on 2026-12-27. The list before it, with the 48 tickets that were never started, is in `archive/TICKETS-2026-12.md`.
Status: `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `IN_REVIEW` (built and tested, not yet accepted by the owner), `DONE`. Plan: `docs/plan/FIELD_OFFLINE_MAP_PLAN.md`.

| Ticket | Issue | What | Status |
|---|---|---|---|
| FIX-010 | #226 | Wait for the sleeping server and show what is left to deliver | `DONE` |
| OFF-010 | #227 | Work without internet survives a killed app | `IN_REVIEW` |
| OFF-011 | #228 | Clear sync status, waiting longer after each failure | `IN_REVIEW` |
| SES-010 | #229 | Go on after an interrupted work session | `IN_REVIEW` |
| LOC-010 | #230 | A tap on the map fills the place fields | `IN_REVIEW` |
| GPS-010 | #231 | The salesman's marker moves like in a navigation app | `IN_REVIEW` |
| RTE-010 | #232 | Route progress and the way to the next shop | `IN_REVIEW` |
| DLR-010 | #233 | The dealer sees own salesmen live | `IN_REVIEW` |
| PRV-010 | #234 | Positions are kept for a limited time and looking is logged | `IN_REVIEW` |
| REL-010 | #235 | Android app 1.3, checks and handover | `IN_PROGRESS` |

### FIX-010: Wait for the sleeping server and show what is left to deliver

Three faults found on a real phone on 2026-12-27.

- A page that opens while the server wakes up waits and tries again by itself; it says so, and shows no `Request failed (500)`
- The phone's push address is sent again until the server has it
- A part-delivered order shows the amount still to deliver, not the full order

### OFF-010: Work without internet survives a killed app

The outbox lives in localStorage, which the browser writes to disk a few seconds late.

- Every item is on disk (IndexedDB, strict) before the page says that it is saved
- Items are back after the app was killed right after saving, also when localStorage lost them
- A failed write shows an error, never "saved"

### OFF-011: Clear sync status, waiting longer after each failure

- The salesman sees: online, offline, sending, saved on this phone, refused, and the time of the last exchange
- Sends when the app opens, comes to the front, or the internet returns
- After a failure it waits longer each time, up to 5 minutes
- The server knows how much waits on the phone, for the dealer's map

### SES-010: Go on after an interrupted work session

- After a crash or a restart the salesman sees: work was interrupted, shops done and left, items not sent, last exchange, last position
- No second work session is made
- After a phone restart a notification asks the salesman to open the app; Android does not allow tracking to start by itself

### LOC-010: A tap on the map fills the place fields

- Tap, drag the pin, search, or use the phone's position; confirm or cancel
- Division, district, upazila, union or ward and the nearest known place come from our own boundary data
- The address is suggested and stays editable; text the user typed is never overwritten
- A place outside the area, or without names, says so and can be written by hand
- Works on shop sign-up, shop correction, sign-up by a salesman, and markets

### GPS-010: The salesman's marker moves like in a navigation app

- The marker glides between good positions and turns with the real direction of travel; it does not turn while standing
- Follow me, north up or direction up, whole route; a hand on the map pauses following and shows "Resume"
- Weak GPS and the age of the last position are shown
- Speed and direction are stored with each position, also offline

### RTE-010: Route progress and the way to the next shop

- Shops done, left, percent and next shop, counted from visits, never from GPS
- Distance and time shrink while moving; the road is asked again only after leaving it
- Marker colours: done, next, left, no order
- No turn-by-turn text is invented; real roads only

### DLR-010: The dealer sees own salesmen live

- List and map: last position with its time, last contact, shops done and left, next shop, items waiting on the phone
- States: online, no contact for some time, not started, finished. Never "phone off"
- An old position is marked as old and does not move
- A dealer never sees another dealer's salesman
- The dealer can call, write down a phone or network problem, and give the remaining shops to another salesman

### PRV-010: Positions are kept for a limited time and looking is logged

- Positions older than the time in `config/erp.yaml` are removed
- Opening a salesman's day is logged: who, whom, when
- Positions are taken only between start and end of work

### REL-010: Android app 1.3, checks and handover

- Tests, build and migration checks pass
- App 1.3 on expo.dev
- Real phone checked: offline work, restart, moving marker
