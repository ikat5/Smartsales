"""Load config/costs.yaml seed values into cost_items (company_id NULL = platform seed).

A seed never overwrites a row whose source starts with 'Vendor quote' or 'Admin edit' (set by the admin API, Phase 3).
"""
from datetime import date

from sqlalchemy import text

from app.db import get_engine
from app.models import SOURCE_TAGS
from etl.common import etl_run, load_yaml, log

L = log("etl.costs")
REQUIRED = ("key", "unit", "source", "tag")


def validate(items: list[dict], default_as_of: date) -> list[dict]:
    seen, rows = set(), []
    for it in items:
        missing = [k for k in REQUIRED if not it.get(k)] + ([] if "value" in it else ["value"])
        if missing:
            raise ValueError(f"cost item {it.get('key')} missing {missing}")
        if it["tag"] not in SOURCE_TAGS:
            raise ValueError(f"cost item {it['key']} has bad tag {it['tag']}")
        if it["value"] is None and it.get("value_min") is None and it["tag"] != "quote_needed":
            raise ValueError(f"cost item {it['key']} has no value; only quote_needed items may be blank")
        if it["key"] in seen:
            raise ValueError(f"duplicate cost key {it['key']}")
        seen.add(it["key"])
        rows.append(dict(key=it["key"], value=it["value"], value_min=it.get("value_min"), value_max=it.get("value_max"),
                         unit=it["unit"], source=it["source"], as_of=it.get("as_of", default_as_of), tag=it["tag"],
                         notes=it.get("notes")))
    return rows


UPSERT = text("""
insert into cost_items (company_id, key, value, value_min, value_max, unit, source, as_of, tag, notes)
values (null, :key, :value, :value_min, :value_max, :unit, :source, :as_of, :tag, :notes)
on conflict (company_id, key) do update set value = excluded.value, value_min = excluded.value_min,
  value_max = excluded.value_max, unit = excluded.unit, source = excluded.source, as_of = excluded.as_of,
  tag = excluded.tag, notes = excluded.notes
where cost_items.source not like 'Vendor quote%' and cost_items.source not like 'Admin edit%'
""")


def main() -> dict:
    cfg = load_yaml("costs.yaml")
    with etl_run("costs", __file__, inputs={"config": "costs.yaml"}) as out:
        rows = validate(cfg["items"], cfg["_defaults"]["as_of"])
        with get_engine().begin() as c:
            c.execute(UPSERT, rows)
            # Seeds removed from the YAML are removed from the table (quotes and admin edits are kept).
            c.execute(text("delete from cost_items where company_id is null and not (key = any(:keys)) "
                           "and source not like 'Vendor quote%' and source not like 'Admin edit%'"), {"keys": [r["key"] for r in rows]})
        out["items"] = len(rows)
        out["by_tag"] = {t: sum(r["tag"] == t for r in rows) for t in SOURCE_TAGS}
    L.info("cost_items loaded: %s", out)
    return out


if __name__ == "__main__":
    main()
