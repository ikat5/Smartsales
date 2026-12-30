# Glossary

Use these words, with these meanings, in code, pages, tickets and commits. Source: `docs/srs/SRS.md` section 1.4; the
last column says where the term lives in the system. Add a term in the PR that introduces it.

| Term | Meaning | In the system |
| --- | --- | --- |
| **FMCG** | Fast-moving consumer goods, such as detergent, soap and pomade. | |
| **ERP** | One system that runs production, stock, sales and staff together. | |
| **SKU** | One sellable product variant. | `products.sku` |
| **MRP** | Maximum retail price. May stand in for the real price in the demo. | `products.mrp` |
| **SR** | Sales representative (salesman) who visits shops and takes orders. | `salesmen`, role `sr` |
| **Dealer** | Buys from the company and delivers to shops in its area. "Distributor" is the same role; write dealer. | `dealers`, role `dealer` |
| **Order inbox** | The shop orders a dealer delivers on a day (tomorrow by default), through the dealer's markets, grouped by market and route and printed one order per page. | `GET /trade/inbox`, `orders.delivery_day` |
| **Lifting** | The quantity a dealer buys from the company, in cartons. | `liftings` |
| **Primary sales** | Sales from the company to a dealer, counted from lifting. | Σ `liftings.amount` |
| **Cash book** | A dealer's money by day: cash in (payment received) and cash out (refund or credit), one row per entry with a note. The daily report adds total sales (lifting value) and total delivery (cartons lifted). | `dealer_cash`, `GET /trade/cash`, `/trade/reports/daily-trade` |
| **Secondary sales (IMS)** | In-market sales: from a dealer to shops, counted from delivered order lines. | Σ `order_lines.delivered_qty × unit_price` |
| **Market** | A trading area an SR works in, such as Colony Bazar. Called **area** when a report is grouped. | `markets` |
| **Route** | A road or beat inside a market with its ordered list of shops. Not the route planner's driving order. | `routes`, `route_shops` |
| **Starting point** | The place where an SR's work day in a market begins. | `markets.start_point` |
| **Finished work** | The SR tapped Stop work, or the market's office time ended. From then on no location is stored; starting again on the same day is allowed. | alert `work_ended`, `POST /field/sr/end-day` |
| **Geo-fence** | Boundary around a market. Leaving it in working hours raises an alert. | `markets.fence` |
| **Push** | An SR trying to sell a product to a shop. A **failed push** is an order line the shop refused, so it was cancelled. | `failed_pushes` |
| **Return (kick-back)** | Ordered goods the shopkeeper refused or gave back at delivery. | `returns` |
| **Wastage** | Raw material put into production minus finished goods produced, in kg, per day. | derived, never stored |
| **Hotspot** | An area where a product should sell well, estimated from public data. | `engines/hotspots.py` |
| **Likely range** | The span the real figure should fall in most of the time: from the low to the high estimate of a forecast. | forecast `p10` to `p90` |
| **Source badge** | The small label next to a number that says where it comes from (real, estimated, simulated and so on). Tap it for the source and the date. | `source_tag`, `TagBadge` |
| **Simulated** | Made by the demo simulator, not taken from a real company. Every simulated figure carries this label. | `source_tag` = `simulated` |
| **Region** | The district a shop lies in. Used when a report is grouped. | `admin_units`, level `district` |
| **Check-in** | An SR pressing "Check in" at the market's starting point. Inside the start radius it is `on_time` (up to `work_start`, Bangladesh time) or `late`; outside it is refused. One per SR per day, stamped with the server's clock. | `attendance` |
| **Ping** | The SR phone's location, sent every `ping_interval_s` while the SR page is open after check-in. Stored only from check-in, between the market's `work_start` and `work_end`; the time is the server's. | `location_pings` |
| **Route adherence** | How well an SR's visits follow the market's routes: planned shops visited and missed, whether they were visited in plan order, and visits to shops on no route of the market. | `app/field/tracking.py` |
| **Breach** | One stretch of an SR outside the market fence in working hours: from the first ping outside to the first ping back inside (or work end if never back). One `geofence_exit` alert per breach; it is open until its `detail.returned_at` is set. | `alerts` |
| **Supply chain line** | The way of the goods on the map: factory, the dealer of the market, the shop on that market's route. Only recorded links are drawn. | `app/trade/supply.py` |
| **Opportunity supply type** | How a new place could be supplied: a dealer nearby serves it (`dealer_nearby`), a dealer is near but most shops around have none (`dealer_insufficient`), only the factory or a planned warehouse is near (`direct_supply`), or nothing is near (`no_dealer`). Limits are in `config/erp.yaml`. | `supply.opportunity` |
| **Shop geofence** | A circle of `shop_radius_m` around a shop. A visit started inside is **verified**; one started outside failed the location check. A location point inside without a visit is only **entered**. | `app/field/day_route.py` |
| **Skipped / missed shop** | Skipped: not visited although a later shop of the plan was. Missed: not visited and the day is over. | `app/field/day_route.py` |
| **Shop request** | A shop owner's wish to join, with name, place and photos. It is not a shop in any report until it is approved. | `shop_applications` |
| **Verification visit** | A salesman's check of a shop request on the spot: position, checklist, photos, note. It cannot be changed afterwards. | `shop_verifications` |
| **Requested order** | An order a shop sent itself and the dealer has not answered. It is no sale and is not delivered; the dealer's yes makes it `placed`. | `orders.status` = `requested` |
| **Site company** | The one company this website serves, set by `SITE_COMPANY`. Shop sign-ups go to it. | `app/config.py` |
| **Day plan** | The dealer's lists for one day: which salesman visits which shops. *Suggested* until it is saved, *confirmed* when the dealer saved it, *auto* when the night rule did (off since 2026-12-28). The dealer's button is called "Assign route". | `app/trade/day_plan_store.py` |
| **Office** | The dealer's own place on the map (`dealers.point`), set by the dealer or the company. Salesmen may start their work there. | `app/trade/territory_api.py`, `app/field/attendance.py` |
| **Dues (baki)** | What a shop owes its dealer: delivered goods minus money collected, plus older dues, minus later payments. A delivery without a collected amount is unknown, not unpaid. | `app/trade/dues.py` |
| **Promised day** | The day a shop said it will pay. One is open per shop; a new one replaces it, and full payment closes it. | `shop_ledger.promised_day` |
| **Haat day** | The weekly bazar day of a market, entered by the dealer. | `markets.haat_days` |
| **Delivery try** | One attempt to bring an order, with what was delivered or why it failed. An order can have several. | `delivery_trips` |
| **Stock move** | Goods going from one place to another: company, dealer, salesman, shop, damaged, lost. A balance is the sum of its moves. | `stock_moves` |
| **Reserved** | Pieces of accepted orders that are not delivered yet. Free stock is what lies at the dealer minus this. | `app/trade/stock.py` |
| **Take back (reversal)** | A second ledger entry that cancels a wrong one. The first entry stays. | `shop_ledger.reverses_id` |
| **Hand over (day closing)** | A salesman gives the day's cash and leftover goods to the dealer, who accepts them. | `sr_closings` |
| **Waiting on the phone** | Work done without internet that the server has not received yet. | `frontend/src/lib/outbox.ts` |
| **Problem report** | A salesman's message about a broken vehicle, a closed road or an accident. | alert `problem_report` |
| **Invoice** | The bill of one delivery: delivered pieces at the price of the order. Numbered order number / number of the delivery. | `app/trade/invoices.py` |
| **Message of a shop** | "I paid" or "this entry is wrong". Only the dealer's answer changes the account. | `shop_messages` |
| **Credit (adjust)** | An amount the dealer takes off what a shop owes, for example after a complaint. | `shop_ledger.method` = `adjust` |
| **Credit limit** | How much a shop may owe, set by its dealer. An order above it needs a separate, recorded yes. | `shops.credit_limit` |
| **Goods received** | The dealer's count of a lifting, compared with what the company sent. | `lifting_receipts` |
| **Price day** | The first day of a new trade price. An order keeps the price of its own day. | `product_prices.from_day` |
| **Refill suggestion** | What a shop may need again, from the usual gap between its deliveries. Never an order. | `app/trade/refill.py` |
| **Last contact** | The last time a salesman's phone reached the server, by a position or by its report of waiting work. | `sr_phones.seen_at` |
| **No contact** | A salesman at work whose phone has not reached the server for `no_contact_min` minutes. It does not say why: the phone can be off or without internet. | `app/field/tracking.py`, `contact` |
| **Phone incident** | What the dealer heard about a phone without contact: phone, network or something else. | alert `phone_incident` |
| **Interrupted work** | A working day that was cut off by a dead phone or a killed app. The same day goes on; no second one starts. | `frontend/src/lib/workSession.ts` |
| **Place info** | The area of a point from our boundaries and the nearest known bazar or village within `place_near_m`. It suggests an address and never replaces typed text. | `app/geo_place.py` |
| **View of a position** | A record that a user opened a salesman's positions; at most one an hour for the same person and day. | `location_views` |
| **Missed shop** | A stop of the day's route without a visit when the day closed, or whose visit the dealer refused. It stays missed forever. | `app/trade/missed_store.py` |
| **Moved shop** | The new stop of a missed shop on a later route. It is counted apart from planned shops. | `missed_shops` |
| **Answer needed** | A missed shop that is too far or finds no room. The dealer decides; without an answer it goes to the next day of its market. | `app/trade/missed_store.py` |
| **Verdict** | What the server makes of a visit's proof: verified, needs a check, unverified, incomplete or suspicious. The dealer's decision is kept beside it. | `app/field/verdict.py` |
| **Company order** | Cartons a dealer asks from the company; approved all, in part or not. | `company_orders` |
| **Challan** | The numbered paper that goes with goods from the company to a dealer. | `company_orders.challan_no` |
| **Morning goods (hand-over)** | Goods a dealer gives a salesman for the day; the salesman counts them, and the dealer accepts a difference. | `handovers` |
| **Balanced books** | Every sale, payment, return and discount written on two sides, worked out from the records; equal to what shops owe. | `app/trade/books.py` |
| **Suggestion** | A tip from the dealer's own records with its reason. It changes nothing by itself. | `app/trade/tips.py` |
| **Invoice of a dealer** | The goods the company sent a dealer on one day, with what is still unpaid. | `app/trade/dealer_accounts.py` |
| **Receivables** | What all dealers owe the company, by age. | `GET /trade/receivables` |
| **Advance** | Money a dealer paid above what it owes; it pays the next invoice. | `app/trade/dealer_accounts.py`, `settle` |
| **Used credit (exposure)** | What a dealer owes plus the orders the company's rules count. Compared with the credit limit. | `app/trade/dealer_accounts.py`, `exposure` |
| **Dealer area (territory)** | The markets, or an upazila, district or drawn area, the company gives a dealer from a day on. Not the daily route of a salesman. | `dealer_territories` |
| **Holiday** | A day or weekday without routes, set by the company for all, some dealers or some areas. | `holidays` |
| **Claim of a shop** | An owner says a shop in the list is theirs. It gives nothing until the dealer has checked it. | `shop_applications.claim_shop_id` |
| **Emergency** | A salesman's report that the work is stopped or hard: breakdown, accident, blocked road and others. | `emergencies` |
| **Stock or cash transfer** | Goods or cash from one salesman to another in an emergency. It counts only after the other one confirms. | `emergency_transfers` |
| **Daily work** | The salesman's page of the day: date, map, next step, today's shops with their orders, Start and End work. | `frontend/src/app/sr/shops/page.tsx` |
| **Order for a shop** | An order a salesman writes for a shop of the dealer without a visit. The dealer answers it. | `app/field/history_api.py` |
| **Pending rest** | The pieces of an order that are not delivered and not cancelled. | `app/trade/amounts.py` |
| **Extra goods** | Goods the dealer gives a salesman above the need of the day's orders. | `app/trade/handover.py`, `extra` |
| **Collected return** | Goods a salesman took back from a shop. They cannot be sold until the dealer has checked them. | stock place `sr_ret` |
| **Part receipt** | One counted part of what the company sent for a day. | `receipt_parts` |
| **Hand-in** | The salesman gives the goods left, the cash and the returns to the dealer. The dealer's yes ends the day. | `app/trade/closing.py` |
| **Coverage check** | The warning before a route is published: shops with work that are on nobody's list. | `frontend/src/lib/dayPlan.ts`, `uncovered` |
| **Cash book of a dealer** | Every payment, hand-in, sale, credit and payment to the company in one list. | `app/trade/shop_accounts.py`, `cash_book` |
| **Order snapshot** | The copy of an order with the shop, place, prices and stock of the moment it was placed. It is never changed. | `order_snapshots`, `order_line_snapshots` |
| **Data event** | One step of work behind an order. Its key is unique, so a repeat counts once. | `data_events` |
| **Late copy** | A snapshot made after the order, from the records. Its shop and product facts are those of the copy day. | `order_snapshots.late` |
| **Refused goods** | Pieces brought to the shop and not taken. Not the same as goods given back later. | `app/collect/facts.py` |
| **Stockout day** | A day on which the dealer had no piece of a product. Zero orders on it do not mean zero demand. | `app/collect/facts.py`, `STOCK_DAYS` |
| **Moon date** | A festival day that the moon decides. Expected until the platform admin confirms it. | `app/collect/calendar.py` |
| **Campaign** | An offer the company writes down so that it is not taken for normal demand. It changes no price. | `promotions` |
