# Production report test

**Made-up data.** The website labels it "real", because it cannot know that it is a test.
Products must be loaded first (`1_base_data/1_products.csv`).

## Input

1. Data page: file type `raw_materials`, upload `raw_materials.csv` (5 materials).
2. Factory > Production entry > Daily entry: enter each day below, then press "Save production day".
   Leave the product weight on Auto.

| Date | Manpower | Raw materials used (kg) | Finished goods (cartons) |
|---|---|---|---|
| 2026-12-19 | 18 | Base oil 300, Emulsifying wax 120, Glycerin 80, Fragrance 10 | Beauty cream 50 g: 50, Cold cream 100 ml: 40 |
| 2026-12-20 | 20 | Base oil 200, Emulsifying wax 80, Glycerin 60, Soap noodles 320, Fragrance 10 | Beauty cream 50 g: 60, Neem soap 75 g: 50 |
| 2026-12-21 | 19 | Base oil 220, Emulsifying wax 90, Glycerin 60, Soap noodles 270, Fragrance 10 | Cold cream 100 ml: 50, Neem soap 75 g: 40 |

## Expected output

Factory > Reports (Consumption & Wastage), From 2026-12-19, To 2026-12-21.

| Date | Input kg | Output kg | Wastage kg | Wastage % | Status |
|---|---|---|---|---|---|
| 2026-12-19 | 510 | 482.4 | 27.6 | 5.41 | OK |
| 2026-12-20 | 670 | 608.4 | 61.6 | 9.19 | OK |
| 2026-12-21 | 650 | 532.8 | 117.2 | 18.03 | High wastage (above 15 %) |

- Raw material used: 1,830 kg, 5 materials, 3 days
- Average wastage: 10.9 %, total wastage 206.4 kg, trend rising, 1 high-wastage day
- By material: Base oil 720, Soap noodles 590, Emulsifying wax 290, Glycerin 200, Fragrance 30 kg

Output kg = cartons x pieces per carton x grams per piece / 1000. Example: 50 x 72 x 70 / 1000 = 252 kg.
