# Simulator assumptions (plain English)

The demo company's sales are **simulated**. Every sales number from this simulator carries the tag `simulated`. Product prices and costs are `estimated`. The settings live in `config/simulator.yaml` and `config/products.yaml`; change them there, not in code. The code is `backend/simulator/sim.py`.

## Who sells what, where
- **Shops.** The candidate shops are the real Mendeley shops in Sylhet (38,314). Where Mendeley is thin, extra synthetic shops are added. "Thin" means a union or ward with fewer shops per 1,000 people than the 25th percentile of all units (about 1.8). Synthetic shops are placed by population density, belong to the demo company and are tagged `simulated`.
- **Shop size (tier).** Each shop gets a hidden "true" tier, A, B or C. The chance depends on Mendeley's anonymised `shop_importance` code. We do not know what those codes mean, so the mapping is our assumption. The later engines must rediscover tiers from sales; the hidden tier is saved only for validation.
- **Coverage.** The demo brand sells to 3,000 shops. Bigger tiers are more likely to be covered (weights A 3, B 2, C 1). A covered shop stocks each SKU with a probability that depends on its tier and on the SKU's reach (for example, sunscreen is stocked by fewer shops).

## How much each shop would sell (expected demand)
Expected weekly units = scale × shop base × area × weather × festival × monsoon access × promotion × trend.
- **Shop base:** the tier level (A 1.0, B 0.45, C 0.18) times a random shop-to-shop spread (lognormal, σ 0.35).
- **Area:** the shop's H3 cell (Phase 1 data) scores five things: affluence, women's share, students (youth share plus nearness to universities and colleges), rurality (low population density) and worker areas (tea estates or industrial land). Each product reacts to these by its sensitivity. For example, sunscreen sells more in affluent and student areas, while shampoo sachets sell more in poor, rural and tea-estate areas.
- **Weather:** real NASA POWER weather for the shop's upazila. City wards use the nearest upazila's weather. Cold weeks lift lotion, petroleum jelly, cold cream and lip balm; hot weeks lift prickly-heat powder and sunscreen; humid weeks lift powders.
- **Festivals:** demand rises 30 to 15 days before Eid-ul-Fitr (the Ramadan run-up) and most strongly in the last 14 days. Smaller lifts come before Eid-ul-Adha, Durga Puja and Pohela Boishakh, plus a mild lift through the winter wedding season. Dates come from `calendar_bd.yaml`. Each product's festival sensitivity sets how much it responds.
- **Monsoon access:** in flood-prone haor cells (at least half flooded in June 2022), demand that can be reached falls to 70% from June to August.
- **Promotions:** each district runs about two 2-week promotions per product per year, giving +35% while active. These weeks carry `promo_flag`.
- **Trend:** each product grows (or shrinks) at its own yearly rate, for example sunscreen +15% and coconut oil −2%.
- **Scale:** totals are scaled so the whole division averages **3,000 units per day** across all SKUs, a mid-size brand. Each SKU gets a fixed share of that volume (for example, soap 18% and sunscreen 3%).

## From expected demand to actual sales
- **Buying or not:** a shop buys a SKU in a given week with a probability that rises with expected demand and is capped by tier (A 70%, B 50%, C 30%). So many weeks are zero, especially for small shops.
- **How many:** when a shop buys, the quantity is 1 plus a negative binomial draw (dispersion 2). The average over all weeks equals the expected demand.
- **Stockouts:** each shop has a stockout rate between 3% and 5% of its weeks. In a stockout week the shop sells only part of its demand (0–50%), and the row is flagged `stockout_flag`. These weeks count as **censored**, not as low demand.
- **Value:** units × price to retailer (PTR).
- **Storage:** only weeks with sales or a stockout are stored. A missing week for a stocked SKU means zero sales.

## Reproducibility and truth
- One random seed (`simulator.yaml: seed`) drives everything. The same seed and the same Phase 1 data give byte-identical sales (a test checks this, and the checksum is stored in `engine_runs`).
- The true drivers are saved in `data/derived/simulator/`: tiers, potentials, area multipliers, weekly weather effects, festival lifts, promotions, trend and scale. `sales_with_truth.parquet` adds the true expected demand and the true (uncensored) demand per stored row. Phase 4 compares the forecast engine's drivers against these.

## What this is not
- It is not real Sylhet sales data. It is a plausible, documented stand-in so the engines can be built and shown. A company's uploaded data replaces it and runs through the same pipeline.
- Known simplifications:
  - No returns.
  - No competitor effects.
  - No price changes.
  - Stockouts are independent week to week.
  - Puja and festival lifts are the same everywhere (religion is not modelled).
