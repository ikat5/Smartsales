"""Shop owners: public sign-up, the owner's own pages, the reviewer's queue and the salesman's verification visits."""
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.clock import now, today
from app.config import get_settings
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field.orders import Line
from app.ratelimit import Limit
from app.security import (
    DEVICE_TOKEN_HOURS,
    TOKEN_HOURS,
    CompanyCtx,
    clear_auth_cache,
    company_for,
    create_user,
    issue_token,
    normalize_phone,
)
from app.shops import orders, store, track
from app.shops.rules import DECISIONS, EDITABLE, MAX_PHOTOS
from app.trade import dues, invoices, messages, photos, refill, returned

router = APIRouter(prefix="/shops", tags=["shops"])
JOINS = Limit(60, 3600)  # sign-ups an hour on the whole site: a script must not fill the dealers' queue or the database
owner = company_for("shop")
salesman = company_for("sr")
reviewer = company_for("company_user", "dealer")


def review_writer(c: CompanyCtx = Depends(reviewer)) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only. Ask an admin for your own company to add data.")
    return c


def open_shop(c: CompanyCtx = Depends(owner)) -> CompanyCtx:
    if c.principal.shop_id is None:
        raise HTTPException(403, "Your shop is not approved yet. You can order after the dealer approves it.")
    return c


def _shop_type(v: str) -> str:
    allowed = get_erp_config()["shop_types"].value
    if v not in allowed:
        raise ValueError(f"pick one of: {', '.join(allowed)}")
    return v


class Place(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    accuracy_m: float | None = Field(None, ge=0, le=100_000)


class ShopIn(Place):
    shop_name: str = Field(min_length=2, max_length=200)
    owner_name: str = Field(min_length=2, max_length=200)
    address: str = Field(min_length=5, max_length=300)
    shop_type: Annotated[str, AfterValidator(_shop_type)]
    location_source: Literal["gps", "pin"]
    message: str | None = Field(None, max_length=500)  # what the owner corrected


class JoinIn(ShopIn):
    phone: Annotated[str, AfterValidator(normalize_phone)]
    password: str = Field(min_length=10, max_length=200)
    device: bool = False


class MarketIn(BaseModel):
    market_id: int = Field(gt=0)


class AssignIn(BaseModel):
    salesman_id: int = Field(gt=0)
    due_day: date | None = None


class DecideIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    decision: Literal[DECISIONS]
    reason: str | None = Field(None, max_length=500)
    route_id: int | None = Field(None, gt=0)


class ClaimIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    shop_id: int | None = None  # empty: take the claim back
    note: str | None = Field(None, max_length=500)


class LinkIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    verified_how: Literal["visit", "call", "papers"] | None = None
    reason: str | None = Field(None, max_length=500)
    replace: bool = False  # the shop leaves the account it has; only the company


class VisitIn(Place):
    checklist: dict[str, bool]
    note: str | None = Field(None, max_length=500)


class RegisterIn(VisitIn):
    shop_name: str = Field(min_length=2, max_length=200)
    owner_name: str = Field(min_length=2, max_length=200)
    address: str = Field(min_length=5, max_length=300)
    shop_type: Annotated[str, AfterValidator(_shop_type)]
    phone: Annotated[str, AfterValidator(normalize_phone)] | None = None  # the owner may have no mobile phone
    is_new: bool = False  # a shop with a like name is near, and this one is another shop
    location_source: Literal["gps"] = "gps"  # the salesman stands in the shop


class LineIn(BaseModel):
    product_id: int = Field(gt=0)
    qty: int = Field(gt=0, le=10_000)


class OrderIn(BaseModel):
    client_key: UUID  # made once per cart by the app, so sending again after a lost answer makes no second order
    lines: list[LineIn] = Field(min_length=1, max_length=200)


def _photo(data: bytes, kind: str) -> Response:
    return Response(data, media_type=kind, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"})


# ---------- sign-up (public) ----------
def _site_company(conn):
    r = conn.execute(text("select id, name from companies where slug = :s"), {"s": get_settings().site_company or ""}).first()
    if r is None:
        raise HTTPException(503, "Shop sign-up is not open on this site.")
    return r


@router.get("/join")
def join_options():
    with get_engine().connect() as conn:
        name = _site_company(conn).name
    return {"company": name, "shop_types": get_erp_config()["shop_types"].value, "max_photos": MAX_PHOTOS}


@router.post("/join", status_code=201)
def join(body: JoinIn, at: datetime = Depends(now)):
    if JOINS.full("site"):
        raise HTTPException(429, "Too many sign-ups at the moment. Try again in an hour.")
    JOINS.add("site")
    try:
        with get_engine().begin() as conn:
            cid = _site_company(conn).id
            uid = create_user(conn, None, body.password, "shop", cid, phone=body.phone)
            store.create_application(conn, cid, uid, body, at, "real")
    except IntegrityError as e:
        raise HTTPException(409, "This mobile number already has an account. Sign in instead.") from e
    return {"access_token": issue_token(uid, "shop", DEVICE_TOKEN_HOURS if body.device else TOKEN_HOURS), "role": "shop"}


# ---------- the owner ----------
def _mine(conn, c: CompanyCtx, lock: bool = False) -> dict:
    return store.get_app(conn, c.id, "a.user_id = :u", lock, u=c.principal.user_id)


@router.get("/me")
def my_shop(c: CompanyCtx = Depends(owner)):
    with get_engine().connect() as conn:
        a = _mine(conn, c)
        log = store.events(conn, c.id, a["id"])
        man = conn.execute(text("""select coalesce(m.name, m.ext_id) from sr_day_shops z join salesmen m on m.id = z.salesman_id
                                   where z.company_id = :c and z.shop_id = :s order by z.day desc limit 1"""), {"c": c.id, "s": c.principal.shop_id}).scalar()
    show = ("shop_name", "owner_name", "phone", "address", "shop_type", "lon", "lat", "accuracy_m", "location_source", "status", "photos",
            "created_at", "due_day", "dealer", "area", "source_tag", "claim_shop_id", "claim_shop")
    return {**{k: a[k] for k in show}, "can_order": c.principal.shop_id is not None, "salesman": man, "editable": a["status"] in EDITABLE,
            # the note of an approval is about possible duplicates: only for reviewers
            "timeline": [{"ts": e["ts"], "kind": e["kind"], "reason": None if e["kind"] == "approved" else e["reason"]} for e in log]}


@router.put("/me")
def correct_my_shop(body: ShopIn, c: CompanyCtx = Depends(owner), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        store.resubmit(conn, c, body, at)
    return my_shop(c)


@router.get("/me/claimable")
def shops_near_me(c: CompanyCtx = Depends(owner)):
    with get_engine().connect() as conn:
        return store.claimable(conn, c)


@router.put("/me/claim")
def claim_shop(body: ClaimIn, c: CompanyCtx = Depends(owner), at: datetime = Depends(now)):
    """This shop is mine. The dealer checks it; until then nothing of the shop is shown."""
    with get_engine().begin() as conn:
        store.claim(conn, c, body.shop_id, body.note or None, at)
    return my_shop(c)


@router.post("/me/photos", status_code=201)
def add_my_photo(photo: UploadFile = File(...), c: CompanyCtx = Depends(owner)):
    data, kind = store.read_photo(photo)
    with get_engine().begin() as conn:
        a = _mine(conn, c, True)
        if a["status"] not in EDITABLE:
            raise HTTPException(409, "Photos can be added only before a salesman is sent, or after a rejection.")
        if len(a["photos"]) >= MAX_PHOTOS:
            raise HTTPException(409, f"You already have {MAX_PHOTOS} photos. Remove one first.")
        p = store.save_photo(conn, c.id, a["id"], data, kind)
        conn.execute(text("""update shop_applications set photos = photos || jsonb_build_array(jsonb_build_object('id', cast(:i as text),
                             'type', cast(:t as text))) where id = :a"""), {"i": p["id"], "t": kind, "a": a["id"]})
    return p


@router.delete("/me/photos/{photo_id}", status_code=204)
def remove_my_photo(photo_id: str, c: CompanyCtx = Depends(owner)):
    with get_engine().begin() as conn:
        a = _mine(conn, c, True)
        if photo_id not in {p["id"] for p in a["photos"]}:
            raise HTTPException(404, "Photo not found.")
        if a["status"] not in EDITABLE:
            raise HTTPException(409, "Photos can no longer be removed.")
        conn.execute(text("""update shop_applications set photos = coalesce((select jsonb_agg(p) from jsonb_array_elements(photos) p
                             where p->>'id' <> :i), '[]'::jsonb) where id = :a"""), {"i": photo_id, "a": a["id"]})
        conn.execute(text("delete from blobs where key = :k"), {"k": store.photo_key(c.id, a["id"], photo_id)})


@router.get("/me/photos/{photo_id}")
def my_photo(photo_id: str, c: CompanyCtx = Depends(owner)):
    with get_engine().connect() as conn:
        a = _mine(conn, c)
        return _photo(*store.load_photo(conn, c.id, a["id"], a["photos"], photo_id))


@router.get("/me/products")
def my_products(c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return orders.catalog(conn, c.id, today(at), returned.dealer_of(conn, c.id, c.principal.shop_id))


@router.get("/me/orders")
def my_orders(c: CompanyCtx = Depends(open_shop)):
    with get_engine().connect() as conn:
        return orders.shop_orders(conn, c.id, c.principal.shop_id)


@router.post("/me/orders", status_code=201)
def place_order(body: OrderIn, c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        oid = orders.place(conn, c.id, c.principal.shop_id, c.principal.user_id, str(body.client_key),
                           [Line(x.product_id, x.qty) for x in body.lines], at, today(at), "real")
        return orders.shop_orders(conn, c.id, c.principal.shop_id, oid)[0]


@router.post("/me/orders/{order_id}/cancel")
def cancel_order(order_id: int, c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        orders.cancel(conn, c.id, c.principal.shop_id, order_id, at, c.principal.user_id)
        return orders.shop_orders(conn, c.id, c.principal.shop_id, order_id)[0]


@router.get("/me/orders/{order_id}/track")
def follow_order(order_id: int, c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    """The steps of one order, who brings it today, and the position of the salesman while this shop is the next stop."""
    with get_engine().begin() as conn:
        found = orders.shop_orders(conn, c.id, c.principal.shop_id, order_id)
        if not found:
            raise HTTPException(404, "Order not found.")
        return track.track(conn, c, found[0], at, today(at))


@router.get("/me/account")
def my_account(c: CompanyCtx = Depends(open_shop)):
    """What the shop owes its dealer, and every entry behind it."""
    with get_engine().connect() as conn:
        did = returned.dealer_of(conn, c.id, c.principal.shop_id)
        if did is None:
            return {"owed": 0.0, "promised_day": None, "unknown": 0, "entries": []}
        return dues.account(conn, c.id, did, c.principal.shop_id)


def _my_dealer(conn, c: CompanyCtx) -> int:
    did = returned.dealer_of(conn, c.id, c.principal.shop_id)
    if did is None:
        raise HTTPException(409, "No dealer serves your shop yet. Ask the company.")
    return did


@router.get("/me/orders/{order_id}/invoices")
def my_invoices(order_id: int, c: CompanyCtx = Depends(open_shop)):
    with get_engine().connect() as conn:
        return invoices.for_order(conn, c.id, order_id, shop_id=c.principal.shop_id)


@router.get("/me/refill")
def my_refill(c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return refill.for_shop(conn, c.id, c.principal.shop_id, today(at))


@router.get("/me/messages")
def my_messages(c: CompanyCtx = Depends(open_shop)):
    with get_engine().connect() as conn:
        return messages.for_shop(conn, c.id, c.principal.shop_id)


@router.post("/me/payments", status_code=201)
def say_paid(body: messages.PaidIn, c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    """The shop says that it paid. The due changes only when the dealer found the money."""
    with get_engine().begin() as conn:
        messages.paid(conn, c.id, _my_dealer(conn, c), c.principal.shop_id, body, at, c.principal.user_id, "real")
        return messages.for_shop(conn, c.id, c.principal.shop_id)


@router.post("/me/disputes", status_code=201)
def say_wrong(body: messages.DisputeIn, c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        messages.dispute(conn, c.id, _my_dealer(conn, c), c.principal.shop_id, body, at, c.principal.user_id, "real")
        return messages.for_shop(conn, c.id, c.principal.shop_id)


@router.post("/me/returns/{return_id}/photos", status_code=201)
def my_return_photo(return_id: int, photo: UploadFile = File(...), c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        if not conn.execute(text("select 1 from returns where id = :r and company_id = :c and shop_id = :s"), {"r": return_id, "c": c.id, "s": c.principal.shop_id}).scalar():
            raise HTTPException(404, "Return not found.")
        return photos.add(conn, c.id, photo, at, c.principal.user_id, "real", return_id=return_id)


@router.get("/me/proofs/{photo_id}")
def my_proof(photo_id: int, c: CompanyCtx = Depends(open_shop)):
    with get_engine().connect() as conn:
        return _photo(*photos.load(conn, c.id, photo_id, shop_id=c.principal.shop_id))


@router.get("/me/returns")
def my_returns(c: CompanyCtx = Depends(open_shop)):
    with get_engine().connect() as conn:
        return {"reasons": get_erp_config()["return_reasons"].value, "returns": returned.for_shop(conn, c.id, c.principal.shop_id)}


@router.post("/me/returns", status_code=201)
def ask_return(body: returned.ReturnIn, c: CompanyCtx = Depends(open_shop), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        did = returned.dealer_of(conn, c.id, c.principal.shop_id)
        if did is None:
            raise HTTPException(409, "No dealer serves your shop yet. Ask the company.")
        return {"id": returned.ask(conn, c.id, did, c.principal.shop_id, body, today(at), c.principal.user_id, "shop", "real")}


# ---------- the reviewer: dealer or management ----------
@router.get("/applications")
def list_applications(c: CompanyCtx = Depends(reviewer), at: datetime = Depends(now)):
    own = " and a.dealer_id = :d" if c.principal.role == "dealer" else ""
    with get_engine().begin() as conn:
        if not c.is_demo:
            store.send_waiting(conn, c.id, at)
        rows = conn.execute(text(f"{store.APP_SQL}{own} order by a.id desc limit 500"), {"c": c.id, "d": c.principal.dealer_id}).mappings()
        return [{k: v for k, v in r.items() if k != "user_id"} for r in rows]


@router.get("/applications/{app_id}")
def one_application(app_id: int, c: CompanyCtx = Depends(reviewer), at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        a = store.reviewed_app(conn, c, app_id)
        a.pop("user_id")
        routes = conn.execute(text("""select r.id, r.name, k.name market, coalesce(r.market_id = :m, false) near from routes r
            join markets k on k.id = r.market_id where r.company_id = :c and k.dealer_id = :d order by near desc, k.name, r.name"""),
                              {"c": c.id, "m": a["market_id"], "d": a["dealer_id"]}).mappings().all()
        markets = conn.execute(text("select id, name from markets where company_id = :c and dealer_id is not null order by name"),
                               {"c": c.id}).mappings().all() if c.principal.role == "company_user" else []
        return {**a, "events": store.events(conn, c.id, app_id), "visits": store.visits(conn, c.id, app_id),
                "duplicates": store.duplicates(conn, c.id, a), "claim": store.claim_facts(conn, c.id, a), "salesmen": store.eligible_salesmen(conn, c, today(at)),
                "routes": [dict(r) for r in routes], "markets": [dict(r) for r in markets]}


@router.put("/applications/{app_id}/market")
def set_market(app_id: int, body: MarketIn, c: CompanyCtx = Depends(review_writer), at: datetime = Depends(now)):
    if c.principal.role != "company_user":
        raise HTTPException(403, "Only the company can move a request to another market.")
    with get_engine().begin() as conn:
        store.route_to_market(conn, c, app_id, body.market_id, at)
    return one_application(app_id, c, at)


@router.post("/applications/{app_id}/assign")
def assign_salesman(app_id: int, body: AssignIn, c: CompanyCtx = Depends(review_writer), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        store.assign(conn, c, app_id, body.salesman_id, body.due_day, at, today(at))
    return one_application(app_id, c, at)


@router.post("/applications/{app_id}/decide")
def decide(app_id: int, body: DecideIn, c: CompanyCtx = Depends(review_writer), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        out = store.decide(conn, c, app_id, body.decision, body.reason or None, body.route_id, at)
    clear_auth_cache()  # the owner may order at once
    return out


@router.post("/applications/{app_id}/link")
def approve_claim(app_id: int, body: LinkIn, c: CompanyCtx = Depends(review_writer), at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        out = store.link(conn, c, app_id, body.verified_how, body.reason or None, body.replace, at)
    clear_auth_cache()  # the new owner may order at once, and an old one no more
    return out


@router.get("/applications/{app_id}/photos/{photo_id}")
def application_photo(app_id: int, photo_id: str, c: CompanyCtx = Depends(company_for("company_user", "dealer", "sr"))):
    with get_engine().connect() as conn:
        if c.principal.role == "sr":
            a = store.get_app(conn, c.id, "a.id = :a and a.salesman_id = :s", a=app_id, s=c.principal.salesman_id)
        else:
            a = store.reviewed_app(conn, c, app_id)
        photos = a["photos"] + [p for v in store.visits(conn, c.id, app_id) for p in v["photos"]]
        return _photo(*store.load_photo(conn, c.id, app_id, photos, photo_id))


# ---------- the salesman ----------
@router.get("/tasks")
def my_tasks(c: CompanyCtx = Depends(salesman), at: datetime = Depends(now)):
    """Open visits, the first due on top, each with what the owner wrote."""
    with get_engine().connect() as conn:
        rows = conn.execute(text(f"{store.APP_SQL} and a.salesman_id = :s and a.status = 'assigned' order by a.due_day, a.id"),
                            {"c": c.id, "s": c.principal.salesman_id}).mappings().all()
    show = ("id", "shop_name", "owner_name", "phone", "address", "shop_type", "lon", "lat", "location_source", "due_day", "photos", "area", "market")
    return {"checklist": get_erp_config()["verify_checklist"].value, "shop_types": get_erp_config()["shop_types"].value,
            "tasks": [{**{k: r[k] for k in show}, "late": r["due_day"] is not None and r["due_day"] < today(at)} for r in rows]}


def _visit_form(c: CompanyCtx, model, data: str, photos: list[UploadFile]):
    """(what the salesman wrote, the photos), checked."""
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only.")
    try:
        body = model.model_validate_json(data)
    except ValidationError as e:
        raise HTTPException(422, e.errors(include_url=False, include_context=False, include_input=False)) from e
    if set(body.checklist) != set(get_erp_config()["verify_checklist"].value):
        raise HTTPException(422, "Answer every line of the checklist.")
    if not 1 <= len(photos) <= MAX_PHOTOS:
        raise HTTPException(422, f"Add 1 to {MAX_PHOTOS} photos of the shop.")
    return body, [store.read_photo(p) for p in photos]


@router.post("/tasks/new", status_code=201)
def register_shop(data: str = Form(..., max_length=5000), photos: list[UploadFile] = File(...), c: CompanyCtx = Depends(salesman),
                  at: datetime = Depends(now)):
    """A shop whose owner has no smartphone, signed up by the salesman who stands there."""
    body, files = _visit_form(c, RegisterIn, data, photos)
    with get_engine().begin() as conn:
        return store.register(conn, c, body, files, at, today(at))


@router.post("/tasks/{app_id}/visit", status_code=201)
def submit_visit(app_id: int, data: str = Form(..., max_length=5000), photos: list[UploadFile] = File(...),
                 c: CompanyCtx = Depends(salesman), at: datetime = Depends(now)):
    """The visit and its photos arrive in one request, so evidence is stored whole or not at all."""
    body, files = _visit_form(c, VisitIn, data, photos)
    with get_engine().begin() as conn:
        return store.record_visit(conn, c, app_id, body, files, at)
