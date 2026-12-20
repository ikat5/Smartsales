"""B1: dealer list, dealer upload, markets of a dealer and dealer logins. The first tests need no database."""
import secrets

import pytest
from sqlalchemy import text

from app import uploads
from app.trade.dealers import contact_phone

CID = "00000000-0000-0000-0000-000000000001"


@pytest.mark.parametrize("raw, want", [
    ("01712-345678", "+8801712345678"), ("+880 1712 345678", "+8801712345678"), ("8801712345678", "+8801712345678"),
    ("1712345678", "+8801712345678"),  # Excel drops the first zero
    ("0821-716655", "0821-716655"), (" call the shop ", "call the shop"), ("", None), ("  ", None), (None, None)])
def test_contact_phone_is_one_form_for_a_mobile_and_unchanged_for_the_rest(raw, want):
    assert contact_phone(raw) == want


def _check(body: str):
    df, rep = uploads.read_csv(("dealer_code,name,area,phone,address\n" + body).encode(), "dealers")
    rows = uploads.validate("dealers", df, rep, None, CID)
    return rows, {i["check"]: i for i in rep.issues}


def test_a_duplicate_dealer_code_in_an_upload_is_reported_with_its_line():
    rows, issues = _check("D1,One,,,\nD2,Two,,,\nD1,One again,,,\n")
    assert issues["duplicate"]["severity"] == "error" and issues["duplicate"]["examples"] == [4]
    assert rows.name.tolist() == ["One", "Two"]


def test_messy_dealer_rows():
    rows, issues = _check(f"0227, রহিম ট্রেডার্স ,Amber,1712345678,\n,No code,,,\nD3,,,,\n{'x' * 33},Long,,,\nD5,Land line,,0821-716655,Main Road\n")
    assert rows.dealer_code.tolist() == ["0227", "D5"] and rows.name.tolist()[0] == "রহিম ট্রেডার্স"
    assert rows.phone.tolist() == ["+8801712345678", "0821-716655"]
    assert issues["blank"]["rows"] == 1 and issues["too_long"]["examples"] == [5]
    assert issues["phone"]["severity"] == "warning" and issues["phone"]["examples"] == [6]


def test_dealers_without_the_optional_columns():
    df, rep = uploads.read_csv(b"dealer_code,name\nD1,One\n", "dealers")
    rows = uploads.validate("dealers", df, rep, None, CID)
    assert rep.issues == [] and rows.phone.tolist() == [None]


# ---------- with the database ----------
@pytest.fixture
def trade(world, eng):
    yield world
    with eng.begin() as c:
        for sql in ("delete from users where dealer_id is not null and company_id in (:a, :b)",
                    "delete from markets where company_id in (:a, :b)", "delete from dealers where company_id in (:a, :b)"):
            c.execute(text(sql), {"a": world["a"], "b": world["b"]})


def _add(w, code="D1", h="h_a", **v):
    r = w["client"].post("/trade/dealers", headers=w[h], json={"code": code, "name": f"Dealer {code}", **v})
    assert r.status_code == 201, r.text
    return r.json()


def _market(eng, cid, name, dealer_id=None):
    with eng.begin() as c:
        return c.execute(text("insert into markets (company_id, name, dealer_id, source_tag) values (:c, :n, :d, 'simulated') returning id"),
                         {"c": cid, "n": name, "d": dealer_id}).scalar()


def _login(w, dealer_id, h="h_a"):
    phone = f"017{secrets.randbelow(10**8):08d}"
    r = w["client"].post(f"/trade/dealers/{dealer_id}/login", headers=w[h], json={"phone": phone, "password": w["pw"]})
    assert r.status_code == 201, r.text
    t = w["client"].post("/auth/login", json={"identifier": phone, "password": w["pw"]}).json()["access_token"]
    return phone, {"Authorization": f"Bearer {t}"}


def test_add_and_edit_a_dealer(trade):
    cl, h = trade["client"], trade["h_a"]
    d = _add(trade, " D1 ", area="Amberkhana", phone="01712-345678", address="")
    assert (d["code"], d["area"], d["phone"], d["address"], d["source_tag"]) == ("D1", "Amberkhana", "+8801712345678", None, "real")
    r = cl.put(f"/trade/dealers/{d['id']}", headers=h, json={"code": "D1", "name": "New name"})
    assert r.status_code == 200 and r.json()["name"] == "New name" and r.json()["area"] is None
    assert [x["name"] for x in cl.get("/trade/dealers", headers=h).json()] == ["New name"]


def test_dealer_code_is_unique_in_a_company_only(trade):
    cl, h = trade["client"], trade["h_a"]
    _add(trade, "D1")
    second = _add(trade, "D2")
    _add(trade, "D1", h="h_b")
    r = cl.post("/trade/dealers", headers=h, json={"code": "D1", "name": "Again"})
    assert r.status_code == 409 and "D1" in r.json()["detail"]
    assert cl.put(f"/trade/dealers/{second['id']}", headers=h, json={"code": "D1", "name": "x"}).status_code == 409


def test_markets_are_the_area_of_a_dealer(trade, eng):
    cl, h = trade["client"], trade["h_a"]
    one, two = _add(trade, "D1"), _add(trade, "D2")
    colony, station = _market(eng, trade["a"], "Colony Bazar"), _market(eng, trade["a"], "Station Bazar", two["id"])
    put = lambda d, ids: cl.put(f"/trade/dealers/{d['id']}/markets", headers=h, json={"market_ids": ids})  # noqa: E731
    assert put(one, [colony, station]).json()["markets"] == [{"id": colony, "name": "Colony Bazar"}, {"id": station, "name": "Station Bazar"}]
    by_id = {d["id"]: d for d in cl.get("/trade/dealers", headers=h).json()}
    assert by_id[two["id"]]["markets"] == []  # a market has one dealer
    assert [m["dealer_id"] for m in cl.get("/field/markets", headers=h).json()] == [one["id"]] * 2
    assert put(one, [station]).json()["markets"] == [{"id": station, "name": "Station Bazar"}]
    assert put(one, []).json()["markets"] == []
    other = _market(eng, trade["b"], "Other company")
    assert put(one, [colony, other]).status_code == 422
    assert put(one, []).json()["markets"] == []  # nothing was half saved


def test_a_dealer_login_sees_only_its_own_profile(trade):
    cl = trade["client"]
    one, two, other = _add(trade, "D1"), _add(trade, "D2"), _add(trade, "D1", h="h_b")
    phone, h = _login(trade, one["id"])
    r = cl.get(f"/trade/dealers/{one['id']}", headers=h)
    assert r.status_code == 200 and r.json()["code"] == "D1" and r.json()["logins"] == ["+88" + phone]
    for d in (two, other):
        assert cl.get(f"/trade/dealers/{d['id']}", headers=h).status_code == 403
    assert cl.get("/trade/dealers", headers=h).status_code == 403
    assert cl.put(f"/trade/dealers/{one['id']}", headers=h, json={"code": "D1", "name": "x"}).status_code == 403
    assert cl.post(f"/trade/dealers/{one['id']}/login", headers=h, json={"phone": "01711111111", "password": "x" * 12}).status_code == 403


def test_dealer_login_rules(trade):
    cl, h = trade["client"], trade["h_a"]
    d = _add(trade, "D1")
    url = f"/trade/dealers/{d['id']}/login"
    phone, _ = _login(trade, d["id"])
    assert cl.post(url, headers=h, json={"phone": "+88" + phone, "password": "x" * 12}).status_code == 409
    for bad in ({"phone": "0821-716655", "password": "x" * 12}, {"phone": "01711111111", "password": "short"}, {"phone": "01711111111"}):
        assert cl.post(url, headers=h, json=bad).status_code == 422


def test_another_company_and_other_roles_are_kept_out(trade):
    cl = trade["client"]
    d = _add(trade, "D1")
    url, body = f"/trade/dealers/{d['id']}", {"code": "D9", "name": "x"}
    calls = [("get", "/trade/dealers", None), ("get", url, None), ("post", "/trade/dealers", body),
             ("put", url, body), ("put", f"{url}/markets", {"market_ids": []}), ("post", f"{url}/login", {"phone": "01711111111", "password": "x" * 12})]
    for method, path, json in calls:
        assert cl.request(method, path, json=json).status_code == 401, path
        assert cl.request(method, path, json=json, headers=trade["h_admin"]).status_code == 403, path
        if path.startswith(url):
            assert cl.request(method, path, json=json, headers=trade["h_b"]).status_code == 404, path
    assert cl.get("/trade/dealers", headers=trade["h_b"]).json() == []
    assert cl.post("/trade/dealers", headers=trade["h_a"], json={"code": "  ", "name": "x"}).status_code == 422


def test_upload_of_100_dealers_twice_gives_100_dealers(trade, eng):
    cl, h = trade["client"], trade["h_a"]
    csv = "dealer_code,name,area,phone\n" + "".join(f"D{i:03d},Dealer {i},Area {i},017{i:08d}\n" for i in range(100))
    up = cl.post("/uploads", headers=h, data={"kind": "dealers"}, files={"file": ("dealers.csv", csv.encode())}).json()
    assert up["report"]["rows_valid"] == 100 and up["report"]["issues"] == []
    for _ in range(2):
        with eng.begin() as c:
            df, rep = uploads.read_csv(csv.encode(), "dealers")
            assert uploads.load("dealers", uploads.validate("dealers", df, rep, c, trade["a"]), c, trade["a"]) == {"rows_written": 100}
    rows = cl.get("/trade/dealers", headers=h).json()
    assert len(rows) == 100 and rows[7]["code"] == "D007" and rows[7]["phone"] == "+8801700000007"


def test_demo_seeder_is_simulated_and_a_second_run_changes_nothing(trade, eng):
    from simulator.erp import trade as seeder
    tag = secrets.token_hex(3)
    with eng.connect() as c, c.begin() as t:
        c.execute(text("""insert into admin_units (id, level, name, is_base_unit, stats, geom_tag)
                          values (:u, 'upazila', :u, false, '{}', 'simulated')"""), {"u": f"u-{tag}"})
        for i in (1, 2):
            c.execute(text("""insert into shops (company_id, source, ext_id, name, union_or_ward_id, upazila_id, h3, gps_imputed, attrs, source_tag)
                              values (:c, 'upload', :e, 'Shop', :u, :u, 'h', false, '{}', 'simulated')"""), {"c": trade["a"], "e": f"{tag}-{i}", "u": f"u-{tag}"})
        assert seeder.seed(c, trade["a"]) == {"dealers": 1, "liftings": 0, "cash": 0}
        assert seeder.seed(c, trade["a"]) == {"dealers": 0, "liftings": 0, "cash": 0}
        assert c.execute(text("select area, source_tag from dealers where company_id = :c"), {"c": trade["a"]}).all() == [(f"u-{tag}", "simulated")]
        t.rollback()
