"""A salesman cannot go on: report, the dealer's decision, shops and goods to another salesman, the company's view."""
import base64
from datetime import datetime, time, timedelta

import pytest
from sqlalchemy import text

from app.trade.emergencies import minutes, next_status, pictures, video_type
from tests.test_day_plan_api import D, _clock, begin, cl, clock, get, plan, send, w  # noqa: F401
from tests.test_distribution_flow import answer, bring, goods, key, shop_order, x  # noqa: F401
from tests.test_missed_api import stops

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64
MP4 = b"\x00\x00\x00\x18ftypmp42" + b"0" * 64
SR, EM = "/field/sr/emergencies", "/trade/emergencies"


def test_the_steps():
    assert next_status("dealer_notified", "contacted") == "under_review" and next_status("reported", "assist") == "assistance_arranged"
    assert next_status("assistance_arranged", "note") == "assistance_arranged" and next_status("assistance_arranged", "reassign") == "route_reassigned"
    with pytest.raises(ValueError, match="closed"):
        next_status("resolved", "note")


def test_times_and_files():
    a = datetime.combine(D, time(9))
    assert (minutes(a, a + timedelta(minutes=12)), minutes(None, a), minutes(a, a - timedelta(1))) == (12, None, 0)
    assert pictures(["data:image/png;base64," + base64.b64encode(PNG).decode()]) == [(PNG, "image/png")]
    for bad in ("###", base64.b64encode(b"text").decode(), "A" * 3_000_000):
        with pytest.raises(ValueError):
            pictures([bad])
    assert (video_type(MP4), video_type(b"\x00\x00\x00\x18ftyp3gp4"), video_type(b"\x1a\x45\xdf\xa3xx"), video_type(PNG)) == ("video/mp4", "video/3gpp", "video/webm", None)


def report(x, code=201, who="s1", ago=0, **kw):  # noqa: F811
    r = cl.post(SR, headers=x.h[who] | {"X-Ago-Seconds": str(ago)}, json={"type": "tyre", "client_key": key(), "here": {"lon": x.lon, "lat": x.lat, "accuracy": 9}} | kw)
    assert r.status_code == code, r.text
    return r.json()


def act(x, i, action, note=None, code=200, who="d1"):  # noqa: F811
    return send(x, who, "POST", f"{EM}/{i}/act", {"action": action, "note": note}, code)


def one(x, i, who="d1", code=200):  # noqa: F811
    return get(x, who, f"{EM}/{i}", code)


def rows(x, sql):  # noqa: F811
    with x.eng.connect() as c:
        return c.execute(text(sql), {"c": x.cid}).all()


def test_a_report_reaches_the_dealer_and_changes_nothing_else(x):  # noqa: F811
    k = key()
    i = report(x, client_key=k, can_continue=False, needs="vehicle", note="Nail in the tyre", photos=[base64.b64encode(PNG).decode()])["id"]
    assert report(x, client_key=k)["id"] == i  # sent twice
    e = one(x, i)
    assert (e["salesman"], e["type"], e["status"], e["needs"], e["paused"], e["affected"]) == ("S1", "tyre", "dealer_notified", "vehicle", True, 2)
    assert e["lon"] == pytest.approx(x.lon) and [(v["action"], v["status"]) for v in e["events"]] == [("report", "reported"), ("notify", "dealer_notified")]
    assert cl.get(f"{EM}/{i}/files/{e['photos'][0]['id']}", headers=x.h["d1"]).content == PNG
    assert [r["id"] for r in get(x, "d1", "/trade/dealer/today")["emergencies"]] == [i]
    assert rows(x, "select 1 from attendance where company_id = :c") == [] and len(stops(x, D)) == 2
    assert "problem" in [n["kind"] for n in get(x, "d1", "/news")["items"]]
    report(x, 422, type="other")  # needs a word
    report(x, 422, type="flying"), report(x, 422, photos=["###"]), report(x, 403, who="d1")
    assert cl.post(SR, json={}).status_code == 401


def test_a_report_kept_without_internet_keeps_its_time_and_an_unknown_place_is_allowed(x):  # noqa: F811
    e = one(x, report(x, ago=3600, here=None)["id"])
    t = {k: datetime.fromisoformat(e[k]) for k in ("reported_at", "received_at")}
    assert t["received_at"] - t["reported_at"] == timedelta(hours=1) and e["lon"] is None
    assert e["response_min"] is None


def test_the_dealers_steps_need_a_word_and_are_kept(x):  # noqa: F811
    i = report(x)["id"]
    clock(D, 12, 10)
    assert act(x, i, "contacted")["status"] == "under_review"
    act(x, i, "assist", code=422)
    clock(D, 12, 30)
    e = act(x, i, "assist", "A mechanic comes")
    assert (e["status"], e["response_min"]) == ("assistance_arranged", 10)
    act(x, i, "pause", "Wait there"), act(x, i, "pause", "again", 409)
    assert get(x, "s1", SR)["reports"][0]["paused"] and get(x, "s1", SR)["reports"][0]["answers"][-1]["note"] == "Wait there"
    clock(D, 13)
    assert not send(x, "s1", "POST", f"{SR}/{i}/resume", {})["reports"][0]["paused"]
    send(x, "s1", "POST", f"{SR}/{i}/resume", {}, 409)
    act(x, i, "resolve", code=422)
    e = act(x, i, "resolve", "Tyre changed")
    assert (e["status"], e["resolution"], e["resolution_min"]) == ("resolved", "Tyre changed", 60)
    act(x, i, "note", "late", 409)
    assert {"em_assist", "em_pause", "em_resolve"} <= {n["kind"] for n in get(x, "s1", "/news")["items"]}
    assert [v["by"] is not None for v in e["events"]].count(True) == len(e["events"]) - 1


def test_the_shops_go_to_another_salesman_once_with_their_orders(x):  # noqa: F811
    goods(x, "count", {x.p: 10})
    o = shop_order(x, {x.p: 2})
    answer(x, o["id"])
    before = rows(x, "select id, status, dealer_id, shop_id from orders where company_id = :c")
    i = report(x, can_continue=False)["id"]
    path = f"{EM}/{i}/reassign"
    send(x, "d1", "POST", path, {"to_salesman_id": x.sr[1], "note": ""}, 422)
    send(x, "d1", "POST", path, {"to_salesman_id": x.sr[0], "note": "himself"}, 422)
    send(x, "d2", "POST", path, {"to_salesman_id": x.sr[2], "note": "not mine"}, 404)
    send(x, "d1", "POST", path, {"to_salesman_id": x.sr[1], "note": "gone", "shop_ids": [x.shop["b1"]]}, 409)
    e = send(x, "d1", "POST", path, {"to_salesman_id": x.sr[1], "note": "S2 is near", "shop_ids": [x.shop["a1"]]})
    assert e["status"] == "route_reassigned" and {s["name"]: s["salesman"] for s in e["shops"]} == {"a1": "S2", "a2": "S1"} and e["events"][-1]["to"] == "S2"
    assert list(stops(x, D)) == ["a2"] and list(stops(x, D, x.sr[1])) == ["a1"]
    assert rows(x, "select id, status, dealer_id, shop_id from orders where company_id = :c") == before
    send(x, "d1", "POST", path, {"to_salesman_id": x.sr[1], "note": "the rest"})
    send(x, "d1", "POST", path, {"to_salesman_id": x.sr[1], "note": "again"}, 409)  # nothing left
    assert "em_shops" in [n["kind"] for n in get(x, "s2", "/news")["items"]]
    clock(D + timedelta(1), 9)
    send(x, "d1", "POST", path, {"to_salesman_id": x.sr[1], "note": "too late"}, 409)


def test_goods_and_cash_move_only_after_the_count(x):  # noqa: F811
    goods(x, "count", {x.p: 10}), goods(x, "issue", {x.p: 6}, salesman_id=x.sr[0])
    send(x, "d1", "POST", f"/trade/dealer/shops/{x.shop['a1']}/payment", {"due_added": 500})
    begin(x)
    send(x, "s1", "POST", f"/field/sr/shops/{x.shop['a1']}/payment", {"paid": 300, "method": "cash"})
    i = report(x, can_continue=False)["id"]

    def give(code=201, who="s1", root=SR, **kw):
        return send(x, who, "POST", f"{root}/{i}/transfers", {"to_salesman_id": x.sr[1], "lines": [{"product_id": x.p, "qty": 4}], "cash": 200, "client_key": key()} | kw, code)

    def held():
        return {who: (get(x, who, "/field/sr/closing")["cash"], [s["qty"] for s in get(x, who, "/field/sr/closing")["stock"]]) for who in ("s1", "s2")}
    give(409, lines=[{"product_id": x.p, "qty": 7}]), give(409, cash=301), give(422, lines=[], cash=0), give(422, to_salesman_id=x.sr[2]), give(422, to_salesman_id=x.sr[0])
    k = key()
    give(client_key=k)
    given = give(client_key=k)["given"]  # sent twice, one hand-over
    assert len(given) == 1 and held() == {"s1": (300, [6]), "s2": (0, [])}  # nothing moved yet
    [t] = get(x, "s2", SR)["transfers"]
    path = f"/field/sr/transfers/{t['id']}/answer"
    send(x, "s1", "POST", path, {"accept": True}, 404), send(x, "s2", "POST", path, {"accept": False}, 422)
    send(x, "s2", "POST", path, {"accept": True})
    send(x, "s2", "POST", path, {"accept": True})  # the answer got lost and was sent again
    assert held() == {"s1": (100, [2]), "s2": (200, [4])}
    send(x, "s2", "POST", path, {"accept": False, "note": "no"}, 409)
    give(who="d1", root=EM, cash=0, lines=[{"product_id": x.p, "qty": 2}])  # the dealer writes it for him
    [t] = get(x, "s2", SR)["transfers"]
    assert t["created_role"] == "dealer"
    send(x, "s2", "POST", f"/field/sr/transfers/{t['id']}/answer", {"accept": False, "note": "one piece only"})
    assert held() == {"s1": (100, [2]), "s2": (200, [4])}
    # the evening: each hands over what the books say, and together it is what the shops paid
    for who, cash, qty in (("s1", 100, 2), ("s2", 200, 4)):
        send(x, who, "POST", "/field/sr/closing", {"cash": cash, "stock": [{"product_id": x.p, "qty": qty}]})
    assert "handed in the day" in give(409, cash=1, lines=[])["detail"]
    for z in get(x, "d1", "/trade/dealer/closings"):
        send(x, "d1", "POST", f"/trade/dealer/closings/{z['id']}/accept", {})
    assert rows(x, "select sum(cash_in), min(kind), max(kind) from dealer_cash where company_id = :c") == [(300, "closing", "closing")]
    assert {p["store"] for p in get(x, "d1", "/trade/dealer/stock")["products"] if p["id"] == x.p} == {10}


def test_after_the_day_the_salesman_is_not_blamed(x):  # noqa: F811
    i = report(x, can_continue=False)["id"]
    clock(D, 22, 5)
    get(x, "d1", "/trade/dealer/day-plan")
    assert {s["miss_reason"] for s in stops(x, D).values()} == {"emergency"} and one(x, i)["end_status"] == "not_resumed"
    assert rows(x, "select 1 from attendance where company_id = :c") == []


def test_evidence_and_who_may(x):  # noqa: F811
    i = report(x)["id"]

    def up(data, code=201, who="s1", n=i):
        r = cl.post(f"{SR}/{n}/files", headers=x.h[who], files={"file": ("a", data)})
        assert r.status_code == code, r.text
    up(MP4), up(PNG), up(b"text", 422), up(PNG + b"0" * 2_000_000, 422), up(PNG, 404, who="s2"), up(PNG, 403, who="d1")
    assert [p["type"] for p in one(x, i, "boss")["photos"]] == ["video/mp4", "image/png"]
    f = one(x, i)["photos"][0]["id"]
    assert cl.get(f"{EM}/{i}/files/{f}", headers=x.h["d2"]).status_code == 404
    one(x, i, "d2", 404), one(x, i, "s1", 403), act(x, i, "review", code=404, who="d2"), get(x, "o", EM, 403)
    assert get(x, "d2", EM)["rows"] == [] and get(x, "d2", f"{EM}?dealer_id={x.d1}")["rows"] == []
    for path in (EM, f"{EM}/{i}", SR):
        assert cl.get(path).status_code == 401


def test_the_company_filters_and_measures(x):  # noqa: F811
    i, j = report(x)["id"], report(x, who="s2", type="fuel")["id"]
    clock(D, 12, 20)
    act(x, i, "resolve", "Changed")
    r = get(x, "boss", EM)
    assert [q["id"] for q in r["rows"]] == [j, i] and (r["open"], r["response_min"], r["resolution_min"]) == (1, 20, 20)

    def ids(q):
        return [e["id"] for e in get(x, "boss", f"{EM}?{q}")["rows"]]
    assert (ids("type=fuel"), ids("status=resolved"), ids(f"salesman_id={x.sr[0]}"), ids(f"dealer_id={x.d2}"), ids(f"date_from={D + timedelta(1)}")) == ([j], [i], [i], [], [])
    get(x, "boss", f"{EM}?type=flying", 422)


def test_a_salesman_without_a_dealer_reports_to_the_company(x):  # noqa: F811
    with x.eng.begin() as c:
        c.execute(text("delete from sr_day_shops where salesman_id = :s"), {"s": x.sr[0]}), c.execute(text("delete from sr_assignments where salesman_id = :s"), {"s": x.sr[0]})
        c.execute(text("update salesmen set dealer_id = null where id = :s"), {"s": x.sr[0]})
    i = report(x)["id"]
    assert one(x, i, "boss")["status"] == "reported"
    send(x, "boss", "POST", f"{EM}/{i}/reassign", {"to_salesman_id": x.sr[1], "note": "nobody"}, 409)
    assert act(x, i, "resolve", "Company helped", who="boss")["status"] == "resolved"
