"""Load config/calendar_bd.yaml into calendar_events (festivals, seasons, Ramadan run-up, academic)."""
from datetime import date, timedelta

import pandas as pd

from etl.common import etl_run, load_yaml, log, replace_rows

L = log("etl.calendar")
FESTIVALS = ("eid_ul_fitr", "eid_ul_adha", "durga_puja_bijoya_dashami")
STATUSES = {"observed", "expected", "fixed", "estimated"}


def _md(year: int, md: str) -> date:
    m, d = map(int, md.split("-"))
    return date(year, m, d)


def _window(key, kind, start, end, status, tag, source):
    return dict(event_key=key, kind=kind, start_date=start, end_date=end, status=status, source_tag=tag, source=source)


def build_events(cal: dict) -> pd.DataFrame:
    meta = cal["_meta"]
    y0, y1 = meta["years"]
    src = meta["source"]
    rows = []
    for key in FESTIVALS:
        for e in cal[key]:
            d = e["date"]
            rows.append(_window(key, "festival", d, d, e["status"], "real" if e["status"] == "observed" else "estimated", src))
    for y in range(y0, y1 + 1):
        d = _md(y, cal["pohela_boishakh"]["month_day"])
        rows.append(_window("pohela_boishakh", "festival", d, d, "fixed", "real", src))
    # Seasons that wrap the new year start in the previous year, so Jan-Feb of the first year is covered.
    for key, s in cal["seasons"].items():
        for y in range(y0 - 1, y1 + 1):
            start = _md(y, s["start"])
            end = _md(y + 1 if s["end"] < s["start"] else y, s["end"])
            if end.year >= y0 and start.year <= y1:
                rows.append(_window(key, "season", start, end, "fixed", "estimated", src + " (season definition)"))
    ru = cal["ramadan_run_up"]
    for e in cal[ru["anchor"]]:
        eid = e["date"]
        rows.append(_window("ramadan_run_up", "run_up", eid - timedelta(days=ru["days_before"]), eid - timedelta(days=1),
                            e["status"], "real" if e["status"] == "observed" else "estimated",
                            f"{ru['days_before']} days before Eid-ul-Fitr ({src})"))
    acad = cal["academic"]
    for key, s in acad.items():
        if key == "_meta":
            continue
        for y in range(y0, y1 + 1):
            rows.append(_window(key, "academic", _md(y, s["start"]), _md(y, s["end"]), "estimated",
                                acad["_meta"]["tag"], acad["_meta"]["source"]))
    df = pd.DataFrame(rows)
    bad = set(df.status) - STATUSES
    if bad:
        raise ValueError(f"unknown calendar statuses: {bad}")
    if (df.end_date < df.start_date).any():
        raise ValueError("calendar window ends before it starts")
    return df


def main() -> dict:
    cal = load_yaml("calendar_bd.yaml")
    with etl_run("calendar", __file__, params={"years": cal["_meta"]["years"]}, inputs={"config": "calendar_bd.yaml"}) as out:
        df = build_events(cal)
        out["rows"] = replace_rows("calendar_events", df)
        out["by_kind"] = df.kind.value_counts().to_dict()
        out["by_status"] = df.status.value_counts().to_dict()
    L.info("calendar_events loaded: %s", out)
    return out


if __name__ == "__main__":
    main()
