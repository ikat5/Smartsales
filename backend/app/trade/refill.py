"""What a shop may need next (AI-006), from the goods it really received. A suggestion with its evidence, never an order."""
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import text

from app.erp_config import get_erp_config

LOOK_BACK = 180  # days


def suggest(got: list[tuple[int, date, int]], today: date, at_least: int, stopped_after: float) -> list[dict]:
    """`got`: (product, day, pieces). A product counts from `at_least` delivery days on. The pace is what came before the last delivery, over
    the days up to it: that much was sold in that time. Due when the usual gap has passed; "stopped" when `stopped_after` gaps have."""
    days: dict[int, dict[date, int]] = defaultdict(lambda: defaultdict(int))
    for p, d, q in got:
        if q > 0:
            days[p][d] += q
    out = []
    for p, by in sorted(days.items()):
        if len(by) < at_least:
            continue
        seen = sorted(by)
        span = (seen[-1] - seen[0]).days
        gap, since = span / (len(seen) - 1), (today - seen[-1]).days
        pace = (sum(by.values()) - by[seen[-1]]) / span
        out.append({"product_id": p, "qty": max(round(pace * gap), 1), "times": len(seen), "gap_days": round(gap), "since_days": since, "last_day": seen[-1],
                    "state": "stopped" if since >= gap * stopped_after else "due" if since >= gap else "later"})
    return sorted(out, key=lambda x: ({"due": 0, "stopped": 1, "later": 2}[x["state"]], x["product_id"]))


def for_shop(conn, cid, shop_id: int, today: date) -> dict:
    cfg = get_erp_config()
    rows = conn.execute(text("""select (x->>'product_id')::int, (t.at at time zone 'Asia/Dhaka')::date, (x->>'delivered')::int from delivery_trips t
        join orders o on o.id = t.order_id, jsonb_array_elements(t.lines) x where t.company_id = :c and o.shop_id = :s and t.outcome = 'delivered'
        and (t.at at time zone 'Asia/Dhaka')::date between :a and :b"""), {"c": cid, "s": shop_id, "a": today - timedelta(days=LOOK_BACK), "b": today}).all()
    need = int(cfg["refill_min_deliveries"].value)
    found = suggest([tuple(r) for r in rows], today, need, float(cfg["refill_stopped_gaps"].value))
    sold = dict(conn.execute(text("select id, name from products where company_id = :c and id = any(:i) and discontinued_on is null and ptr > 0"),
                             {"c": cid, "i": [x["product_id"] for x in found]}).all())
    return {"needed": need, "products": [{**x, "name": sold[x["product_id"]]} for x in found if x["product_id"] in sold]}
