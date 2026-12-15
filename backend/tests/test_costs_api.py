"""Phase 3: cost and vendor-quote endpoints; only admins edit costs."""
from sqlalchemy import text

KEY = "courier.redx.extra_kg"  # a quote_needed seed


def _cost(cl, h, key, **params):
    return {i["key"]: i for i in cl.get("/costs", headers=h, params=params).json()["items"]}[key]


def test_costs_list_has_tags_and_quote_needed(world):
    body = world["client"].get("/costs", headers=world["h_a"]).json()
    assert len(body["items"]) >= 30 and all(i["tag"] and i["unit"] and i["source"] for i in body["items"])
    assert KEY in body["quote_needed"]


def test_vendors_listed(world):
    v = world["client"].get("/vendors", headers=world["h_a"]).json()["vendors"]
    assert any(x["name"] == "Nuport" for x in v)


def test_vendor_quote_replaces_cost_for_one_company(world):
    cl, h = world["client"], world["h_admin"]
    body = {"vendor": "RedX", "cost_key": KEY, "value": 22, "unit": "BDT/kg", "quoted_on": "2026-12-10",
            "company_id": str(world["b"])}
    assert cl.post("/admin/vendor-quotes", headers=world["h_b"], json=body).status_code == 403
    assert cl.post("/admin/vendor-quotes", headers=h, json={**body, "unit": "BDT/parcel"}).status_code == 422
    assert cl.post("/admin/vendor-quotes", headers=h, json={**body, "cost_key": "no.such.key"}).status_code == 404
    r = cl.post("/admin/vendor-quotes", headers=h, json=body)
    assert r.status_code == 201, r.text
    b = _cost(cl, world["h_b"], KEY)
    assert float(b["value"]) == 22 and b["tag"] == "real" and b["source"].startswith("Vendor quote: RedX")
    assert _cost(cl, world["h_a"], KEY)["tag"] == "quote_needed"  # other companies keep the seed
    assert any(q["cost_key"] == KEY for q in cl.get("/vendor-quotes", headers=world["h_b"]).json())
    assert not any(q["cost_key"] == KEY and q["company_id"] for q in
                   cl.get("/vendor-quotes", headers=world["h_a"]).json())


def test_admin_edits_platform_seed_and_validates(world, eng):
    cl, h, key = world["client"], world["h_admin"], "field.supervisor_monthly_cost"
    with eng.connect() as c:
        orig = c.execute(text("select * from cost_items where company_id is null and key = :k"), {"k": key}).mappings().one()
    try:
        assert cl.put(f"/admin/costs/{key}", headers=h, json={"value": 1, "source": "test", "tag": "guess"}).status_code == 422
        assert cl.put(f"/admin/costs/{key}", headers=h, json={"value": None, "source": "test", "tag": "estimated"}).status_code == 422
        assert cl.put("/admin/costs/no.such.key", headers=h, json={"value": 1, "source": "test", "tag": "real"}).status_code == 404
        r = cl.put(f"/admin/costs/{key}", headers=h, json={"value": 65000, "source": "HR survey", "tag": "estimated"})
        assert r.status_code == 200, r.text
        assert float(r.json()["value"]) == 65000 and r.json()["source"].startswith("Admin edit")
        assert float(_cost(cl, world["h_a"], key)["value"]) == 65000  # platform edit reaches every company
    finally:
        with eng.begin() as c:
            c.execute(text("""update cost_items set value=:value, value_min=:value_min, value_max=:value_max,
                              unit=:unit, source=:source, as_of=:as_of, tag=:tag, notes=:notes
                              where company_id is null and key=:key"""), dict(orig))
