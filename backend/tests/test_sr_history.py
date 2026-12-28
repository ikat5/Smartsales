"""The salesman orders for a shop without a visit, and sees his past days."""
from datetime import timedelta

import pytest

from tests.test_day_plan_api import D, _clock, cl, clock, get, send, w  # noqa: F401
from tests.test_distribution_flow import answer, key, visit, x  # noqa: F401

SHOPS, HIST = "/field/sr/shops", "/field/sr/history"


def order(x, name, code=201, k=None, who="s1", **kw):  # noqa: F811
    return send(x, who, "POST", f"{SHOPS}/{x.shop[name]}/orders", {"client_key": k or key(), "confirmed_how": "phone", "lines": [{"product_id": x.p, "qty": 3}]} | kw, code)


def test_the_list_has_every_shop_of_the_own_dealer_only(x):  # noqa: F811
    rows = get(x, "s1", SHOPS)
    assert [(r["name"], r["market"]) for r in rows] == [("a1", "A"), ("a2", "A"), ("a3", "A"), ("b1", "B")]
    assert {"phone", "owner_name", "closed", "owed", "credit_limit"} <= rows[0].keys()
    assert cl.get(SHOPS).status_code == 401
    get(x, "d1", SHOPS, 403)


def test_an_order_for_a_shop_that_is_not_on_todays_list(x):  # noqa: F811
    k = key()
    o = order(x, "b1", k=k)
    assert (o["status"], o["channel"], o["total"], o["events"][0]["actor_role"]) == ("requested", "salesman", 300, "sr")
    assert order(x, "b1", k=k)["id"] == o["id"]  # sent twice
    answer(x, o["id"])
    day = get(x, "s1", f"{HIST}/{D}")
    assert [(r["shop"], r["status"], r["visited"], r["items"]) for r in day["orders"]] == [("b1", "placed", False, [{"name": "P", "qty": 3}])]
    assert day["visits"] == []  # an order is not a visit


def test_what_is_refused(x):  # noqa: F811
    order(x, "c1", 404)  # another dealer's shop
    order(x, "a1", 422, lines=[]), order(x, "a1", 422, lines=[{"product_id": x.p, "qty": 0}]), order(x, "a1", 422, lines=[{"product_id": 10**8, "qty": 1}])
    order(x, "a1", 422, confirmed_how="guess"), order(x, "a1", 403, who="d1")
    assert cl.post(f"{SHOPS}/{x.shop['a1']}/orders", json={}).status_code == 401


def test_the_days_and_one_day(x):  # noqa: F811
    visit(x, "a1", lines=[{"product_id": x.p, "qty": 2}], confirmed_how="verbal")
    visit(x, "a2", lines=[], outcome="no_need")
    order(x, "b1")
    days = get(x, "s1", f"{HIST}?days=7")["days"]
    assert len(days) == 7 and days[-1]["day"] == str(D) and days[0]["day"] == str(D - timedelta(6))
    assert {k: v for k, v in days[-1].items() if k != "day"} == {"planned": 2, "visited": 2, "orders": 2, "sold": 500, "collected": 0}
    assert days[0]["sold"] == days[0]["visited"] == 0
    day = get(x, "s1", f"{HIST}/{D}")
    assert [(v["shop"], v["productive"], v["outcome"]) for v in day["visits"]] == [("a1", True, None), ("a2", False, "no_need")] and day["missed"] == []
    assert get(x, "s2", f"{HIST}/{D}") == {"day": str(D), "visits": [], "orders": [], "missed": []}  # another salesman's day stays his
    get(x, "s1", f"{HIST}?days=0", 422), get(x, "s1", f"{HIST}/yesterday", 422), get(x, "d1", HIST, 403)
    assert cl.get(HIST).status_code == 401


def test_the_route_shows_the_goods_of_each_order(x):  # noqa: F811
    order(x, "a1")
    shops = get(x, "s1", "/field/sr/routes")["routes"][0]["shops"]
    assert next(s for s in shops if s["id"] == x.shop["a1"])["orders"][0]["items"] == [{"name": "P", "qty": 3}]


@pytest.mark.parametrize("path", [SHOPS, HIST])
def test_only_for_salesmen(x, path):  # noqa: F811
    get(x, "boss", path, 403)
