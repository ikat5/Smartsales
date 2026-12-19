"""Phase 3: auth (JWT, roles, demo login)."""
from datetime import datetime, timedelta, timezone

import jwt

from app.config import get_settings
from app.security import hash_password, verify_password


def test_password_hash_roundtrip():
    h = hash_password("correct horse battery")
    assert h.startswith("scrypt$") and "correct" not in h
    assert verify_password("correct horse battery", h)
    assert not verify_password("wrong horse battery", h)
    assert not verify_password("anything", "!")  # unusable hash (demo user)
    assert hash_password("same") != hash_password("same")  # salted


def test_login_and_me(world):
    cl = world["client"]
    assert cl.post("/auth/login", json={"email": world["a_email"], "password": "wrong-password"}).status_code == 401
    assert cl.post("/auth/login", json={"email": "nobody@test.local", "password": world["pw"]}).status_code == 401
    r = cl.post("/auth/login", json={"email": world["a_email"].upper(), "password": world["pw"]})  # email case-insensitive
    assert r.status_code == 200 and r.json()["role"] == "company_user"
    me = cl.get("/auth/me", headers=world["h_a"]).json()
    assert me["company_id"] == str(world["a"]) and me["role"] == "company_user"


def test_protected_routes_need_a_valid_token(world):
    cl = world["client"]
    assert cl.get("/products").status_code == 401
    assert cl.get("/products", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401
    sub = cl.get("/auth/me", headers=world["h_a"]).json()["user_id"]
    now = datetime.now(timezone.utc)
    expired = jwt.encode({"sub": sub, "exp": now - timedelta(minutes=1)}, get_settings().jwt_secret, algorithm="HS256")
    forged = jwt.encode({"sub": sub, "exp": now + timedelta(hours=1)}, "x" * 40, algorithm="HS256")
    for tok in (expired, forged):
        assert cl.get("/products", headers={"Authorization": f"Bearer {tok}"}).status_code == 401
    assert cl.get("/health").status_code == 200  # public


def test_admin_routes_are_admin_only(world):
    cl = world["client"]
    assert cl.get("/admin/companies", headers=world["h_a"]).status_code == 403
    assert cl.put("/admin/costs/field.salesman_monthly_cost", headers=world["h_a"],
                  json={"value": 1, "source": "nope", "tag": "real"}).status_code == 403
    assert cl.get("/admin/companies", headers=world["h_admin"]).status_code == 200
    assert cl.get("/products", headers=world["h_admin"]).status_code == 403  # NFR-02: admin cannot access company data


def test_demo_login_reads_demo_but_cannot_write(world):
    cl = world["client"]
    r = cl.post("/auth/demo")
    assert r.status_code == 200 and r.json()["company_slug"] == "demo"
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    co = cl.get("/company", headers=h).json()
    assert co["slug"] == "demo" and co["source_tag"] == "simulated"
    assert len(cl.get("/products", headers=h).json()) == 12
    assert cl.post("/products", headers=h, json={"sku": "X", "name": "X"}).status_code == 403
    assert cl.delete("/company/data", headers=h).status_code == 403
    assert cl.put("/company/profile", headers=h, json={"factory_city": "Sylhet"}).status_code == 403
