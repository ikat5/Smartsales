"""Phase 1 step 3: print Sylhet shop counts per upazila and per union/ward, the share of Mendeley rows dropped for
missing GPS, and the union/ward match rate. Also writes CSVs to reports/."""
import json

import pandas as pd
from sqlalchemy import text

from app.db import get_engine
from etl.common import REPORTS_DIR


def main() -> dict:
    eng = get_engine()
    up = pd.read_sql(text("""select d.name district, u.name upazila, u.level, count(s.id) shops
                             from admin_units u join admin_units d on d.id = u.district_id
                             left join shops s on s.upazila_id = u.id and s.company_id is null
                             where u.level in ('upazila','city_corporation')
                             group by d.name, u.name, u.level order by d.name, u.name"""), eng)
    uw = pd.read_sql(text("""select up.name upazila, b.name union_or_ward, b.level, b.bbs_code, count(s.id) shops
                             from admin_units b join admin_units up on up.id = b.upazila_id
                             left join shops s on s.union_or_ward_id = b.id and s.company_id is null
                             where b.is_base_unit group by up.name, b.name, b.level, b.bbs_code
                             order by up.name, b.name"""), eng)
    up.to_csv(REPORTS_DIR / "shop_counts_upazila.csv", index=False)
    uw.to_csv(REPORTS_DIR / "shop_counts_union_ward.csv", index=False)
    shops = json.loads((REPORTS_DIR / "shops_etl_summary.json").read_text())
    m = pd.read_csv(REPORTS_DIR / "union_match.csv")
    geo = m[m.side == "geometry"]
    gb = geo[geo.status.isin(["matched", "unmatched_geometry_estimated"])]
    codes = m[m.side == "bbs_code"]
    summary = {
        "shops_total_sylhet": int(up.shops.sum()),
        "mendeley_rows_total": shops["rows_total"],
        "mendeley_rows_missing_gps": shops["rows_missing_gps"],
        "share_dropped_missing_gps_all_rows": shops["share_missing_gps_all"],
        "share_dropped_missing_gps_sylhet_labelled": shops["share_missing_gps_labelled_sylhet"],
        "union_ward_polygons_matched": int((gb.status == "matched").sum()),
        "union_ward_polygons_total": len(gb),
        "union_ward_match_rate": round(float((gb.status == "matched").mean()), 4),
        "bbs_codes_without_polygon": len(codes),
        "match_status_counts": m.status.value_counts().to_dict(),
        "base_units_with_zero_shops": int((uw.shops == 0).sum()),
        "base_units": len(uw),
    }
    pd.set_option("display.width", 200)
    pd.set_option("display.max_rows", 500)
    print("=== Sylhet shops per upazila (Mendeley, GPS inside Sylhet) ===")
    print(up.to_string(index=False))
    print(f"\n=== Shops per union/ward: {len(uw)} units (full list: reports/shop_counts_union_ward.csv) ===")
    print(uw.sort_values("shops", ascending=False).head(25).to_string(index=False))
    print("...")
    print("\n=== Summary ===")
    for k, v in summary.items():
        print(f"{k}: {v}")
    (REPORTS_DIR / "phase_1_data_summary.json").write_text(json.dumps(summary, indent=2))
    return summary


if __name__ == "__main__":
    main()
