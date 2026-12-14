# Data sources

File sizes, hashes and table schemas: [data_inventory.md](data_inventory.md). Fetch with `make data`.

| Source (`data/raw/…`) | Link | Licence | Use | Label | Limitation |
| --- | --- | --- | --- | --- | --- |
| `bd_retail_network/` | Mendeley, DOI 10.17632/mgzvngzng2.1 | CC BY 4.0 | Shops, locations, per-shop product values (F2, F4) | PUBLIC_DATASET | Values are company target projections, not sales. One snapshot; month and unit not stated; codes anonymised. |
| `bmd_weather/` | Mendeley `tbrhznpwg9` | CC BY 4.0 | Station cross-check for weather features | PUBLIC_DATASET | 35 stations only; gaps possible; end date varies. |
| `bd_retailer_daily/` | Mendeley `xwmbk7n3c8` | CC BY 4.0 | Eid/Ramadan effect (F1) | PUBLIC_DATASET | One retailer, 2013–2017, not cosmetics. |
| `worldpop/` | WorldPop R2025A, 2025, 100 m constrained | CC BY 4.0 | Population per upazila and around shops | PUBLIC_DATASET | Modelled estimate, not a census count. |
| `boundaries/` | geoBoundaries gbOpen BGD ADM1–ADM3 (simplified) | CC BY 3.0 IGO | Maps, point-in-polygon checks, centroids | PUBLIC_DATASET | Simplified edges move by tens of metres. |
| `osm/` | Geofabrik `bangladesh-latest.osm.pbf` | ODbL 1.0 (credit OpenStreetMap contributors) | Roads, markets, OSRM travel times | PUBLIC_DATASET | Coverage varies by area; "latest" changes on each download. |
| `open_meteo/` | Open-Meteo historical API (ERA5) | Data CC BY 4.0 | Daily weather per district | PUBLIC_DATASET | **The free API tier is for non-commercial use only. A commercial product needs a paid plan or BMD data.** Reanalysis on a ~25 km grid, one point per district. |
| `kaggle/bangladesh-weather-dataset/` | Kaggle `yakinrubaiat/bangladesh-weather-dataset` | CC BY 4.0 | Long-run climate cross-check | PUBLIC_DATASET | Third-party compilation; method not verified. |
| `kaggle/m5-forecasting-accuracy/` | Kaggle competition | Competition rules | Method validation only (F1) | PUBLIC_BENCHMARK | US retail. Never redistribute or present as Bangladeshi results. |
| `kaggle/rossmann-store-sales/` | Kaggle competition | Competition rules | Method validation only | PUBLIC_BENCHMARK | German drugstores. Same restriction. |
| `kaggle/walmart-recruiting-sales-in-stormy-weather/` | Kaggle competition | Competition rules | Method validation only (weather) | PUBLIC_BENCHMARK | US retail. Same restriction. |
| `kaggle/store-sales-time-series-forecasting/` | Kaggle competition (Favorita) | Competition rules | Method validation only | PUBLIC_BENCHMARK | Ecuador grocery. Same restriction. |

Confirm each licence on its download page before any commercial use.
