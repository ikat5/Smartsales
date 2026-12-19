# SmartSales FMCG ERP — Software Requirements Specification

Dec 20, 2026 · @Azmine

## 1. Introduction

SmartSales must grow from a sales-planning tool into an FMCG ERP. It should cover the whole chain: raw materials, production, finished goods, dealers, SR orders at shops, delivery, returns and field-staff tracking, with analysis reports for management on top.

### 1.1 Purpose

This SRS records every requirement raised in the requirements meeting with the FMCG industry advisor (addressed as “Uncle”). It also shows which requirements the current SmartSales build already meets. The development team uses it to plan the build. The advisor and the supervising teacher (“Sir”) use it to confirm scope.

### 1.2 Scope

In scope:

- Production management: raw materials, production floor, manpower, finished goods, wastage.
- Company stock: opening, sold, closing, damaged and returned stock.
- Distribution network: dealers and distributors, lifting, daily cash and delivery records.
- Primary and secondary (IMS) sales.
- SR order taking by market, route and shop, then dealer delivery.
- Field-force control: attendance, GPS tracking, geo-fencing, start-point check-in, shop visit time.
- Failed-push and return tracking.
- Analysis and decision-support reports.
- The planning analyses that already exist: forecast, hotspots, logistics cost, targets, routes, shop stock.

### 1.3 Sources

- **Meeting transcript (Bangla, 21 min 46 s, recorded 19 Dec 2026).** References like **L21** in this document are line numbers in the transcript file. Three speakers took part: Speaker 1 is the advisor; Speakers 2 and 3 are the student developers (Speaker 3 ran the demo).
- **Repository:** [ikat5/Smartsales](https://github.com/ikat5/Smartsales) (main branch, read 20 Dec 2026).
- **Live app:** [smartsales-web.onrender.com](https://smartsales-web.onrender.com).

### 1.4 Definitions

| Term | Meaning in this document |
| --- | --- |
| FMCG | Fast-moving consumer goods, such as detergent, soap and pomade. |
| ERP | One system that runs production, stock, sales and staff together. |
| SKU | One sellable product variant. The client keeps a list of SKUs (L377). |
| MRP | Maximum retail price. The client allows MRP instead of the real price for the demo (L389). |
| SR | Sales representative who visits shops and takes orders. Also called the salesman. |
| Dealer / distributor | Buys from the company and delivers to shops in its area. The meeting uses both words for the same role (L43). |
| Lifting | The quantity a dealer buys from the company (L43). |
| Primary sales | Sales from the company to a dealer. This is lifting-based sales (L53). |
| Secondary sales / IMS | In-market sales: sales from a dealer to shops (L53). |
| Market | A trading area an SR works in, such as Colony Bazar (L265). |
| Route | A road or beat inside a market with its list of shops, such as Ulukhola Road (L69). |
| Starting point | The place where an SR’s work day in a market begins, such as Tibbeter Mor for Colony Bazar (L265). |
| Geo-fence | A boundary around an SR’s market or route. Leaving it during work hours raises an alert (L61, L243). |
| Push | An SR trying to sell a product to a shop. A failed push means the SR entered order lines but had to cancel them (L289). |
| Return (kick-back) | Ordered goods that the shopkeeper refused or returned at delivery (L303). |
| Wastage | Raw material put into production minus finished goods produced (L25). |
| Hotspot | An area where a product should sell well, estimated from public data (L87). |

## 2. Overall description

The advisor described one pipeline: material goes in, finished goods come out, dealers lift them, SRs take shop orders, dealers deliver, and the software analyses every step (L57). SmartSales today covers only the planning end of that pipeline.

*Diagram: Goods flow from raw material to shop; SR orders go back to the distributor (FMCG pipeline the advisor described · L17–L77)*

Every box feeds the analysis reports in Section 4. Of these, SmartSales today records only shops, weekly shop sales, shop stock and SR visits; it plans targets, routes, stock and delivery cost around them.

### 2.1 Current SmartSales build

SmartSales is a multi-company web app for cosmetics and personal-care companies in Sylhet Division. A company uploads CSV files and gets six analyses. The current software is for the company administration and the distributor; there is no separate SR app yet (L91).

| Area | What exists in the repo today |
| --- | --- |
| Data upload | CSV uploads for products, shops, weekly sales, shop stock, salesmen and visits, with a quality report before saving. |
| Demand forecast | 8-week forecast per product and area, with a likely range. |
| Hotspots | Where each product should sell best, from public data (population, census, weather, shops). |
| Distribution | Cheapest delivery option from factory to each area: courier (Pathao, RedX, Paperfly, Steadfast), linehaul trucks (Truck Lagbe and others), own transport, 3PL, own or rented warehouse. |
| Targets & salesmen | Monthly target per shop, the number of salesmen needed and balanced territories. |
| Weekly routes | Each salesman’s visit order for the week, at lowest travel cost, recomputed when the salesman changes. |
| Shop stock & range | Stock-out risk, overstock, holding cost and products to add or drop, per shop. |
| Accounts | A platform admin and company users. Each company’s rows are kept separate. |

### 2.2 User classes

| User | What they do in the system |
| --- | --- |
| Company management | Views dashboards and analysis reports and makes decisions (L295). |
| Analyst (“analyzer”) | Studies SR performance, visit time and order trends (L279). |
| Production staff | Enters raw material input, manpower and finished goods (L21, L25). |
| Dealer / distributor | Lifts goods, prints shop orders, delivers, records cash and returns (L43, L73, L307). |
| SR (salesman) | Checks in at the starting point, visits shops, takes orders, records failed pushes and returns (L69, L265, L289). Needs a mobile app. |
| Platform admin | The SmartSales team. Creates companies and users. |

### 2.3 Operating environment

- Web app for management, analysts and distributors (existing: Next.js front end, FastAPI back end, PostgreSQL with PostGIS).
- Mobile app for SRs with GPS, so tracking, geo-fencing and check-in can work (L211). This is new.
- An attendance device or method: fingerprint, iris or another method (L77). This is new and not yet decided.

### 2.4 Constraints

- The client company has no ERP or sales software today. It keeps its records in Excel (L345).
- The client does not have full shop data, including shop locations (L373).
- Employee location tracking raises privacy concerns (L81).
- One company’s data must never be visible to another company (L353).

### 2.5 Assumptions

- For the demo, the team may use MRP instead of the real price (L389).
- For the demo, the team may use imaginary production and delivery quantities, for example 100 cartons produced and 50 delivered (L409).

## 3. Functional requirements

The system shall meet the requirements below. They are grouped in pipeline order. Each one cites the transcript line where it was raised. Section 7 shows which ones the current build already meets.

### 3.1 Production management (FR-PRD)

The advisor said production comes first for an FMCG company (L17, L21).

| ID | Requirement | Source |
| --- | --- | --- |
| FR-PRD-01 | Support a company that produces 10 to 100 or more products. | L17 |
| FR-PRD-02 | Keep a raw material list of 100 or more items, such as silicon, sodium sulphate and soda. | L21 |
| FR-PRD-03 | Let staff enter each raw material used, with its quantity in kg. | L21 |
| FR-PRD-04 | Show daily consumption for each raw material. | L21 |
| FR-PRD-05 | Record raw material issued to the production floor, where it is mixed and produced into finished goods. | L25 |
| FR-PRD-06 | Record the manpower and production labour present on the production floor. | L21, L25 |
| FR-PRD-07 | Record the finished goods quantity produced (kg). | L25 |
| FR-PRD-08 | Compute wastage as input minus finished goods, in kg and as a percentage. Example: 100 kg in, 70 kg out, 30 kg wastage. | L25 |
| FR-PRD-09 | Show whether wastage is rising or falling over time, and flag high wastage so management can act. Example: 200 kg in yesterday, 180 kg out, 20 kg wastage. | L29 |

### 3.2 Company stock (FR-STK)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-STK-01 | Keep, for each product: opening stock, sales stock (stock sold), closing stock, damaged stock and returned stock. | L165, L169 |
| FR-STK-02 | Hold stock in cartons for each product, for example 50, 100, 500 or 600 cartons. | L397 |
| FR-STK-03 | Record delivered quantity in cartons for each product, for example 20, 30 or 40 cartons. | L397 |
| FR-STK-04 | Show the delivery rate against production. Example: 100 cartons produced, 50 delivered, 50%. | L409 |
| FR-STK-05 | Show run-out risk and holding cost of stock. | L179 |

### 3.3 Distribution network (FR-DST)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-DST-01 | Keep the dealer / distributor list, for example 100 distributors, with each one’s area. | L43 |
| FR-DST-02 | Record products the company sends to each dealer point. | L43 |
| FR-DST-03 | Record lifting: how much of each product each distributor buys from the company, every day. | L43, L49 |
| FR-DST-04 | Record each day: cash in, cash out, total sales and total delivery. | L49 |
| FR-DST-05 | Show how many distributors lifted goods today and for how much money. | L49 |
| FR-DST-06 | Record that each dealer distributes in its own area through its sales network. | L43 |

### 3.4 Primary and secondary sales (FR-SAL)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-SAL-01 | Record primary sales (company to dealer, lifting-based) and secondary sales (dealer to shop, IMS) separately. | L53 |
| FR-SAL-02 | Report primary and secondary sales side by side. | L53 |

### 3.5 SR order taking and delivery (FR-ORD)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-ORD-01 | Keep a list of markets and the routes inside each market, for example Ulukhola Road. | L69 |
| FR-ORD-02 | Keep the shop list for each route, for example 50 to 80 shops, with shop name, shopkeeper name and mobile number. | L57, L69 |
| FR-ORD-03 | Assign each SR to a market for the day; there may be 500 SRs. | L57 |
| FR-ORD-04 | In the SR app: select market, then route, then shop. The product list then appears. | L69 |
| FR-ORD-05 | The SR enters the quantity of each product, for example Fast Wash, Tibet Detergent, Pomade. The system generates an order in the shop’s name. | L73 |
| FR-ORD-06 | Send each generated order to the shop’s dealer. | L73 |
| FR-ORD-07 | Let the dealer print orders and prepare them for delivery the next day. | L73 |
| FR-ORD-08 | After delivery, record per shop: amount collected and products delivered. | L73 |
| FR-ORD-09 | Show each SR’s order value and which market each SR visits today. | L57 |
| FR-ORD-10 | Show the most-ordered products today. | L57 |
| FR-ORD-11 | Show top-selling products per route: first, second and third (example: Fast Wash, Tibet Detergent, Sandalina Soap on Ulukhola Road). | L73 |

### 3.6 Failed pushes and returns (FR-RTN)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-RTN-01 | Record order lines an SR wrote in the app but had to cancel (a failed push), with product, shop and SR. | L289 |
| FR-RTN-02 | Notify management of failed pushes. Example: the SR tried to push 10 products today and could not. | L289 |
| FR-RTN-03 | Record goods the shopkeeper refused or returned at delivery (kick-back). | L303 |
| FR-RTN-04 | Let both the distributor and the SR enter a return. | L307 |
| FR-RTN-05 | Record the reason for each return. | L307 |

### 3.7 Attendance (FR-ATT)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-ATT-01 | Record each employee’s daily attendance by fingerprint, iris or another method (method not decided). | L77 |

### 3.8 Location tracking (FR-TRK)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-TRK-01 | Track each SR’s location through GPS on the SR’s mobile phone. | L77, L211 |
| FR-TRK-02 | Let management search an SR by mobile number and see where the SR is now, on the map. | L77 |
| FR-TRK-03 | Show the places an SR visited today and whether the SR followed the assigned route. | L211 |
| FR-TRK-04 | Show the SR moving along the route in the route view. | L201 |
| FR-TRK-05 | Link shops to the location map by shopkeeper mobile number or by MAC address (approach not decided; see open questions). | L77, L83 |

### 3.9 Geo-fencing (FR-GEO)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-GEO-01 | Define a geo-fence around each SR’s market or route. | L61, L243 |
| FR-GEO-02 | Define each SR’s working hours in the market, for example until 5 pm. | L243 |
| FR-GEO-03 | When an SR leaves the geo-fence during working hours, put a red mark on that route with the SR’s name and the time. Example: Shafiq left the market at midday on personal work. | L61, L243 |

### 3.10 Start-point check-in (FR-CHK)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-CHK-01 | Store each SR’s mobile number. | L261 |
| FR-CHK-02 | Store a starting point for each market. Example: Tibbeter Mor for Colony Bazar. | L265 |
| FR-CHK-03 | When the SR reaches the starting point on time, show a pop-up against the SR’s name, for example “Hasan, on the location, on time”. | L253, L265 |
| FR-CHK-04 | When the SR arrives late, put a red mark against the SR. | L265 |

### 3.11 Shop visit time (FR-VST)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-VST-01 | Set a planned time per shop visit, for example 20 minutes. | L279 |
| FR-VST-02 | Measure the actual time the SR spends in each shop. | L279 |
| FR-VST-03 | Notify when a visit is shorter than planned (for example 10 minutes) or longer (for example 30 minutes). | L279 |
| FR-VST-04 | Show visit time next to the order value of that visit. Example: 30 minutes instead of 20 gave a 10,000 taka order instead of 5,000. | L279, L283 |

### 3.12 Targets and salesman count (FR-TGT)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-TGT-01 | Set a target for each salesman for any product. | L185, L189 |
| FR-TGT-02 | Show how many salesmen are needed to cover an area and meet its target. | L189 |

### 3.13 Route planning (FR-RTE)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-RTE-01 | For each salesman, plan which shops to cover today in the lowest-cost order. | L93, L195, L201 |
| FR-RTE-02 | Recompute the route when a different salesman is selected. | L207 |
| FR-RTE-03 | Show the distributor which stores exist and which route to use to supply them. | L131 |

### 3.14 Logistics cost comparison (FR-LOG)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-LOG-01 | Compare the cost of sending goods from manufacturer to distributor by courier (Pathao, RedX), per kg or per shipment. | L143, L151, L155 |
| FR-LOG-02 | Include truck hire rates, for example from Truck Lagbe. | L157 |
| FR-LOG-03 | Estimate the cost of using the company’s own transport. | L143 |
| FR-LOG-04 | Estimate the cost of giving the whole delivery to a third-party company. | L143 |
| FR-LOG-05 | Estimate the cost of delivering from a warehouse, for example one in Surma, if the company builds or has one. | L161 |
| FR-LOG-06 | Recommend the cheapest option. | L159 |

### 3.15 Hotspots (FR-HOT)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-HOT-01 | Find sales hotspots from public data. | L87 |

### 3.16 Data import and daily update (FR-DAT)

| ID | Requirement | Source |
| --- | --- | --- |
| FR-DAT-01 | Import data from Excel or CSV files, including raw files that need processing. | L347, L351, L363 |
| FR-DAT-02 | Process client files that do not match the system’s format. | L365, L367 |
| FR-DAT-03 | Let the company update sales and stock daily, in the system’s file format. | L221–L229 |
| FR-DAT-04 | Import the client’s product SKU list with SKU name and price. | L389 |

## 4. Analytics and reporting

The advisor’s test for the product is whether it helps management decide. In his words, a company will not buy the software if its analysis is not right (L295, L325). Every report shall be searchable, and every report on SRs, pushes and returns shall be available person-wise, area-wise, region-wise and overall (L297, L299).

| ID | Report | What it shows and the decision it supports | Source |
| --- | --- | --- | --- |
| RPT-01 | Raw material consumption | Daily consumption per raw material. | L21 |
| RPT-02 | Wastage | Input vs finished goods per day, wastage kg and %, trend. Supports “wastage is too high, reduce it”. | L25, L29 |
| RPT-03 | Stock | Opening, sold, closing, damaged and returned stock per product; run-out risk; holding cost. | L165, L179 |
| RPT-04 | Distributor lifting | Lifting per distributor per product per day; how many distributors lifted today and for how much. | L43, L49 |
| RPT-05 | Daily cash and delivery | Cash in, cash out, total sales and total delivery per day. | L49 |
| RPT-06 | Primary vs secondary sales | Company-to-dealer sales next to dealer-to-shop (IMS) sales. | L53 |
| RPT-07 | SR orders | Order value per SR, the market each SR visited, most-ordered products today. | L57 |
| RPT-08 | Top sellers by route | First, second and third best-selling products on each route. | L73 |
| RPT-09 | Failed push | Products SRs tried to sell but could not. Example: 1,500 SRs pushed Tibet Detergent to 500 shops and all 500 refused. Supports “this product needs investment”. | L289, L295, L299 |
| RPT-10 | Returns | Products ordered and then refused or returned, by shop and region, with reasons. Supports analysing why a product sells less in an area and how strong competitors are there. | L303, L307 |
| RPT-11 | Visit time vs orders | Time spent per shop next to order value. Supports decisions such as hiring more SRs and making each SR’s area smaller so they spend longer per shop. | L279, L283 |
| RPT-12 | Geo-fence breaches | SRs who left their market during working hours, with time and route. | L61, L243 |
| RPT-13 | On-time arrival | SRs who reached the starting point on time or late. | L265 |
| RPT-14 | Attendance | Daily attendance per employee. | L77 |
| RPT-15 | Live SR location | Where each SR is now, searchable by mobile number, and today’s path. | L77, L211 |

## 5. Non-functional requirements

| ID | Category | Requirement | Source |
| --- | --- | --- | --- |
| NFR-01 | Security | Keep each company’s data separate. One company’s data must never leak to another. | L353 |
| NFR-02 | Security | Decide whether the platform admin may see a company’s data. The team told the advisor the admin cannot; the current code lets the admin act on a named company. See open question 5. | L357 |
| NFR-03 | Privacy | Track employees’ location only for work. The advisor sees it as normal supervision of employees during work; the team raised privacy. Proposed by this SRS, not raised in the meeting: track only during working hours and tell employees they are tracked. | L81, L275, L277 |
| NFR-04 | Privacy | Do not track shopkeepers’ personal phones. The team raised this and the advisor suggested MAC address instead. | L81, L83 |
| NFR-05 | Scale | Handle at least 100 products, 100 distributors, 500 to 1,500 SRs and 5,000 shop visits a day (figures from the advisor’s examples). | L49, L57, L295, L299 |
| NFR-06 | Timeliness | Show geo-fence breaches, late arrivals and visit-time alerts while the SR is in the field, so management can see them the same day. | L243, L265, L279 |
| NFR-07 | Usability | The SR app must work in a few taps: market, route, shop, quantities. | L69, L73 |
| NFR-08 | Usability | Mark problems in red on the map and in lists (red mark), and show pop-ups for on-time arrival. | L61, L243, L265 |
| NFR-09 | Data trust | Label simulated or estimated figures separately from the company’s real data, so a reviewer can tell which results come from real data. | L341 |
| NFR-10 | Performance | Pages that load analysis results take time today (L175, L193). Show a loading state and keep waits short. | L175, L193 |

## 6. Data requirements

The advisor will send one Excel sheet to Sir’s WhatsApp with the product SKU list and stock (L389, L405). The team adds imaginary production and delivery figures for the demo (L409). Company-level stock in cartons does not fit the current stock upload, which is per shop.

### 6.1 Data the client will provide

| Data | Details given in the meeting | Fits a current SmartSales upload? | Source |
| --- | --- | --- | --- |
| Product SKU list | SKU name and price. MRP is acceptable instead of the exact price. | Yes: products.csv (sku, name, mrp). | L377, L389 |
| Stock per product | Stock in cartons per product, for example 50, 100, 500, 600. | No: stock.csv is shop stock per week (shop\_id, qty\_on\_hand). Needs a company stock template. | L393, L397 |
| Delivery per product | Delivered cartons per product, for example 20, 30, 40. | No: needs a delivery template. | L397 |

### 6.2 Data the client does not have

- **Shop data, including shop locations** (L373). Shops for the demo must come from the existing public shop data or be simulated.
- **Any ERP or sales software records.** The company uses Excel only (L345).

### 6.3 Data the team will create for the demo

- Imaginary production quantity per product (L409).
- Imaginary delivery quantity per product, for example 100 cartons produced and 50 delivered, 50% (L409).

### 6.4 Data the new modules need

| Entity | Main fields | Used by |
| --- | --- | --- |
| Raw material | Name, unit (kg) | FR-PRD |
| Production entry | Date, raw material, kg in, manpower present, finished goods out (kg), wastage | FR-PRD |
| Company stock ledger | Date, product, opening, sold, closing, damaged, returned (cartons) | FR-STK |
| Dealer / distributor | Name, area, contact | FR-DST |
| Lifting / dispatch | Date, dealer, product, quantity, amount | FR-DST, FR-SAL |
| Dealer cash book | Date, dealer, cash in, cash out | FR-DST |
| Market | Name, starting point (location), geo-fence boundary, working hours | FR-ORD, FR-GEO, FR-CHK |
| Route | Market, name, ordered shop list | FR-ORD, FR-RTE |
| Shop | Name, shopkeeper, mobile number, route, location | FR-ORD |
| SR | Name, mobile number, assigned market per day, target | FR-ORD, FR-CHK, FR-TGT |
| Order | SR, shop, date, product lines (quantity), status | FR-ORD |
| Failed push | SR, shop, product, quantity, date | FR-RTN |
| Delivery and return | Order, delivered quantity, amount collected, returned quantity, reason, entered by | FR-ORD, FR-RTN |
| Attendance | Employee, date, time, method | FR-ATT |
| Location ping | SR, time, latitude, longitude | FR-TRK, FR-GEO, FR-VST |
| Shop visit | SR, shop, arrival time, departure time, planned minutes | FR-VST |

## 7. Gap analysis

Of 17 requirement areas, 4 are built, 4 are partly built and 9 are new. The biggest gaps are the base of the advisor’s pipeline (production, company stock, dealers, SR orders) and the field-force controls he called most important. The priorities are a proposal based on what the advisor stressed: production first (L17), geo-fencing and start-point check-in as “very important for the market now” (L265), failed pushes and returns as “very important now” (L313). The team should confirm them.

| Area | Status | Proposed priority | What exists today / what is missing |
| --- | --- | --- | --- |
| Production (FR-PRD) | New | Must | Nothing in the repo covers raw materials, production or wastage. |
| Company stock (FR-STK) | Partial | Must | Shop stock, run-out risk and holding cost exist (L179). There is no opening, closing, damage or return stock per product: damage and returns appear only as a cost percentage in the distribution analysis. In the meeting the team said these already exist (L167, L171); the code does not show them. |
| Distribution network (FR-DST) | New | Must | “Local distributor” is only a delivery option in the cost analysis. No dealer list, lifting records or cash book. |
| Primary / secondary sales (FR-SAL) | Partial | Must | Weekly shop sales (secondary) can be uploaded. Primary sales (lifting) are not recorded. |
| SR order taking (FR-ORD) | New | Must | A visits upload exists (salesman, shop, time, productive yes/no). No markets, routes-as-shop-lists, SR app, orders or dealer printing. |
| Failed push and returns (FR-RTN) | New | Must | Not covered. |
| Attendance (FR-ATT) | New | Should | Not covered. Method not decided. |
| Location tracking (FR-TRK) | New | Must | Not covered. The demo said the route view can show the SR moving once location is added (L201); no GPS code exists yet. |
| Geo-fencing (FR-GEO) | New | Must | Not covered. Advisor’s improvement no. 1 (L239–L247). |
| Start-point check-in (FR-CHK) | New | Must | Not covered. Advisor’s improvement no. 2 (L253–L265). |
| Shop visit time (FR-VST) | New | Should | Visit timestamps can be uploaded, but there is no planned time, duration or alert. |
| Targets and salesman count (FR-TGT) | Built | Must | Built: shop targets, salesmen needed, balanced territories. |
| Route planning (FR-RTE) | Built | Must | Built: weekly lowest-cost routes per salesman. |
| Logistics cost (FR-LOG) | Built | Must | Built: courier, truck, own transport, 3PL, own or rented warehouse. |
| Hotspots (FR-HOT) | Built | Could | Built from public data. The advisor did not ask for changes. |
| Data import (FR-DAT) | Partial | Must | CSV upload works. Excel (.xlsx) upload and daily updates are missing (updates are every 7 days by default). |
| Analytics reports (Section 4) | Partial | Must | Planning reports exist. Reports RPT-01 to RPT-15 are new, apart from RPT-03’s run-out and holding cost. |

## 8. Open questions

These 15 points were unclear or not decided in the meeting. Each one changes what gets built, so they need answers before design starts.

1. **Client and product scope.** The team called the client Kohinoor Chemical Company (L337), and the advisor’s examples are detergent and soap. Today SmartSales covers cosmetics in Sylhet only. Should it now cover all FMCG categories, and which regions?
2. **Build scope before the presentation.** The full ERP is large. Which modules must work for the presentation, and which can stay in the SRS as future work?
3. **Attendance method.** Fingerprint, iris or check-in on the phone (L77)? Will the company supply devices?
4. **How SRs are tracked.** The team said it would store the phone’s IP (L211). An IP address does not give a location, so tracking needs GPS from an SR app, as in bKash or Foodpanda (L213). Confirm the GPS app approach.
5. **Platform admin access.** The team told the advisor that the admin cannot see a company’s data (L357). The current code lets the platform admin open and act on a named company. Which rule is right?
6. **Company stock.** The team said opening, closing, damage and return stock already exist (L167, L171). The code has shop stock only. Confirm that a company stock ledger per product must be built.
7. **Linking shops by mobile number or MAC address (L77, L83).** What should this link do, and is it still wanted given the privacy concern?
8. **Geo-fence shape.** Is the fence drawn around a whole market or each route? Who draws it? Are working hours set per SR or per market?
9. **Planned visit time.** One value for every shop (20 minutes in the example) or a value per shop?
10. **Returns.** Who enters returns: the distributor, the SR or both (L307)? Should reasons come from a fixed list?
11. **Cash in and cash out (L49).** Whose cash: dealers’ payments to the company, or dealers’ collections from shops?
12. **Production detail.** Is production recorded per batch or per day? Does each product have a fixed recipe of raw materials? Is manpower a head count or named workers?
13. **Delivery timing.** Is delivery always the next day after the order (L73)?
14. **Data hand-off.** Who will follow up for the Excel sheet the advisor is sending to Sir’s WhatsApp, and by when (L405)?
15. **Unclear parts of the recording.** Lines L95 and L113–L125 (demo navigation, a target added later, “Sayem’s” account) and L215–L217 (“Shifat bhai… before five”) were hard to follow. Do they contain any requirement this SRS misses?
