"""Sign-in: email or mobile number + password, or the one-click demo login (company `demo`, read-only)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, model_validator
from sqlalchemy import text

from app.db import get_engine
from app.ratelimit import Limit
from app.security import (
    DEMO_SLUG,
    DEVICE_ROLES,
    DEVICE_TOKEN_HOURS,
    TOKEN_HOURS,
    Principal,
    current_user,
    hash_password,
    issue_token,
    parse_login_identifier,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])
LOGIN_FAILURES = Limit(10, 15 * 60)
DEMO_EMAIL = "demo@sylhet-smartsales.local"
_DUMMY_HASH = hash_password("timing-equaliser")  # verify against this when the identifier is unknown


class Login(BaseModel):
    identifier: str | None = None
    email: str | None = None  # backwards-compatible alias: accepts email or mobile number
    password: str
    device: bool = False  # the phone app asks for a longer sign-in; office roles never get one

    @model_validator(mode="after")
    def _has_identifier(self):
        raw = self.identifier if self.identifier is not None else self.email
        if not raw or not raw.strip():
            raise ValueError("Enter an email or mobile number.")
        self.identifier = raw.strip()
        return self


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    company_slug: str | None


class Me(BaseModel):
    user_id: str
    email: str | None
    phone: str | None = None
    role: str
    company_id: str | None
    company_slug: str | None
    salesman_id: int | None = None
    dealer_id: int | None = None
    shop_id: int | None = None


@router.post("/login", response_model=Token)
def login(body: Login):
    try:
        kind, value = parse_login_identifier(body.identifier or "")
    except ValueError:
        kind, value = None, None
    if kind is not None and LOGIN_FAILURES.full(value):
        raise HTTPException(429, "Too many wrong passwords. Wait 15 minutes and try again.")
    u = None
    if kind is not None:
        col = "email" if kind == "email" else "phone"
        with get_engine().connect() as c:
            u = c.execute(text(f"""select u.id, u.password_hash, u.role, co.slug from users u
                                   left join companies co on co.id = u.company_id where u.{col} = :v"""),
                          {"v": value}).first()
    if not verify_password(body.password, u.password_hash if u else _DUMMY_HASH) or u is None:
        if kind is not None:
            LOGIN_FAILURES.add(value)
        raise HTTPException(401, "Wrong email or password (check your email or mobile number).")
    LOGIN_FAILURES.clear(value)
    with get_engine().begin() as c:
        c.execute(text("update users set last_login_at = now() where id = :u"), {"u": u.id})
    hours = DEVICE_TOKEN_HOURS if body.device and u.role in DEVICE_ROLES else TOKEN_HOURS
    return Token(access_token=issue_token(u.id, u.role, hours), role=u.role, company_slug=u.slug)


@router.post("/demo", response_model=Token)
def demo_login():
    """Token for the shared demo user. It has no password and can only read company `demo`."""
    with get_engine().begin() as c:
        cid = c.execute(text("select id from companies where slug = :s"), {"s": DEMO_SLUG}).scalar()
        if cid is None:
            raise HTTPException(503, "The demo company is not loaded yet (run python -m simulator.run).")
        uid = c.execute(text("""insert into users (id, company_id, email, password_hash, role)
                                values (gen_random_uuid(), :cid, :e, '!', 'company_user')
                                on conflict (email) do update set company_id = excluded.company_id returning id"""),
                        {"cid": cid, "e": DEMO_EMAIL}).scalar()
    return Token(access_token=issue_token(uid, "company_user"), role="company_user", company_slug=DEMO_SLUG)


@router.get("/me", response_model=Me)
def me(p: Principal = Depends(current_user)):
    return Me(user_id=str(p.user_id), email=p.email, phone=p.phone, role=p.role,
              company_id=str(p.company_id) if p.company_id else None, company_slug=p.company_slug,
              salesman_id=p.salesman_id, dealer_id=p.dealer_id, shop_id=p.shop_id)
