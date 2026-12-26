"""Auth and tenancy: scrypt password hashes, HS256 JWTs, role guards, and company scoping.

Tenancy rule: a company route gets its company id only from `company` / `writable_company` / `company_for` below.
Every company role is pinned to its own company; platform admins get 403 on company business endpoints (NFR-02).
"""
import base64
import hashlib
import hmac
import os
import re
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text

from app.config import get_settings
from app.db import get_engine

STAFF_ROLES = ("company_user", "production", "dealer", "sr")  # logins that management creates
COMPANY_ROLES = STAFF_ROLES + ("shop",)  # a shop owner signs up on /join
ROLES = ("admin",) + COMPANY_ROLES
DEMO_SLUG = "demo"
TOKEN_HOURS = 8
DEVICE_TOKEN_HOURS = 24 * 30  # the phone app: a sign-in must not run out in the middle of a working day
DEVICE_ROLES = ("sr", "dealer", "shop")
MIN_PASSWORD = 10
_SCRYPT = dict(n=2**14, r=8, p=1)
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_BD_PHONE_RE = re.compile(r"^\+8801\d{9}$")
# shortcut: role/company lookups are cached in-process for this many seconds (a Neon round trip from the laptop
# costs 0.3-0.7 s per request). A changed or deleted user takes effect within this window; clear_auth_cache()
# drops it at once in this process. Use 0 to look up on every request.
AUTH_CACHE_SECONDS = float(os.environ.get("AUTH_CACHE_SECONDS", "30"))
_AUTH_CACHE: dict = {}


def clear_auth_cache() -> None:
    _AUTH_CACHE.clear()


def _cached(key, load):
    hit = _AUTH_CACHE.get(key)
    if hit and time.monotonic() - hit[0] < AUTH_CACHE_SECONDS:
        return hit[1]
    value = load()
    _AUTH_CACHE[key] = (time.monotonic(), value)
    return value


def normalize_phone(raw: str) -> str:
    """Normalise Bangladesh mobile numbers (017..., 88017..., 0088017..., +88017...) to +8801XXXXXXXXX."""
    s = re.sub(r"[\s\-\(\)\.]+", "", raw.strip())
    if s.startswith("00"):
        s = "+" + s[2:]
    if re.fullmatch(r"01\d{9}", s):
        s = "+88" + s
    elif re.fullmatch(r"8801\d{9}", s):
        s = "+" + s
    if not _BD_PHONE_RE.fullmatch(s):
        raise ValueError("Enter a valid Bangladesh mobile number (e.g. 01712345678 or +8801712345678).")
    return s


def parse_login_identifier(raw: str) -> tuple[Literal["email", "phone"], str]:
    """Classify and normalise a login identifier as either an email or a Bangladesh mobile number."""
    s = raw.strip()
    if not s:
        raise ValueError("Enter an email or mobile number.")
    if "@" in s:
        return ("email", s.lower())
    return ("phone", normalize_phone(s))


def validate_user_input(
    email: str | None,
    phone: str | None,
    password: str,
    role: str,
    company_id: UUID | None,
    *,
    salesman_id: int | None = None,
    dealer_id: int | None = None,
) -> tuple[str | None, str | None]:
    """Pure validation for user creation; returns (normalised_email, normalised_phone)."""
    if role not in ROLES:
        raise ValueError(f"role must be one of {ROLES}")
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"password must have at least {MIN_PASSWORD} characters")
    clean_email = email.strip().lower() if email and email.strip() else None
    clean_phone = normalize_phone(phone) if phone and phone.strip() else None
    if clean_email is None and clean_phone is None:
        raise ValueError("provide an email or mobile number")
    if clean_email is not None and not _EMAIL_RE.fullmatch(clean_email):
        raise ValueError("enter a valid email address")
    if role == "admin":
        if company_id is not None:
            raise ValueError("an admin cannot belong to a company")
        if salesman_id is not None or dealer_id is not None:
            raise ValueError("an admin cannot be linked to a salesman or dealer")
        return clean_email, clean_phone
    if company_id is None:
        raise ValueError(f"a {role} user needs a company")
    if role == "sr":
        if salesman_id is None:
            raise ValueError("an sr user must be linked to a salesman")
        if dealer_id is not None:
            raise ValueError("an sr user cannot be linked to a dealer")
    elif role == "dealer":
        if dealer_id is None:
            raise ValueError("a dealer user must be linked to a dealer")
        if salesman_id is not None:
            raise ValueError("a dealer user cannot be linked to a salesman")
    else:
        if salesman_id is not None:
            raise ValueError(f"a {role} user cannot be linked to a salesman")
        if dealer_id is not None:
            raise ValueError(f"a {role} user cannot be linked to a dealer")
    return clean_email, clean_phone


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return "scrypt$%d$%d$%d$%s$%s" % (_SCRYPT["n"], _SCRYPT["r"], _SCRYPT["p"],
                                      base64.b64encode(salt).decode(), base64.b64encode(digest).decode())


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, digest = stored.split("$")
    except ValueError:  # unusable hash, e.g. the passwordless demo user
        return False
    if algo != "scrypt":
        return False
    got = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p))
    return hmac.compare_digest(got, base64.b64decode(digest))


def _secret() -> str:
    s = get_settings().jwt_secret
    if not s or len(s) < 32:
        raise HTTPException(503, "JWT_SECRET is missing from .env (or shorter than 32 characters).")
    return s


def issue_token(user_id: UUID, role: str, hours: int = TOKEN_HOURS) -> str:
    now = datetime.now(timezone.utc)
    claims = {"sub": str(user_id), "role": role, "iat": now, "exp": now + timedelta(hours=hours)}
    return jwt.encode(claims, _secret(), algorithm="HS256")


@dataclass(frozen=True)
class Principal:
    user_id: UUID
    email: str | None
    role: str
    company_id: UUID | None
    company_slug: str | None
    phone: str | None = None
    salesman_id: int | None = None
    dealer_id: int | None = None
    shop_id: int | None = None  # None until the shop is approved


_bearer = HTTPBearer(auto_error=False)


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> Principal:
    unauth = HTTPException(401, "Sign in first.", headers={"WWW-Authenticate": "Bearer"})
    if cred is None:
        raise unauth
    try:
        claims = jwt.decode(cred.credentials, _secret(), algorithms=["HS256"], options={"require": ["exp", "sub"]})
        user_id = UUID(claims["sub"])
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(401, "Invalid or expired token.", headers={"WWW-Authenticate": "Bearer"})
    # Role and company come from the DB, not the token, so a changed or deleted user takes effect at once.
    def load():
        with get_engine().connect() as c:
            return c.execute(text("""select u.id, u.email, u.phone, u.role, u.company_id, co.slug,
                                            u.salesman_id, u.dealer_id, u.shop_id from users u
                                     left join companies co on co.id = u.company_id where u.id = :id"""),
                             {"id": user_id}).first()

    u = _cached(("user", user_id), load)
    if u is None:
        raise unauth
    return Principal(u.id, u.email, u.role, u.company_id, u.slug, u.phone, u.salesman_id, u.dealer_id, u.shop_id)


def require_role(*roles: str):
    """Dependency requiring the signed-in user to hold one of `roles`."""
    if not roles or not set(roles) <= set(ROLES):
        raise ValueError(f"roles must be a non-empty subset of {ROLES}")

    def _check(p: Principal = Depends(current_user)) -> Principal:
        if p.role not in roles:
            raise HTTPException(403, "Your role cannot access this endpoint.")
        return p

    return _check


def require_admin(p: Principal = Depends(current_user)) -> Principal:
    if p.role != "admin":
        raise HTTPException(403, "Admins only.")
    return p


@dataclass(frozen=True)
class CompanyCtx:
    id: UUID
    slug: str
    principal: Principal

    @property
    def is_demo(self) -> bool:
        return self.slug == DEMO_SLUG


def _company_id_for(p: Principal, allowed: tuple[str, ...], requested: UUID | None) -> UUID:
    if p.role == "admin":
        raise HTTPException(403, "Platform admins cannot access company business data.")
    if p.role not in allowed:
        raise HTTPException(403, "Your role cannot access this endpoint.")
    if p.company_id is None:
        raise HTTPException(403, "Your account is not linked to a company.")
    if requested not in (None, p.company_id):
        raise HTTPException(403, "You can only see your own company.")
    if p.role == "sr" and p.salesman_id is None:
        raise HTTPException(403, "SR account is not linked to a salesman.")
    if p.role == "dealer" and p.dealer_id is None:
        raise HTTPException(403, "Dealer account is not linked to a dealer.")
    return p.company_id


def company_for(*roles: str):
    """Dependency returning a tenant-pinned CompanyCtx for callers holding one of `roles` (never admin)."""
    if not roles or not set(roles) <= set(COMPANY_ROLES):
        raise ValueError(f"roles must be a non-empty subset of {COMPANY_ROLES}")

    def _dep(p: Principal = Depends(current_user), company_id: UUID | None = Query(None)) -> CompanyCtx:
        cid = _company_id_for(p, roles, company_id)
        return CompanyCtx(cid, p.company_slug or "", p)

    return _dep


def scope(p: Principal = Depends(current_user), company_id: UUID | None = Query(None)) -> UUID:
    """Company id for company-management endpoints; blocks admins (NFR-02) and non-management roles."""
    return _company_id_for(p, ("company_user",), company_id)


def company(p: Principal = Depends(current_user), cid: UUID = Depends(scope)) -> CompanyCtx:
    return CompanyCtx(cid, p.company_slug or "", p)


def writable_company(c: CompanyCtx = Depends(company)) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only. Ask an admin for your own company to add data.")
    return c


def assert_own_dealer(p: Principal, dealer_id: int) -> None:
    """Allow company_user on any dealer in their company; restrict dealer role to its own dealer_id."""
    if p.role == "company_user":
        return
    if p.role == "dealer" and p.dealer_id == dealer_id:
        return
    raise HTTPException(403, "You can only access your own dealer data.")


def assert_own_sr(p: Principal, salesman_id: int) -> None:
    """Allow company_user on any SR in their company; restrict sr role to its own salesman_id."""
    if p.role == "company_user":
        return
    if p.role == "sr" and p.salesman_id == salesman_id:
        return
    raise HTTPException(403, "You can only access your own SR data.")


def create_user(
    conn,
    email: str | None,
    password: str,
    role: str,
    company_id: UUID | None,
    *,
    phone: str | None = None,
    salesman_id: int | None = None,
    dealer_id: int | None = None,
) -> UUID:
    clean_email, clean_phone = validate_user_input(
        email, phone, password, role, company_id, salesman_id=salesman_id, dealer_id=dealer_id
    )
    if salesman_id is not None:
        ok = conn.execute(text("select 1 from salesmen where id = :sid and company_id = :cid"),
                          {"sid": salesman_id, "cid": company_id}).scalar()
        if ok is None:
            raise ValueError("Salesman not found in this company.")
    if dealer_id is not None:
        ok = conn.execute(text("select 1 from dealers where id = :did and company_id = :cid"),
                          {"did": dealer_id, "cid": company_id}).scalar()
        if ok is None:
            raise ValueError("Dealer not found in this company.")
    return conn.execute(text("""insert into users (id, company_id, email, phone, password_hash, role, salesman_id, dealer_id)
                                values (gen_random_uuid(), :cid, :email, :phone, :h, :role, :sid, :did) returning id"""),
                        dict(cid=company_id, email=clean_email, phone=clean_phone, h=hash_password(password),
                             role=role, sid=salesman_id, did=dealer_id)).scalar()
