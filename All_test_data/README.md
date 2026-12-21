# All_test_data

Test data for a new company in Sylhet SmartSales. **Everything here is made up.** Never present the numbers as real sales.
The website labels uploaded files "real", because it cannot know that they are test data.

| What | How many | Names |
|---|---|---|
| Products | 15 | Cold cream 100 ml, Neem soap 75 g, Almond hair oil 100 ml ... |
| Shops | 133 | SHOP-001 Bhai Bhai Cosmetics, SHOP-002 Sopna Cosmetics, SHOP-003 Akul Store, SHOP-004 Rafi Store ... |
| Salesmen | 12 | Rafi, Tarit, Azmine, Akul, Hadis, Emon, Abir, Manik, Rahat, Saif, Saim, Murad |
| Dealers | 6 | dealer1 to dealer6 |
| Markets | 12 | Market 1 to Market 12. Salesman 1 works in Market 1, salesman 2 in Market 2, and so on |
| Sales history | 70 weeks | 4 Aug 2025 to the week of 30 Nov 2026 |

## Before you start

**Your own database? Load the map data first.** A new database has no map of unions and wards. Then every shop fails
with "The shop is outside Sylhet Division", although the file is right. Run these once (about 25 minutes, needs internet):

```bash
cd backend
.venv/bin/alembic upgrade head
.venv/bin/python -m etl.run_all          # stopped half-way? continue with: --from <step>
.venv/bin/python -m engines.run roads
.venv/bin/python -m app.jobs             # the worker: leave it running, in place of the command below
```

The live website already has the map data.

The analysis runs on the laptop, not on Render. Start the worker first, from the project folder. Without it,
"Run analysis" waits for ever.

```bash
systemd-run --user --unit=smartsales-worker -p Restart=on-failure -p RestartSec=15 \
  --working-directory="$PWD/backend" "$PWD/backend/.venv/bin/python" -m app.jobs --kinds engine_run
```

## Part 1: load the base data (folder `1_base_data`)

Create the company and sign in as its management user. On the **Data** page, choose the file type and upload
the files in the order of their numbers.

| File | File type on the Data page | Needed for |
|---|---|---|
| `1_products.csv` | products | everything |
| `2_shops.csv` | shops | everything |
| `3_salesmen.csv` | salesmen | Field, Routes |
| `4_sales.csv` | sales | forecast and all analyses |
| `5_stock.csv` | stock | Stock page |
| `6_dealers.csv` | dealers | Trade, supply chain map |
| `7_markets.csv` | markets | supply chain map, Salesman's day |
| `8_route_shops.csv` | route_shops | supply chain map, Salesman's day |
| `9_sr_assignments.csv` | sr_assignments | Salesman's day |
| `11_opening_stock.csv` | opening_stock | Company stock |
| `12_sr_targets.csv` | sr_targets | SR targets |
| `13_visits.csv` | visits | Salesman's day |

Then press **Run analysis**.

**Keep the order for files 6, 7, 8 and 9.** Markets need the dealers, and the routes and salesman days need the markets.

To test only forecast, hotspots, targets and stock, files 1, 2, 4 and 5 are enough.

## Part 2: later updates

Load one folder at a time, in order, then run the analysis again. Each folder has `sales.csv` and `stock.csv`.
Compare the pages before and after.

| Folder | What is in it | What should change |
|---|---|---|
| `2_update_week_2026-12-07` | a normal week, 959 units | one new week in the sales history (71 weeks); the forecast starts one week later |
| `3_update_week_2026-12-14` | winter creams sell about 65 % more than usual, talcum and sunscreen less | the forecast of Cold cream, Beauty cream, Lip balm, Body lotion and Petroleum jelly should go up |
| `4_update_week_2026-12-21` | winter creams higher again | the same, stronger; more low-stock shops for creams |
| `5_update_week_2026-12-28` | all products about 30 % up | total sales go up |

The exact forecast numbers cannot be told in advance. The week count and the stock figures can be checked exactly.

**No waiting time.** You can update at any time, as often as you want. On the **Data update** page choose "Sales", check
`sales.csv`, choose "Shop stock", check `stock.csv`, then press "Add these 2 files and update everything". The analysis
then runs by itself (1 to 4 minutes).

**Daily sales.** For single days, name the first column `date` in place of `week_start`. The days are added up per week.
The forecast counts a week when its Sunday is in, so use the weekly folders above to show a change in the forecast.

## Good to know

- Uploading the same file twice changes nothing: rows are replaced, not doubled.
- `13_visits.csv` has visit times but no GPS points, so these visits show as "Visited, not verified". To test the geofence,
  create a login for a salesman and check in on a phone.
- Dealer phone numbers (+8801000000001 ...) are not real numbers. Use your own number to create a dealer login.
- Raw materials and daily production (Factory page): see `7_production_test`.
- Not included: dealer lifting (there is no file number 10), orders and cash book. Enter those on the website.
