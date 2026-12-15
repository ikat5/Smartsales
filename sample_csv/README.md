Test-only files (SIMULATED): cut from the demo simulator's output. The browser tests upload them into a throwaway company and delete that company afterwards. Never upload them as a real company's data.

`stock.csv` (SIMULATED): shop stock counts for the week of 2026-11-30, made from `sales.csv` with a fixed seed (some shops out of stock, some low, some overstocked, some holding lines that stopped selling). Columns: week_start, shop_id, sku, qty_on_hand, qty_on_order (ordered, not yet delivered). Upload it on the Data page as "Stock counts".
