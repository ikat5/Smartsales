NEXT: the owner decides about releasing K1 to K6 (migration 0022 first), and tries J1 to J18 on a phone. J1 to J18 are live since 2026-12-30.

## 2026-12-31, automatic data collection
- **Built:** K1 to K6 in `features.json`; how it works: `DATA_COLLECTION.md`. New section "Data Management" for the company. No new app version.
- **Waits for the owner's yes:** migration `0022` on the live database, then the push.
- **Found and fixed by the checks:** searches in the order history without the company were slow with 30,000 orders; the heading was squeezed beside its button on a phone; amounts of accepted and sent goods were missing.

## 2026-12-30, the full distribution workflow
- **Built:** J1 to J18 in `features.json` (GitHub issues #236 to #253). No new app version: the pages come from the website.
- **Pictures:** `screens/shots/w-*.png` (phone in Bangla, desktop in English); made by `scripts/screens/wf.mjs`.
- **Found and fixed by the checks:** a moved delivery day would have reached the shop's phone as an empty message; the numbers of a shop broke into narrow columns; the row of tabs touched what follows; the zoom buttons of a map were white in the dark look; a cancelled tab was too narrow for a thumb; a transaction number was turned into Bangla digits.

## 2026-12-28, orders in sync, Start work first, removing people
- **Built:** I1 to I3 in `features.json`. No new app version: the pages come from the website.
- **Pictures:** `scripts/screens/people.mjs`.
- **Found and fixed by the checks:** the Remove button made the dealers page scroll sideways on a phone; a removed shop could still be put on a route.

## 2026-12-28, office and assigning
- **Built:** H1 to H7 in `features.json`. App 1.7.
- **Pictures:** `screens/shots/h-*.png`; made by `scripts/screens/office.mjs`.
- **Found and fixed by the checks:** the notice "not sent yet" was below the list; the dealer's page Map had no salesmen; the salesman's bottom menu still said "Orders" for deliveries.

## 2026-12-28, dashboards
- **Built:** G1 dashboard of the salesman with the graph of past days, G2 daily work on one page, G3 order for a shop without a visit, G4 dashboards of the dealer and the shop owner. App 1.6: Start and End work are buttons of the page.
- **Pictures:** `screens/shots/home-*.png`, `daily*.png`, `order-*.png`, `history.png`; made by `scripts/screens/home.mjs`.
- **Found and fixed by the checks:** the last button of a page with a map, and the last rows of the first page, the shop's account and the dealer's live page, lay under the bottom menu.

## 2026-12-28, additional phase
- **Built:** F1 payments of dealers, F2 claims without SMS, F3 dealer areas, F4 holidays, F5 emergencies. This also closes C3 and D1.
- **Pictures:** `screens/shots/n-*.png`; made by `scripts/screens/net.mjs`.

## 2026-12-28
- **Built:** the look of the three apps (A1 to A5), routes, visits and missed shops (B1 to B7), company orders with challan and damaged goods (C6), morning goods (C7), following a delivery (C8), a recorded yes above a shop's credit limit (D1), balanced books (D2), four suggestions (E1 to E4). C1, C2, C4, C5 and D3 to D5 worked before; their tests pass.
- **Blocked by a question:** claim of a shop by SMS (C3), credit limit of a dealer with the company (D1).
- **Checks:**
  - Server: 1299 tests pass. 31 fail in the same way on the commit before this work, because the local test database lacks the reference data (places, weather, shops from maps) and the demo company.
  - Website: 642 unit tests, types, lint and build pass. Browser tests with a faked server: all pass, 15 are skipped by their own rules. `live.spec.ts` and `live-erp.spec.ts` were not run, because they need a login and the live database. With 4 workers on the 8 GB laptop two map tests ran out of time; at the project's own setting they pass.
  - Android: compiles, 5 unit tests pass, lint has no errors.
- **App 1.4** (version code 5) is built on expo.dev: https://expo.dev/accounts/ikat5/projects/salesgate-salesman/builds/1917d475-a90a-492c-a662-81bbd3e73562
- **Pictures:** `screens/shots/` (Bangla, light), `before/` (nine pages of the old design). Other variants: `scripts/screens.sh`.
- **Found and fixed by the checks:** text in the app colour was too dark in the dark look; the switch was 32 px high; "Give goods" stayed busy when the list did not change; Bangla dates had English months; the title of the plan was cut off; one offline test raced with the app's own page change.
