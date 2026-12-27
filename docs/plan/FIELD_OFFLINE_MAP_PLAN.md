# Plan: field work without internet, places from the map, live position

Request of 2026-12-27. The request assumed an Expo app with SQLite; this is what the project really has, and what is added.

## What exists and stays

| Part | Today |
|---|---|
| Backend | FastAPI, Postgres with PostGIS, Alembic. Every field action has its own key (`client_key`), so sending twice books once |
| Phone app | Native Kotlin (`mobile/android`), one app for salesman, dealer and shop. Start and stop of work, the position service and its file of unsent positions are native and survive a restart. The pages are the website |
| Pages without internet | `frontend/public/sw.js` keeps the salesman's pages, `src/lib/outbox.ts` keeps the work and sends it in order |
| Work session | One row per salesman and day in `attendance`; a second start returns the first one |
| Roads | OSRM through `app/road_lines.py` and `app/field/directions.py`; without a road no line is drawn |
| Geography | `admin_units` (boundaries), `localities` and `pois` (names) in our own database |
| Live map | Company only (`/company/field/live`); the dealer has a list without a map |

No second app, no Expo libraries, no SQLite copy of the outbox: the browser's IndexedDB with strict writes gives the same safety
inside the existing app. No new dependency.

## Changes

- **Database (0015, additive):** `location_pings.speed_mps`, `location_pings.heading_deg`; `sr_phones` (last contact, items waiting); `location_views` (who looked at whose day).
- **API:** `GET /geo/place`; `POST /field/sr/phone`; `GET /trade/dealer/live`, `GET /trade/dealer/live/{salesman}`, `POST /trade/dealer/live/{salesman}/incident`; pings accept speed and heading.
- **Android 1.3:** speed and heading in the position file (old lines stay readable), a sign to the page after an interruption, a notification after a phone restart.
- **Pages:** place picker with confirmation, moving marker, progress, sync status, interrupted work, dealer's live map.

## Order and checks

FIX-010, OFF-010, OFF-011, SES-010, LOC-010, GPS-010, RTE-010, DLR-010, PRV-010, REL-010. Each with unit tests, API tests for 401, 403,
422 and other companies, and a browser test. The migration runs up, down and up on a throwaway database first.

## Limits that stay

- Android does not let an app start position tracking by itself after a phone restart; the salesman opens the app.
- A phone that is off or without internet cannot say so. The dealer sees "no contact since", never "phone off".
- Map tiles need internet. Without it the marker, shops and the last road line stay, on an empty background.
- Sign-up of a new shop with photos needs internet.
- The road service gives a line, distance and time, no spoken directions; none are invented.
- Positions older than `ping_keep_days` (90) go when the salesman checks in the next time, because the free server has no timed jobs. Someone who never checks in again keeps their old positions until they are removed by hand.
- The address search in the shop form asks Photon (OpenStreetMap), as the market form already did. Taps and the phone's position are looked up in our own database only.
