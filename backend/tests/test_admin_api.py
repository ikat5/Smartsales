"""Admin console: admins manage companies and users; company users cannot; the simulated demo is hidden."""
import secrets

from sqlalchemy import text


def test_admin_endpoints_are_admin_only(world):
    cl = world["client"]
    for path in ("/admin/overview", f"/admin/companies/{world['a']}"):
        assert cl.get(path, headers=world["h_a"]).status_code == 403
        assert cl.get(path, headers=world["h_admin"]).status_code == 200
    assert cl.post(f"/admin/companies/{world['a']}/users", headers=world["h_a"],
                   json={"email": "x@y.zz", "password": "x" * 12}).status_code == 403


def test_simulated_companies_are_hidden_from_admin(world, eng):
    cl, h = world["client"], world["h_admin"]
    with eng.connect() as c:
        sim = {str(r[0]) for r in c.execute(text("select id from companies where coalesce((profile->>'simulated')::boolean, false)"))}
    listed = {c["id"] for c in cl.get("/admin/companies", headers=h).json()}
    over = {c["id"] for c in cl.get("/admin/overview", headers=h).json()["companies"]}
    assert {str(world["a"]), str(world["b"])} <= listed and {str(world["a"])} <= over
    assert not (sim & listed) and not (sim & over)
    for s in sim:
        assert cl.get(f"/admin/companies/{s}", headers=h).status_code == 404


def test_add_reset_and_remove_a_company_user(world):
    cl, h, cid = world["client"], world["h_admin"], world["a"]
    email, pw = f"new-{secrets.token_hex(3)}@test.local", secrets.token_urlsafe(12)
    r = cl.post(f"/admin/companies/{cid}/users", headers=h, json={"email": email, "password": pw})
    assert r.status_code == 201, r.text
    uid = r.json()["user_id"]
    assert cl.post(f"/admin/companies/{cid}/users", headers=h, json={"email": email, "password": pw}).status_code == 409
    assert cl.post(f"/admin/companies/{cid}/users", headers=h, json={"email": "short@test.local", "password": "abc"}).status_code == 422
    tok = cl.post("/auth/login", json={"email": email, "password": pw}).json()["access_token"]
    me = cl.get("/auth/me", headers={"Authorization": f"Bearer {tok}"}).json()
    assert me["role"] == "company_user" and me["company_id"] == str(cid)
    pw2 = secrets.token_urlsafe(12)
    assert cl.post(f"/admin/users/{uid}/password", headers=h, json={"password": pw2}).status_code == 200
    assert cl.post("/auth/login", json={"email": email, "password": pw}).status_code == 401
    assert cl.post("/auth/login", json={"email": email, "password": pw2}).status_code == 200
    assert cl.delete(f"/admin/users/{uid}", headers=h).status_code == 204
    assert cl.get("/company", headers={"Authorization": f"Bearer {tok}"}).status_code == 401
    assert cl.delete(f"/admin/users/{world['admin_id']}", headers=h).status_code == 404   # admins cannot be removed here


def test_admin_deletes_one_company_data_only(world, eng):
    cl, h = world["client"], world["h_admin"]
    with eng.begin() as c:
        for k in ("a", "b"):
            c.execute(text("insert into products (company_id, sku, name, attrs, source_tag) values (:c, 'SKU-T', 'T', '{}', 'real')"), {"c": world[k]})
    r = cl.delete(f"/admin/companies/{world['a']}/data", headers=h)
    assert r.status_code == 200 and r.json()["deleted"]["products"] == 1
    with eng.connect() as c:
        n = lambda k: c.execute(text("select count(*) from products where company_id = :c"), {"c": world[k]}).scalar()  # noqa: E731
        assert n("a") == 0 and n("b") == 1


def test_admin_deletes_a_whole_company(world, eng):
    cl, h = world["client"], world["h_admin"]
    r = cl.post("/admin/companies", headers=h, json={"slug": f"gone-{secrets.token_hex(3)}", "name": "Gone Ltd",
                                                     "user_email": f"gone-{secrets.token_hex(3)}@test.local", "user_password": secrets.token_urlsafe(12)})
    assert r.status_code == 201, r.text
    cid = r.json()["company_id"]
    assert cl.delete(f"/admin/companies/{cid}", headers=world["h_a"]).status_code == 403
    assert cl.delete(f"/admin/companies/{cid}", headers=h).status_code == 204
    with eng.connect() as c:
        assert c.execute(text("select count(*) from users where company_id = :c"), {"c": cid}).scalar() == 0
    assert cl.get(f"/admin/companies/{cid}", headers=h).status_code == 404
