"""An owner claims a shop that is in the list already. A person checks it; a phone number or a tap gives nothing."""
from sqlalchemy import text

from tests.test_shops_api import PW, app_of, approved, cl, form, fresh_limits, joined, phone, w  # noqa: F401


def shop(w, eng, name, tel=None):  # noqa: F811
    with eng.begin() as c:
        i = c.execute(text("""insert into shops (company_id, source, ext_id, name, owner_name, phone, union_or_ward_id, upazila_id, h3, gps_imputed, attrs, source_tag, geom)
            select :c, 'upload', :n, :n, 'Known Owner', :t, id, coalesce(upazila_id, id), 'x', false, '{}', 'real', st_setsrid(st_point(:x, :y), 4326) from admin_units where is_base_unit order by id limit 1 returning id"""),
                      dict(c=w.one, n=name, t=tel, x=w.lon, y=w.lat)).scalar()
        c.execute(text("insert into route_shops (route_id, shop_id, company_id, seq, source_tag) values (:r, :s, :c, 1, 'real')"), dict(r=w.r1, s=i, c=w.one))
    return i


def claim(h, i, code=200):
    r = cl.put("/shops/me/claim", headers=h, json={"shop_id": i, "note": "This is my shop"})
    assert r.status_code == code, r.text
    return r.json()


def link(w, aid, who="dealer1", code=200, **kw):  # noqa: F811
    r = cl.post(f"/shops/applications/{aid}/link", headers=w.h[who], json={"verified_how": "visit", "reason": "Saw the trade licence"} | kw)
    assert r.status_code == code, r.text
    return r.json()


def view(w, aid, who="dealer1"):  # noqa: F811
    return cl.get(f"/shops/applications/{aid}", headers=w.h[who]).json()


def test_a_claim_gives_nothing_until_the_dealer_checked_it(w, eng):  # noqa: F811
    tel = phone()
    i = shop(w, eng, "Claimed Store", tel)
    h = joined(w, phone=tel)  # even with the number that is on file
    near = cl.get("/shops/me/claimable", headers=h).json()
    assert next(s for s in near if s["id"] == i) == {"id": i, "name": "Claimed Store", "distance_m": 0}  # no owner, no number
    claim(h, 10**9, 422)
    me = claim(h, i)
    assert (me["status"], me["claim_shop"], me["can_order"]) == ("pending", "Claimed Store", False)
    assert cl.get("/shops/me/orders", headers=h).status_code == 403
    aid = app_of(w, h)
    facts = view(w, aid)["claim"]
    assert (facts["same_phone"], facts["owner_name"], facts["has_account"], facts["rivals"]) == (True, "Known Owner", False, [])
    r = cl.post(f"/shops/applications/{aid}/decide", headers=w.h["dealer1"], json={"decision": "approve", "route_id": w.r1, "reason": "x"})
    assert r.status_code == 409  # never a second shop
    link(w, aid, code=422, verified_how=None), link(w, aid, code=422, reason=""), link(w, aid, "dealer2", 404), link(w, aid, "sr1", 403)
    assert link(w, aid) == {"status": "approved", "shop_id": i}
    assert cl.get("/shops/me", headers=h).json()["can_order"] and cl.get("/shops/me/orders", headers=h).status_code == 200
    e = view(w, aid)["events"][-1]
    assert e["kind"] == "approved" and e["actor_role"] == "dealer" and e["ts"] and e["detail"]["verified_how"] == "visit"
    link(w, aid, code=409), claim(h, i, 409)
    with eng.connect() as c:
        assert c.execute(text("select count(*) from shops where company_id = :c and name = 'Claimed Store'"), {"c": w.one}).scalar() == 1
        assert c.execute(text("select note from change_log where company_id = :c and what = 'shop_claim_approved'"), {"c": w.one}).scalar() == "Saw the trade licence"


def test_two_accounts_cannot_get_one_shop(w, eng):  # noqa: F811
    i = shop(w, eng, "Wanted Store")
    a, b = joined(w), joined(w)
    claim(a, i), claim(b, i)
    x, y = app_of(w, a), app_of(w, b)
    assert [r["id"] for r in view(w, x)["claim"]["rivals"]] == [y]
    assert "claim this shop" in link(w, x, code=409)["detail"]
    r = cl.post(f"/shops/applications/{y}/decide", headers=w.h["dealer1"], json={"decision": "reject", "reason": "Not the owner"})
    assert r.status_code == 200 and cl.get("/shops/me", headers=b).json()["timeline"][-1]["reason"] == "Not the owner"
    link(w, x)
    # later the shop is sold: only the company moves it, with a second yes
    claim(b, i)
    assert view(w, y)["claim"]["has_account"]
    link(w, y, code=409), link(w, y, "boss", 428)
    link(w, y, "boss", replace=True, reason="The shop was sold")
    assert [cl.get("/shops/me", headers=h).json()["can_order"] for h in (a, b)] == [False, True]
    assert "sold" in cl.get("/shops/me", headers=a).json()["timeline"][-1]["reason"]


def test_a_claim_can_be_taken_back_and_a_plain_request_has_none(w, eng):  # noqa: F811
    i = shop(w, eng, "Other Store")
    h = joined(w)
    aid = app_of(w, h)
    assert view(w, aid)["claim"] is None
    link(w, aid, code=409)
    claim(h, i)
    assert claim(h, None)["claim_shop"] is None
    for path in ("/shops/me/claimable",):
        assert cl.get(path).status_code == 401 and cl.get(path, headers=w.h["dealer1"]).status_code == 403
