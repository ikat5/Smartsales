"""Sign-in: email + password, or the one-click demo login (company `demo`, read-only)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text

from app.db import get_engine
from app.security import DEMO_SLUG, Principal, current_user, hash_password, issue_token, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])
DEMO_EMAIL = "demo@sylhet-smartsales.local"
_DUMMY_HASH = hash_password("timing-equaliser")  # verify against this when the email is unknown


class Login(BaseModel):
    email: str
    password: str


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    company_slug: str | None


class Me(BaseModel):
    user_id: str
    email: str
    role: str
    company_id: str | None
    company_slug: str | None


@router.post("/login", response_model=Token)
def login(body: Login):
    with get_engine().connect() as c:
        u = c.execute(text("""select u.id, u.password_hash, u.role, co.slug from users u
                              left join companies co on co.id = u.company_id where u.email = lower(:e)"""),
                      {"e": body.email.strip()}).first()
    if not verify_password(body.password, u.password_hash if u else _DUMMY_HASH) or u is None:
        raise HTTPException(401, "Wrong email or password.")
    return Token(access_token=issue_token(u.id, u.role), role=u.role, company_slug=u.slug)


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
    return Me(user_id=str(p.user_id), email=p.email, role=p.role,
              company_id=str(p.company_id) if p.company_id else None, company_slug=p.company_slug)
