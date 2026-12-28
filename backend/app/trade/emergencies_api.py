"""Emergencies for the dealer and the company, under /trade, and for the salesman, under /field/sr. Who asks comes from the token."""
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from sqlalchemy import text

from app.clock import now, today
from app.db import get_engine
from app.erp_config import get_erp_config
from app.field.orders_api import _tag, happened
from app.security import CompanyCtx, company_for
from app.shops.rules import MAX_PHOTO_BYTES, image_type
from app.trade import emergencies as em
from app.trade import photos

router = APIRouter(tags=["trade"])
sr_router = APIRouter(prefix="/sr", tags=["field"])
READER = Depends(company_for("company_user", "dealer"))
SR = Depends(company_for("sr"))


def _writer(c: CompanyCtx = READER) -> CompanyCtx:
    if c.is_demo:
        raise HTTPException(403, "The demo company is read-only.")
    return c


WRITER = Depends(_writer)


def _dealer(c: CompanyCtx) -> int | None:
    """The dealer to limit the query to; the company sees all of its own."""
    if c.principal.role == "dealer" and c.principal.dealer_id is None:
        raise HTTPException(403, "Your login is not linked to a dealer. Ask your company to fix it.")
    return c.principal.dealer_id if c.principal.role == "dealer" else None


@router.get("/emergencies")
def list_emergencies(dealer_id: int | None = None, salesman_id: int | None = None, date_from: date | None = None, date_to: date | None = None, type: Literal[em.TYPES] | None = None,
                     status: Literal[em.STATUSES] | None = None, c: CompanyCtx = READER):
    with get_engine().connect() as conn:
        return em.listing(conn, c.id, _dealer(c) or dealer_id, salesman_id, date_from, date_to, type, status)


@router.get("/emergencies/{emergency_id}")
def one_emergency(emergency_id: int, c: CompanyCtx = READER, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return em.detail(conn, c.id, emergency_id, at, _dealer(c))


@router.post("/emergencies/{emergency_id}/act")
def act(emergency_id: int, body: em.ActIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        em.act(conn, c.id, emergency_id, body.action, body.note or None, at, c.principal.user_id, c.principal.role, _dealer(c))
        return em.detail(conn, c.id, emergency_id, at, _dealer(c))


@router.post("/emergencies/{emergency_id}/reassign")
def reassign(emergency_id: int, body: em.ReassignIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        em.reassign(conn, c.id, emergency_id, body, today(at), at, c.principal.user_id, c.principal.role, _dealer(c))
        return em.detail(conn, c.id, emergency_id, at, _dealer(c))


@router.post("/emergencies/{emergency_id}/transfers", status_code=201)
def ask_transfer(emergency_id: int, body: em.TransferIn, c: CompanyCtx = WRITER, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        em.ask_transfer(conn, c.id, emergency_id, body, at, c.principal.user_id, c.principal.role, _dealer(c))
        return em.detail(conn, c.id, emergency_id, at, _dealer(c))


@router.get("/emergencies/{emergency_id}/files/{photo_id}")
def evidence(emergency_id: int, photo_id: int, c: CompanyCtx = READER):
    with get_engine().connect() as conn:
        if not conn.execute(text("select 1 from record_photos where id = :i and emergency_id = :e and company_id = :c"), {"i": photo_id, "e": emergency_id, "c": c.id}).scalar():
            raise HTTPException(404, "Photo not found.")
        data, kind = photos.load(conn, c.id, photo_id, _dealer(c))
    return Response(data, media_type=kind, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"})


# ---------- the salesman ----------
def _mine(conn, c: CompanyCtx, at: datetime) -> dict:
    sid = c.principal.salesman_id
    did = conn.execute(text("select dealer_id from salesmen where id = :s and company_id = :c"), {"s": sid, "c": c.id}).scalar()
    return em.for_salesman(conn, c.id, sid, did, today(at), at)


@sr_router.get("/emergencies")
def my_emergencies(c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().connect() as conn:
        return _mine(conn, c, at)


@sr_router.post("/emergencies", status_code=201)
def report(body: em.ReportIn, c: CompanyCtx = SR, at: datetime = Depends(now), then: datetime = Depends(happened)):
    """Also from a phone that had no internet: `then` is when it happened. It never touches the attendance."""
    with get_engine().begin() as conn:
        return {"id": em.report(conn, c.id, c.principal.salesman_id, body, then, at, c.principal.user_id, _tag(c))}


@sr_router.post("/emergencies/{emergency_id}/files", status_code=201)
def add_evidence(emergency_id: int, file: UploadFile = File(...), c: CompanyCtx = SR, at: datetime = Depends(now)):
    """One more photo, or a short video."""
    most = int(get_erp_config()["emergency_evidence_mb"].value) * 1_000_000
    data = file.file.read(most + 1)
    kind = image_type(data) or em.video_type(data)
    if kind is None:
        raise HTTPException(422, "Send a photo (JPEG, PNG, WebP) or a video (MP4, WebM, 3GP).")
    if len(data) > (MAX_PHOTO_BYTES if kind.startswith("image/") else most):
        raise HTTPException(422, f"Too large. A photo may have 2 MB, a video {most // 1_000_000} MB: about half a minute.")
    with get_engine().begin() as conn:
        em._one(conn, c.id, emergency_id, salesman_id=c.principal.salesman_id)
        return photos.keep(conn, c.id, data, kind, at, c.principal.user_id, _tag(c), emergency_id=emergency_id)


@sr_router.post("/emergencies/{emergency_id}/transfers", status_code=201)
def give(emergency_id: int, body: em.TransferIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        em.ask_transfer(conn, c.id, emergency_id, body, at, c.principal.user_id, "sr", salesman_id=c.principal.salesman_id)
        return _mine(conn, c, at)


@sr_router.post("/emergencies/{emergency_id}/{action}")
def stop_or_go(emergency_id: int, action: Literal["pause", "resume"], c: CompanyCtx = SR, at: datetime = Depends(happened)):
    with get_engine().begin() as conn:
        em.act(conn, c.id, emergency_id, action, None, at, c.principal.user_id, "sr", salesman_id=c.principal.salesman_id)
        return _mine(conn, c, at)


@sr_router.post("/transfers/{transfer_id}/answer")
def answer_transfer(transfer_id: int, body: em.TransferAnswerIn, c: CompanyCtx = SR, at: datetime = Depends(now)):
    with get_engine().begin() as conn:
        em.answer_transfer(conn, c.id, transfer_id, c.principal.salesman_id, body.accept, body.note or None, at, c.principal.user_id)
        return _mine(conn, c, at)
