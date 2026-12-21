"""F2: roles (production, dealer, sr), phone login normalisation, role matrix, and NFR-02 admin restriction."""
import secrets
from uuid import uuid4

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app as main_app
from app.security import (
    CompanyCtx,
    Principal,
    assert_own_dealer,
    assert_own_sr,
    company_for,
    current_user,
    normalize_phone,
    parse_login_identifier,
    require_admin,
    require_role,
    validate_user_input,
)

CO_A = uuid4()
CO_B = uuid4()


def _principal(role: str, *, cid=CO_A, sid=None, did=None) -> Principal:
    return Principal(
        user_id=uuid4(),
        email=f"{role}@test.local" if role in ("admin", "company_user", "production") else None,
        phone="+8801712345678" if role in ("dealer", "sr") else None,
        role=role,
        company_id=None if role == "admin" else cid,
        company_slug=None if role == "admin" else "co-a",
        salesman_id=sid,
        dealer_id=did,
    )


# ---------- Unit tests: phone normalisation & login identifier (no DB) ----------

@pytest.mark.parametrize("raw,expected", [
    ("01712345678", "+8801712345678"),
    ("+8801712345678", "+8801712345678"),
    ("8801712345678", "+8801712345678"),
    ("008801712345678", "+8801712345678"),
    (" 01712-345-678 ", "+8801712345678"),
    ("+880 1712 345678", "+8801712345678"),
    ("(+880) 1911.223344", "+8801911223344"),
])
def test_normalize_phone_unifies_bd_formats(raw, expected):
    assert normalize_phone(raw) == expected


@pytest.mark.parametrize("bad", ["", "   ", "12345", "0171234567", "017123456789", "02712345678", "not-a-phone", "+14155551234"])
def test_normalize_phone_rejects_invalid(bad):
    with pytest.raises(ValueError):
        normalize_phone(bad)


def test_parse_login_identifier_handles_email_and_phone():
    assert parse_login_identifier("  User@Example.COM ") == ("email", "user@example.com")
    assert parse_login_identifier("01712345678") == ("phone", "+8801712345678")
    assert parse_login_identifier("+8801712345678") == ("phone", "+8801712345678")
    assert parse_login_identifier("01712345678") == parse_login_identifier("+8801712345678")
    with pytest.raises(ValueError):
        parse_login_identifier("   ")


# ---------- Unit tests: user creation validation (no DB) ----------

def test_validate_user_input_accepts_each_valid_role():
    pw = "strong-password-123"
    assert validate_user_input("Admin@Test.Local", None, pw, "admin", None) == ("admin@test.local", None)
    assert validate_user_input("mgr@test.local", None, pw, "company_user", CO_A) == ("mgr@test.local", None)
    assert validate_user_input("prod@test.local", "01711111111", pw, "production", CO_A) == ("prod@test.local", "+8801711111111")
    assert validate_user_input(None, "01722222222", pw, "dealer", CO_A, dealer_id=5) == (None, "+8801722222222")
    assert validate_user_input(None, "01733333333", pw, "sr", CO_A, salesman_id=9) == (None, "+8801733333333")


@pytest.mark.parametrize("kwargs,match", [
    (dict(email=None, phone=None, role="company_user", company_id=CO_A), "email or mobile"),
    (dict(email="bad-email", phone=None, role="company_user", company_id=CO_A), "email"),
    (dict(email="a@b.co", phone=None, role="unknown", company_id=CO_A), "role"),
    (dict(email="a@b.co", phone=None, role="company_user", company_id=None), "company"),
    (dict(email="a@b.co", phone=None, role="admin", company_id=CO_A), "company"),
    (dict(email=None, phone="01712345678", role="sr", company_id=CO_A, salesman_id=None), "salesman"),
    (dict(email=None, phone="01712345678", role="dealer", company_id=CO_A, dealer_id=None), "dealer"),
    (dict(email=None, phone="01712345678", role="sr", company_id=CO_A, salesman_id=1, dealer_id=2), "dealer"),
    (dict(email=None, phone="01712345678", role="dealer", company_id=CO_A, salesman_id=1, dealer_id=2), "salesman"),
    (dict(email="p@b.co", phone=None, role="production", company_id=CO_A, salesman_id=1), "salesman"),
    (dict(email="p@b.co", phone=None, role="company_user", company_id=CO_A, dealer_id=2), "dealer"),
])
def test_validate_user_input_rejects_invalid_combinations(kwargs, match):
    with pytest.raises(ValueError, match=match):
        validate_user_input(password="strong-password-123", **kwargs)


def test_validate_user_input_rejects_short_password():
    with pytest.raises(ValueError, match="10"):
        validate_user_input("a@b.co", None, "short", "company_user", CO_A)


# ---------- Unit tests: role matrix & scoping (no DB) ----------

def _matrix_app() -> FastAPI:
    a = FastAPI()

    @a.get("/g/admin")
    def _adm(_: Principal = Depends(require_admin)):
        return {"ok": True}

    @a.get("/g/company")
    def _co(c: CompanyCtx = Depends(company_for("company_user"))):
        return {"cid": str(c.id)}

    @a.get("/g/production")
    def _prod(c: CompanyCtx = Depends(company_for("company_user", "production"))):
        return {"cid": str(c.id)}

    @a.get("/g/dealer/{did}")
    def _dlr(did: int, c: CompanyCtx = Depends(company_for("company_user", "dealer"))):
        assert_own_dealer(c.principal, did)
        return {"dealer_id": did}

    @a.get("/g/sr/{sid}")
    def _sr(sid: int, c: CompanyCtx = Depends(company_for("company_user", "sr"))):
        assert_own_sr(c.principal, sid)
        return {"salesman_id": sid}

    @a.get("/g/role-only")
    def _ro(p: Principal = Depends(require_role("production"))):
        return {"role": p.role}

    return a


ROLE_MATRIX = [
    ("admin", "/g/admin", 200),
    ("admin", "/g/company", 403),
    ("admin", "/g/production", 403),
    ("admin", "/g/dealer/10", 403),
    ("admin", "/g/sr/20", 403),
    ("company_user", "/g/admin", 403),
    ("company_user", "/g/company", 200),
    ("company_user", "/g/production", 200),
    ("company_user", "/g/dealer/10", 200),
    ("company_user", "/g/sr/20", 200),
    ("production", "/g/admin", 403),
    ("production", "/g/company", 403),
    ("production", "/g/production", 200),
    ("production", "/g/dealer/10", 403),
    ("production", "/g/sr/20", 403),
    ("dealer", "/g/admin", 403),
    ("dealer", "/g/company", 403),
    ("dealer", "/g/production", 403),
    ("dealer", "/g/dealer/10", 200),
    ("dealer", "/g/dealer/99", 403),   # dealer X cannot see dealer Y
    ("dealer", "/g/sr/20", 403),
    ("sr", "/g/admin", 403),
    ("sr", "/g/company", 403),
    ("sr", "/g/production", 403),
    ("sr", "/g/dealer/10", 403),
    ("sr", "/g/sr/20", 200),
    ("sr", "/g/sr/99", 403),           # SR X cannot see SR Y
]


@pytest.mark.parametrize("role,path,expected", ROLE_MATRIX)
def test_role_matrix_unit(role, path, expected):
    a = _matrix_app()
    p = _principal(role, sid=20 if role == "sr" else None, did=10 if role == "dealer" else None)
    a.dependency_overrides[current_user] = lambda: p
    assert TestClient(a).get(path).status_code == expected


def test_role_endpoints_require_auth_and_reject_cross_tenant():
    a = _matrix_app()
    assert TestClient(a).get("/g/production").status_code == 401
    a.dependency_overrides[current_user] = lambda: _principal("production", cid=CO_A)
    assert TestClient(a).get("/g/production", params={"company_id": str(CO_B)}).status_code == 403
    # an unlinked sr or dealer principal is refused even on its own route
    a.dependency_overrides[current_user] = lambda: _principal("sr", cid=CO_A, sid=None)
    assert TestClient(a).get("/g/sr/20").status_code == 403
    a.dependency_overrides[current_user] = lambda: _principal("dealer", cid=CO_A, did=None)
    assert TestClient(a).get("/g/dealer/10").status_code == 403


COMPANY_BUSINESS_GETS = [
    "/company",
    "/company/sales-history",
    "/company/shop-sales",
    "/products",
    "/uploads",
    "/jobs",
    "/costs",
    "/vendors",
    "/vendor-quotes",
    "/engines",
    "/engines/runs",
    "/engines/forecast",
    "/engines/distribution",
    "/engines/targets",
    "/engines/routes",
    "/engines/inventory",
]


@pytest.mark.parametrize("role", ["admin", "production", "dealer", "sr"])
@pytest.mark.parametrize("path", COMPANY_BUSINESS_GETS)
def test_non_management_roles_get_403_on_company_business_routers(role, path):
    p = _principal(role, sid=20 if role == "sr" else None, did=10 if role == "dealer" else None)
    main_app.dependency_overrides[current_user] = lambda: p
    try:
        r = TestClient(main_app).get(path, params={"company_id": str(CO_A)})
        assert r.status_code == 403, f"{role} on {path} -> {r.status_code} {r.text}"
    finally:
        main_app.dependency_overrides.clear()


def test_admin_gets_403_on_company_write_endpoints_and_me_returns_erp_fields():
    cl = TestClient(main_app)
    main_app.dependency_overrides[current_user] = lambda: _principal("admin")
    try:
        assert cl.put("/company/profile", json={"factory_city": "Sylhet"}).status_code == 403
        assert cl.post("/products", json={"sku": "X", "name": "X"}).status_code == 403
        assert cl.delete("/company/data").status_code == 403
        assert cl.post("/engines/forecast/run").status_code == 403
    finally:
        main_app.dependency_overrides.clear()

    sr_p = _principal("sr", sid=42)
    main_app.dependency_overrides[current_user] = lambda: sr_p
    try:
        me = cl.get("/auth/me").json()
        assert me["role"] == "sr" and me["phone"] == "+8801712345678" and me["salesman_id"] == 42 and me["dealer_id"] is None
    finally:
        main_app.dependency_overrides.clear()


def test_login_schema_and_guard_factory_validation():
    cl = TestClient(main_app)
    assert cl.post("/auth/login", json={"password": "x" * 12}).status_code == 422
    assert cl.post("/auth/login", json={"identifier": "   ", "password": "x" * 12}).status_code == 422
    with pytest.raises(ValueError):
        require_role("bogus")
    with pytest.raises(ValueError):
        company_for("admin")


# ---------- Integration tests (require DATABASE_URL) ----------

def test_admin_blocked_from_company_data_but_keeps_metadata(world):
    cl, ha = world["client"], world["h_admin"]
    assert cl.get("/admin/overview", headers=ha).status_code == 200
    assert cl.get(f"/admin/companies/{world['a']}", headers=ha).status_code == 200
    for path in ("/company", "/products", "/uploads", "/jobs", "/costs", "/vendors", "/vendor-quotes", "/engines"):
        r = cl.get(path, headers=ha, params={"company_id": str(world["a"])})
        assert r.status_code == 403, f"admin on {path}: {r.status_code}"


def test_admin_creates_erp_role_users_and_phone_login_works(world, eng):
    cl, ha, cid_a, cid_b = world["client"], world["h_admin"], world["a"], world["b"]
    tag = secrets.token_hex(3)
    pw = secrets.token_urlsafe(12)
    with eng.begin() as c:
        sm_a = c.execute(text("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                                 values (:c, :e, 'Hasan SR', :p, '{}', 'simulated') returning id"""),
                         {"c": cid_a, "e": f"SR-{tag}", "p": f"+8801711{tag[:6]}"}).scalar()
        dl_a = c.execute(text("insert into dealers (company_id, code, name, source_tag) values (:c, :e, 'Rahman Dealer', 'real') returning id"),
                         {"c": cid_a, "e": f"DL-{tag}"}).scalar()
        sm_b = c.execute(text("""insert into salesmen (company_id, ext_id, name, attrs, source_tag)
                                 values (:c, :e, 'Other SR', '{}', 'simulated') returning id"""),
                         {"c": cid_b, "e": f"SRB-{tag}"}).scalar()

    sr_local = f"017{secrets.randbelow(90000000) + 10000000}"
    dl_local = f"018{secrets.randbelow(90000000) + 10000000}"
    prod_email = f"prod-{tag}@test.local"

    # Reject missing link or cross-company link
    assert cl.post(f"/admin/companies/{cid_a}/users", headers=ha,
                   json={"phone": sr_local, "password": pw, "role": "sr"}).status_code == 422
    assert cl.post(f"/admin/companies/{cid_a}/users", headers=ha,
                   json={"phone": dl_local, "password": pw, "role": "dealer"}).status_code == 422
    assert cl.post(f"/admin/companies/{cid_a}/users", headers=ha,
                   json={"phone": sr_local, "password": pw, "role": "sr", "salesman_id": sm_b}).status_code == 422

    # Admin metadata returns salesmen and dealers for pickers
    detail = cl.get(f"/admin/companies/{cid_a}", headers=ha).json()
    assert any(s["id"] == sm_a for s in detail["salesmen"])
    assert any(d["id"] == dl_a for d in detail["dealers"])

    # Create SR (phone only), Dealer (phone only), Production (email)
    r_sr = cl.post(f"/admin/companies/{cid_a}/users", headers=ha,
                   json={"phone": sr_local, "password": pw, "role": "sr", "salesman_id": sm_a})
    assert r_sr.status_code == 201, r_sr.text
    r_dl = cl.post(f"/admin/companies/{cid_a}/users", headers=ha,
                   json={"phone": dl_local, "password": pw, "role": "dealer", "dealer_id": dl_a})
    assert r_dl.status_code == 201, r_dl.text
    r_pr = cl.post(f"/admin/companies/{cid_a}/users", headers=ha,
                   json={"email": prod_email, "password": pw, "role": "production"})
    assert r_pr.status_code == 201, r_pr.text

    # Duplicate phone in different format is 409
    assert cl.post(f"/admin/companies/{cid_a}/users", headers=ha,
                   json={"phone": "+88" + sr_local, "password": pw, "role": "sr", "salesman_id": sm_a}).status_code == 409

    # Phone login resolves both 017... and +88017... to the same user
    l1 = cl.post("/auth/login", json={"identifier": sr_local, "password": pw})
    l2 = cl.post("/auth/login", json={"email": "+88" + sr_local, "password": pw})
    assert l1.status_code == 200 and l2.status_code == 200
    me_sr = cl.get("/auth/me", headers={"Authorization": f"Bearer {l1.json()['access_token']}"}).json()
    me_sr2 = cl.get("/auth/me", headers={"Authorization": f"Bearer {l2.json()['access_token']}"}).json()
    assert me_sr["user_id"] == me_sr2["user_id"]
    assert me_sr["role"] == "sr" and me_sr["salesman_id"] == sm_a and me_sr["phone"] == "+88" + sr_local

    # SR, dealer, production cannot access company management or admin endpoints
    for tok in (l1.json()["access_token"],
                cl.post("/auth/login", json={"identifier": dl_local, "password": pw}).json()["access_token"],
                cl.post("/auth/login", json={"identifier": prod_email, "password": pw}).json()["access_token"]):
        h = {"Authorization": f"Bearer {tok}"}
        assert cl.get("/company", headers=h).status_code == 403
        assert cl.get("/products", headers=h).status_code == 403
        assert cl.get("/admin/overview", headers=h).status_code == 403

    # Admin can reset password and remove these new role users too
    for uid in (r_sr.json()["user_id"], r_dl.json()["user_id"], r_pr.json()["user_id"]):
        assert cl.post(f"/admin/users/{uid}/password", headers=ha, json={"password": secrets.token_urlsafe(12)}).status_code == 200
        assert cl.delete(f"/admin/users/{uid}", headers=ha).status_code == 204
