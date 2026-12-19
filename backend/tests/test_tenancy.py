"""Phase 3: company A can never read or change company B's rows (hard rule 6)."""
from sqlalchemy import text


def _product(cl, h, sku):
    r = cl.post("/products", headers=h, json={"sku": sku, "name": f"Product {sku}", "mrp": 100, "ptr": 85})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_products_are_isolated(world):
    cl, ha, hb = world["client"], world["h_a"], world["h_b"]
    pa = _product(cl, ha, "A-1")
    _product(cl, hb, "A-1")  # same SKU in another company is fine
    assert [p["sku"] for p in cl.get("/products", headers=hb).json()] == ["A-1"]
    assert all(p["id"] != pa for p in cl.get("/products", headers=hb).json())
    assert cl.get(f"/products/{pa}", headers=hb).status_code == 404
    assert cl.put(f"/products/{pa}", headers=hb, json={"sku": "A-1", "name": "hijack"}).status_code == 404
    assert cl.delete(f"/products/{pa}", headers=hb).status_code == 404
    assert cl.get(f"/products/{pa}", headers=ha).json()["name"] == "Product A-1"


def test_company_param_cannot_cross_tenants(world):
    cl = world["client"]
    for path in ("/products", "/company", "/uploads", "/jobs", "/costs"):
        assert cl.get(path, headers=world["h_b"], params={"company_id": str(world["a"])}).status_code == 403, path
    # NFR-02: platform admins cannot read company business data either
    for path in ("/products", "/company", "/uploads", "/jobs", "/costs"):
        assert cl.get(path, headers=world["h_admin"], params={"company_id": str(world["a"])}).status_code == 403, path


def test_uploads_and_jobs_are_isolated(world):
    cl, ha, hb = world["client"], world["h_a"], world["h_b"]
    up = cl.post("/uploads", headers=ha, data={"kind": "products"},
                 files={"file": ("p.csv", b"sku,name\nISO-1,Iso\n", "text/csv")}).json()
    job = cl.post(f"/uploads/{up['upload_id']}/confirm", headers=ha).json()["job_id"]
    assert cl.get(f"/uploads/{up['upload_id']}", headers=hb).status_code == 404
    assert cl.post(f"/uploads/{up['upload_id']}/confirm", headers=hb).status_code == 404
    assert cl.get(f"/jobs/{job}", headers=hb).status_code == 404
    assert all(j["id"] != job for j in cl.get("/jobs", headers=hb).json())
    assert cl.get(f"/jobs/{job}", headers=ha).status_code == 200


def test_cost_overrides_are_isolated(world):
    cl = world["client"]
    key = "field.salesman_monthly_cost"
    r = cl.put(f"/admin/costs/{key}", headers=world["h_admin"], params={"company_id": str(world["a"])},
               json={"value": 41000, "source": "Company A payroll", "tag": "real"})
    assert r.status_code == 200, r.text
    a = {i["key"]: i for i in cl.get("/costs", headers=world["h_a"]).json()["items"]}[key]
    b = {i["key"]: i for i in cl.get("/costs", headers=world["h_b"]).json()["items"]}[key]
    assert float(a["value"]) == 41000 and a["company_override"] and a["tag"] == "real"
    assert float(b["value"]) == 36000 and not b["company_override"]


def test_delete_my_data_touches_only_my_company(world, eng):
    cl = world["client"]
    _product(cl, world["h_a"], "DEL-1")
    with eng.connect() as c:
        before_b = c.execute(text("select count(*) from products where company_id = :b"), {"b": world["b"]}).scalar()
    r = cl.delete("/company/data", headers=world["h_a"])
    assert r.status_code == 200 and r.json()["deleted"]["products"] >= 1
    with eng.connect() as c:
        n = {t: c.execute(text(f"select count(*) from {t} where company_id = :a"), {"a": world["a"]}).scalar()
             for t in ("products", "uploads", "jobs", "cost_items", "shops", "sales_weekly")}
        after_b = c.execute(text("select count(*) from products where company_id = :b"), {"b": world["b"]}).scalar()
    assert not any(n.values()), n
    assert after_b == before_b >= 1
