"""BBS Population and Housing Census 2022 district indicators (HDX, CC0).

Sets district population (total/male/female, tag real) and `stats` indicators on the 4 district rows.
Union/ward-level census tables are not published in machine-readable form; finer units inherit
district indicators in h3_features (tagged real at district resolution).
"""
import json

import pandas as pd
from sqlalchemy import text

from app.db import get_engine
from etl.common import RAW_DIR, download, etl_run, load_yaml, log

L = log("etl.census")
URL = ("https://data.humdata.org/dataset/a6fedebe-72fe-4fc2-8657-1580acfa32c6/resource/"
       "72eaaa6c-6a30-4efd-bad9-02133b316ea8/download/bangladesh_bbs_population-and-housing-census-dataset_2022_admin-02.xlsx")
SOURCE = "BBS Population and Housing Census 2022, Admin 2 dataset (HDX, CC0)"
AS_OF = "2022-06-15"  # census reference period


def indicators(row: pd.Series, spec: dict) -> dict:
    out = {}
    for name, s in spec.items():
        if "pct" in s:
            v, unit = float(row[s["pct"]]), "pct"
        else:
            v, unit = float(sum(row[c] for c in s["num"]) / row[s["den"]]), "share"
        out[name] = {"value": round(v, 6), "unit": unit, "tag": "real", "source": SOURCE, "as_of": AS_OF}
    return out


def main() -> dict:
    cfg = load_yaml("etl.yaml")
    cc, aliases = cfg["census"], cfg["district_aliases"]
    f = download(URL, RAW_DIR / "hdx" / "bbs_census_2022_admin02.xlsx")
    with etl_run("census", __file__, params={"indicators": list(cc["indicators"])}, inputs={"file": f.name}) as out:
        df = pd.read_excel(f, sheet_name=cc["sheet"])
        df = df[df.Division.eq(cfg["division"]["name"])].copy()
        df["district"] = df.District.map(lambda n: aliases.get(n, n))
        eng = get_engine()
        with eng.begin() as c:
            districts = dict(c.execute(text("select name, id from admin_units where level='district'")).all())
            missing = set(districts) ^ set(df.district)
            if missing:
                raise ValueError(f"district name mismatch between census and boundaries: {missing}")
            for _, row in df.iterrows():
                c.execute(text("""update admin_units set population=:p, pop_male=:m, pop_female=:f, pop_tag='real',
                                  pop_source=:src, stats=cast(:stats as jsonb) where id=:id"""),
                          dict(p=int(row[cc["population_total"]]), m=int(row[cc["population_male"]]),
                               f=int(row[cc["population_female"]]), src=SOURCE,
                               stats=json.dumps(indicators(row, cc["indicators"])), id=districts[row.district]))
            c.execute(text("""update admin_units d set population=s.p, pop_male=s.m, pop_female=s.f, pop_tag='real',
                              pop_source=:src from (select sum(population) p, sum(pop_male) m, sum(pop_female) f
                              from admin_units where level='district') s where d.level='division'"""), {"src": SOURCE})
        out["districts"] = {r.district: int(r.Population_Total) for r in df.itertuples()}
        out["division_population"] = int(df.Population_Total.sum())
    L.info("census loaded: %s", out)
    return out


if __name__ == "__main__":
    main()
