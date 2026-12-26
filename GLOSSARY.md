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
