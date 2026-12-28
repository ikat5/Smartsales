"""Missed shops from end to end (MASTER_PROMPT.md section 5, the twelve tests to write first, and the endpoints around them)."""
from datetime import date, datetime, time

import pytest
from sqlalchemy import text

from app.clock import DHAKA
from tests.test_day_plan_api import cl, clock, get, night_rule, plan, send, w  # noqa: F401  the company of the plan tests

THU, FRI, SAT = date(2027, 3, 4), date(2027, 3, 5), date(2027, 3, 6)
MON, TUE, WED = date(2027, 3, 1), date(2027, 3, 2), date(2027, 3, 3)
KM = 1 / (111.195 * 1.3)  # degrees of latitude for one road km


@pytest.fixture(autouse=True)
def _clock():
    clock(MON, 8)
    yield
    from app.clock import now
    from app.main import app
    app.dependency_overrides.pop(now, None)


def add_shops(w, n, market="A", km=0.1, prefix="x", at=1.0):  # noqa: F811
    """n shops on a road north of the start, `km` apart, beginning at `at` km."""
    out = []
    with w.eng.begin() as c:
        unit, upa = c.execute(text("select union_or_ward_id, upazila_id from shops where id = :s"), {"s": w.shop["a1"]}).one()
        for i in range(n):
            name = f"{prefix}{i}"
            w.shop[name] = c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed, attrs, source_tag, geom)
                values (:c, 'upload', :n, :n, :u, :up, 'x', false, '{}', 'real', st_setsrid(st_point(:x, :y), 4326)) returning id"""),
                                     {"c": w.cid, "n": name, "u": unit, "up": upa, "x": w.lon, "y": w.lat + (at + i * km) * KM}).scalar()
            c.execute(text("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) values (:r, :s, :c, :q, 'real')"),
                      {"r": w.rt[market], "s": w.shop[name], "c": w.cid, "q": 100 + len(w.shop)})
            out.append(name)
    return out


def rows(w, sql, **p):  # noqa: F811
    with w.eng.connect() as c:
        return [dict(r) for r in c.execute(text(sql), {"c": w.cid, **p}).mappings()]


def stops(w, day, sid=None):  # noqa: F811
    return {r["name"]: r for r in rows(w, """select s.name, z.* from sr_day_shops z join shops s on s.id = z.shop_id
        where z.company_id = :c and z.day = :d and z.salesman_id = :s order by z.pos""", d=day, s=sid or w.sr[0])}


def moves(w, day=None):  # noqa: F811
    return rows(w, """select s.name, m.* from missed_shops m join shops s on s.id = m.shop_id where m.company_id = :c and (cast(:d as date) is null or m.from_day = :d) order by m.id""", d=day)


def visit(w, name, who="s1", **end):  # noqa: F811
    spot = rows(w, "select st_x(geom) lon, st_y(geom) lat from shops where id = :s", s=w.shop[name])[0]
    here = spot | {"accuracy": 10, "phone_at": now_of().isoformat()}
    v = send(w, who, "POST", "/field/sr/visits", {"shop_id": w.shop[name], **here})
    return v["id"], send(w, who, "POST", f"/field/sr/visits/{v['id']}/end", {"here": here, **end})


def now_of():
    from app.clock import now
    from app.main import app
    return app.dependency_overrides[now]()


def start(w, who="s1"):  # noqa: F811
    assert send(w, who, "POST", "/field/sr/check-in", {"lon": w.lon, "lat": w.lat})["result"] in ("on_time", "late")


def night(w, day):  # noqa: F811
    clock(day, 22, 1)
    return get(w, "d1", "/trade/dealer/day-plan")


def test_1_and_10_three_missed_shops_get_three_new_stops_and_closing_twice_changes_nothing(w):  # noqa: F811
    names = add_shops(w, 14, at=0.2)
    plan(w, (w.sr[0], "A", names), day=MON)
    plan(w, (w.sr[0], "A", ["a1"]), day=TUE)
    start(w)
    for n in names[:11]:
        assert visit(w, n, outcome="no_need")[1]["verdict"] == "verified"
    for _ in range(3):
        night(w, MON)
    monday, tuesday = stops(w, MON), stops(w, TUE)
    assert [n for n, s in monday.items() if s["result"] == "missed"] == names[11:]
    assert {s["miss_reason"] for s in monday.values() if s["result"] == "missed"} == {"not_given"}
    assert sum(s["result"] == "visited" for s in monday.values()) == 11
    assert {n for n, s in tuesday.items() if s["moved_from"] == MON} == set(names[11:]) and len(tuesday) == 4
    assert [m["status"] for m in moves(w)] == ["moved"] * 3
    r = get(w, "boss", f"/trade/missed/report?period=day&day={MON}")["salesmen"][0]
    assert (r["planned"], r["visited"], r["missed"], r["moved"]) == (14, 11, 3, 0) and r["reasons"] == {"not_given": 3}


def test_2_a_shop_that_is_there_already_becomes_one_stop_with_both_marks(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON)
    plan(w, (w.sr[0], "A", ["a2", "a3"]), day=TUE)
    start(w)
    visit(w, "a1", outcome="no_need")
    night(w, MON)
    t = stops(w, TUE)
    assert list(t) == ["a2", "a3"] and t["a2"]["moved_from"] == MON and t["a2"]["missed_days"] == 1 and not t["a2"]["added"]


def test_3_and_4_a_near_shop_gets_the_best_place_and_a_far_one_is_a_question_with_two_answers(w):  # noqa: F811
    road = add_shops(w, 6, km=1)
    add_shops(w, 1, prefix="near", at=3.4)
    add_shops(w, 1, prefix="far", at=16)
    add_shops(w, 1, prefix="b", market="B", at=16.5)
    plan(w, (w.sr[0], "A", ["near0", "far0", "a1"]), day=MON)
    plan(w, (w.sr[0], "A", road), (w.sr[1], "B", ["b0"]), day=TUE)
    start(w)
    visit(w, "a1", outcome="no_need")
    p = night(w, MON)
    assert list(stops(w, TUE)) == ["x0", "x1", "x2", "near0", "x3", "x4", "x5"]
    ask = p["asks"]
    assert len(ask) == 1 and (ask[0]["shop"], ask[0]["problem"], ask[0]["other"]["id"], ask[0]["later"]) == ("far0", "far", w.sr[1], str(WED))
    send(w, "d2", "POST", f"/trade/dealer/missed/{ask[0]['id']}/answer", {"day": str(WED)}, 404)
    send(w, "d1", "POST", f"/trade/dealer/missed/{ask[0]['id']}/answer", {}, 422)
    send(w, "d1", "POST", f"/trade/dealer/missed/{ask[0]['id']}/answer", {"salesman_id": w.sr[2]}, 422)
    assert send(w, "d1", "POST", f"/trade/dealer/missed/{ask[0]['id']}/answer", {"salesman_id": w.sr[1]}) == []
    given = stops(w, TUE, w.sr[1])["far0"]
    assert given["missed_days"] == 1 and given["moved_from"] == MON  # the count goes along
    assert stops(w, MON)["far0"]["result"] == "missed"  # and the first salesman keeps the miss
    send(w, "d1", "POST", f"/trade/dealer/missed/{ask[0]['id']}/answer", {"day": str(WED)}, 409)


def test_5_a_full_route_loses_nobody(w):  # noqa: F811
    full = add_shops(w, 25)
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON)
    plan(w, (w.sr[0], "A", full), day=TUE)
    start(w)
    visit(w, "a1", outcome="no_need")
    p = night(w, MON)
    assert list(stops(w, TUE)) == full and [(a["shop"], a["problem"]) for a in p["asks"]] == [("a2", "full")]


def test_6_thursday_moves_to_saturday(w, night_rule):  # noqa: F811
    clock(THU, 8)
    send(w, "boss", "POST", "/trade/holidays", {"name": "Weekly holiday", "weekday": 4}, 201)  # Friday, because this company says so
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=THU)
    start(w)
    visit(w, "a1", outcome="no_need")
    night(w, THU)
    assert [(m["name"], m["to_day"], m["status"]) for m in moves(w)] == [("a2", SAT, "moving")]
    clock(FRI, 21, 30)
    get(w, "d1", f"/trade/dealer/day-plan?day={SAT}")
    assert next(s for sid in w.sr[:2] for s in stops(w, SAT, sid).values() if s["name"] == "a2")["moved_from"] == THU


def test_6b_leave_and_a_closed_market_count_too(w):  # noqa: F811
    send(w, "d1", "POST", "/trade/dealer/days-off", {"day": str(TUE), "salesman_id": w.sr[0], "name": "Leave"}, 201)
    assert len(send(w, "d1", "POST", "/trade/dealer/days-off", {"day": str(TUE), "salesman_id": w.sr[0]}, 201)) == 1
    send(w, "d1", "PUT", f"/trade/dealer/markets/{w.mk['A']}/days", {"closed_days": [WED.weekday()], "haat_days": []})
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON)
    start(w)
    visit(w, "a1", outcome="no_need")
    night(w, MON)
    assert moves(w)[0]["to_day"] == THU
    off = get(w, "d1", "/trade/dealer/days-off")
    send(w, "d2", "DELETE", f"/trade/dealer/days-off/{off[0]['id']}", None, 404)
    assert send(w, "d1", "DELETE", f"/trade/dealer/days-off/{off[0]['id']}", None) == []


def test_7_twice_is_red_with_one_message_and_three_times_needs_an_answer(w):  # noqa: F811
    for day in (MON, TUE, WED, THU):
        plan(w, (w.sr[0], "A", ["a1", "a2"]), day=day)
    for day in (MON, TUE, WED):
        clock(day, 9)
        start(w)
        visit(w, "a1", outcome="no_need")
        p = night(w, day)
        night(w, day)
    assert [stops(w, d)["a2"]["missed_days"] for d in (MON, TUE, WED)] == [0, 1, 2]
    assert [(m["missed_days"], m["status"], m["problem"]) for m in moves(w)] == [(1, "moved", None), (2, "moved", None), (3, "ask", "three")]
    assert [a["missed_days"] for a in p["asks"]] == [3]
    kinds = [x["kind"] for x in get(w, "d1", "/news")["items"]]
    assert kinds.count("missed_twice") == 1 and kinds.count("missed_ask") == 1
    assert [r["detail"] for r in rows(w, "select detail from alerts where company_id = :c and kind = 'shop_missed'")] == [{"shop": "a2", "days": 3}]
    assert get(w, "boss", f"/trade/missed/report?day={WED}")["waiting"][0]["shop"] == "a2"
    clock(WED, 23)  # a good visit starts the count again
    send(w, "d1", "POST", f"/trade/dealer/missed/{p['asks'][0]['id']}/answer", {"salesman_id": w.sr[0], "day": str(THU)})
    clock(THU, 9)
    start(w)
    visit(w, "a2", outcome="no_need")
    night(w, THU)
    assert stops(w, THU)["a2"]["result"] == "visited" and not moves(w, THU) == [] and [m["name"] for m in moves(w, THU)] == ["a1"]


def offline(w, name, day, hour, at, code=200):  # noqa: F811
    """A visit of `day` at `hour`, sent at the moment `at`."""
    then = datetime.combine(day, time(hour), DHAKA)
    clock(at.date(), at.hour, at.minute)
    r = cl.post("/field/sr/offline-visit", headers=w.h["s1"] | {"X-Ago-Seconds": str(int((datetime.combine(at.date(), at.time(), DHAKA) - then).total_seconds()))},
                json={"client_key": f"key-{name}-{day}", "shop_id": w.shop[name], "lon": w.lon, "lat": w.lat, "lasted_s": 300, "lines": [], "outcome": "owner_away"})
    assert r.status_code == code, r.text


def test_8_late_proof_takes_the_moved_stop_away(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON)
    plan(w, (w.sr[0], "A", ["a2", "a3"]), day=TUE)
    start(w)
    night(w, MON)
    assert set(stops(w, TUE)) == {"a1", "a2", "a3"}
    offline(w, "a1", MON, 15, datetime(2027, 3, 2, 7))
    offline(w, "a2", MON, 16, datetime(2027, 3, 2, 7, 5))
    assert {n: s["result"] for n, s in stops(w, MON).items()} == {"a1": "visited", "a2": "visited"}
    left = stops(w, TUE)
    assert list(left) == ["a2", "a3"] and left["a2"]["moved_from"] is None and {m["status"] for m in moves(w)} == {"undone"}


def test_9_late_proof_after_the_new_visit_began_keeps_both(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON)
    plan(w, (w.sr[0], "A", ["a3"]), day=TUE)
    start(w)
    visit(w, "a2", outcome="no_need")
    night(w, MON)
    clock(TUE, 9)
    start(w)
    send(w, "s1", "POST", "/field/sr/visits", {"shop_id": w.shop["a1"], "lon": w.lon, "lat": w.lat})
    offline(w, "a1", MON, 15, datetime(2027, 3, 2, 10))
    assert stops(w, MON)["a1"]["result"] == "visited" and "a1" in stops(w, TUE)


def test_11_a_salesman_who_did_not_work_moves_nothing_until_the_dealer_shares_the_shops(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1", "a2", "a3"]), day=MON)
    plan(w, (w.sr[0], "A", ["a1"]), (w.sr[1], "B", ["b1"]), day=TUE)
    p = night(w, MON)
    assert [a["problem"] for a in p["asks"]] == ["no_work"] * 3 and set(stops(w, TUE)) == {"a1"}
    assert [x["kind"] for x in get(w, "d1", "/news")["items"]].count("missed_ask") == 1  # one question, not three
    body = {"salesman_id": w.sr[0], "from_day": str(MON)}
    assert send(w, "d1", "POST", "/trade/dealer/missed/share", body) == {"shared": 3, "asks": []}
    assert {"a1", "a2", "a3", "b1"} == set(stops(w, TUE)) | set(stops(w, TUE, w.sr[1]))
    send(w, "d1", "POST", "/trade/dealer/missed/share", body, 409)


def test_11b_more_than_eight_is_one_question_too(w):  # noqa: F811
    names = add_shops(w, 10)
    plan(w, (w.sr[0], "A", names), day=MON)
    start(w)
    visit(w, names[0], outcome="no_need")
    assert {a["problem"] for a in night(w, MON)["asks"]} == {"many"}


def test_12_without_an_answer_the_shop_goes_to_the_next_day_he_is_in_that_market(w):  # noqa: F811
    add_shops(w, 1, prefix="far", at=16)
    plan(w, (w.sr[0], "A", ["a1", "far0"]), day=MON)
    plan(w, (w.sr[0], "B", ["b1"]), day=TUE)
    plan(w, (w.sr[0], "B", ["b1"]), day=WED)
    plan(w, (w.sr[0], "A", ["a2"]), day=THU)
    start(w)
    visit(w, "a1", outcome="no_need")
    assert night(w, MON)["asks"][0]["later"] == str(THU)
    clock(TUE, 8, 59)
    assert len(get(w, "d1", "/trade/dealer/missed")) == 1
    clock(TUE, 9)
    assert get(w, "d1", "/trade/dealer/missed") == []
    assert "far0" in stops(w, THU) and "far0" not in stops(w, WED)
    assert "missed_auto" in [x["kind"] for x in get(w, "d1", "/news")["items"]]


def test_the_salesman_finishes_the_day_with_a_reason_for_every_shop(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1", "a2", "a3"]), day=MON)
    start(w)
    visit(w, "a1", lines=[{"product_id": w.p, "qty": 2}])
    d = get(w, "s1", "/field/sr/day-end")
    assert (d["planned"], d["visited"], d["sold"], d["ended"]) == (3, 1, 200, None) and [m["name"] for m in d["missed"]] == ["a2", "a3"]
    a2, a3 = w.shop["a2"], w.shop["a3"]
    assert "a3" in send(w, "s1", "POST", "/field/sr/day-end", {"reasons": [{"shop_id": a2, "reason": "rain"}]}, 422)["detail"]
    send(w, "s1", "POST", "/field/sr/day-end", {"reasons": [{"shop_id": a2, "reason": "rain"}, {"shop_id": a3, "reason": "other"}]}, 422)
    body = {"reasons": [{"shop_id": a2, "reason": "rain"}, {"shop_id": a3, "reason": "other", "note": "Bridge closed"}]}
    assert send(w, "s1", "POST", "/field/sr/day-end", body)["ended"]["ended_by"] == "salesman"
    assert send(w, "s1", "POST", "/field/sr/day-end", {"reasons": []})["ended"]  # the second one changes nothing
    assert {n: s["miss_reason"] for n, s in stops(w, MON).items()} == {"a1": None, "a2": "rain", "a3": "other"}
    assert "finished the day" in plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON, code=409)["detail"]
    clock(MON, 18)
    visit(w, "a2", outcome="no_need")  # he went after all
    assert stops(w, MON)["a2"]["result"] == "visited" and [m["status"] for m in moves(w)] == ["undone", "moving"]
    for who in ("boss", "d1"):
        get(w, who, "/field/sr/day-end", 403)
    assert cl.get("/field/sr/day-end").status_code == 401


def test_a_doubtful_visit_moves_nothing_until_the_dealer_refuses_it(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON)
    start(w)
    clock(MON, 10)
    v = send(w, "s1", "POST", "/field/sr/visits", {"shop_id": w.shop["a1"], "lon": w.lon + 0.02, "lat": w.lat, "accuracy": 10, "phone_at": now_of().isoformat()})
    assert send(w, "s1", "POST", f"/field/sr/visits/{v['id']}/end", {"outcome": "no_need", "here": {"lon": w.lon + 0.02, "lat": w.lat, "accuracy": 10, "phone_at": now_of().isoformat()}})["verdict"] == "unverified"
    fake, r = visit(w, "a2", outcome="no_need")
    assert r["verdict"] == "verified"
    night(w, MON)
    assert moves(w) == []
    todo = get(w, "d1", "/trade/dealer/visits/doubtful")
    assert [(x["shop"], x["verdict_why"]) for x in todo] == [("a1", "far")] and get(w, "d2", "/trade/dealer/visits/doubtful") == []
    path = f"/trade/dealer/visits/{v['id']}/decide"
    send(w, "d2", "POST", path, {"approve": True}, 404)
    send(w, "d1", "POST", path, {"approve": False}, 422)
    send(w, "d1", "POST", f"/trade/dealer/visits/{fake}/decide", {"approve": True}, 409)
    send(w, "d1", "POST", path, {"approve": False, "note": "He was at home"})
    send(w, "d1", "POST", path, {"approve": True}, 409)
    assert stops(w, MON)["a1"]["miss_reason"] == "refused" and [m["name"] for m in moves(w)] == ["a1"]
    kept = rows(w, "select verdict, decision, decision_note from visits where id = :v", v=v["id"])[0]
    assert kept == {"verdict": "unverified", "decision": "refused", "decision_note": "He was at home"}
    assert "visit_refused" in [x["what"] for x in get(w, "boss", "/trade/audit")]


def test_a_closed_shop_is_not_missed_but_its_delivery_comes_again(w):  # noqa: F811
    from tests.test_day_plan_api import order
    order(w, "a1", MON)
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON)
    plan(w, (w.sr[0], "A", ["a3"]), day=TUE)
    start(w)
    send(w, "s1", "POST", f"/field/sr/visits/{visit(w, 'a2', outcome='no_need')[0]}/end", {}, 409)
    visit(w, "a1", outcome="closed", comment="Shutter down")
    night(w, MON)
    s = stops(w, TUE)["a1"]
    assert (s["only_jobs"], s["moved_from"], s["missed_days"]) == (["deliver"], None, 0) and stops(w, MON)["a1"]["result"] == "visited"


def test_the_dealer_takes_a_moved_shop_off_only_with_a_reason(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1", "a2"]), day=MON)
    plan(w, (w.sr[0], "A", ["a3"]), day=TUE)
    start(w)
    visit(w, "a1", outcome="no_need")
    night(w, MON)
    assert "a2" in stops(w, TUE)
    plan(w, (w.sr[0], "A", ["a3"]), day=TUE)
    assert "a2" in stops(w, TUE)  # forgotten on the page, so it comes back
    body = {"day": str(TUE), "salesmen": [{"salesman_id": w.sr[0], "market_id": w.mk["A"], "shop_ids": [w.shop["a3"]]}], "removed": [{"shop_id": w.shop["a2"], "reason": "Shop is being rebuilt"}]}
    send(w, "d1", "PUT", "/trade/dealer/day-plan", body)
    assert "a2" not in stops(w, TUE) and moves(w)[0]["status"] == "removed" and moves(w)[0]["note"] == "Shop is being rebuilt"


def test_a_visit_needs_a_comment_when_nobody_can_check_it(w):  # noqa: F811
    plan(w, (w.sr[0], "A", ["a1"]), day=MON)
    start(w)
    v = send(w, "s1", "POST", "/field/sr/visits", {"shop_id": w.shop["a1"], "lon": w.lon, "lat": w.lat})
    for why in ("owner_away", "closed", "refused", "other"):
        send(w, "s1", "POST", f"/field/sr/visits/{v['id']}/end", {"outcome": why}, 422)
    assert send(w, "s1", "POST", f"/field/sr/visits/{v['id']}/end", {"outcome": "price"})["verdict"] == "check"


def test_numbers_belong_to_the_dealer(w):  # noqa: F811
    n = get(w, "d1", "/trade/dealer/route-settings")
    assert (n["extra_km"], n["most"], n["weekly_off"], n["visit_radius_m"], n["visit_accuracy_m"]) == (2, 25, [], 100, 50)  # no day is a holiday by itself
    new = {k: v for k, v in n.items() if k != "day_close_time"} | {"most": 30, "weekly_off": [5, 5]}
    assert send(w, "d1", "PUT", "/trade/dealer/route-settings", new)["weekly_off"] == []  # the company sets holidays, not the dealer
    assert get(w, "d2", "/trade/dealer/route-settings")["most"] == 25
    send(w, "d1", "PUT", "/trade/dealer/route-settings", new | {"most": 0}, 422)
    for path in ("/trade/dealer/missed", "/trade/dealer/visits/doubtful", "/trade/dealer/route-settings", "/trade/dealer/days-off", "/trade/dealer/missed/report"):
        assert cl.get(path).status_code == 401
        get(w, "s1", path, 403)
    get(w, "d1", "/trade/missed/report", 403)
    assert get(w, "d2", "/trade/dealer/missed/report")["salesmen"] == []
