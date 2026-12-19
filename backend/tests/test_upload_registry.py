"""F3: the LOADERS registry in app.uploads. No database: a fake connection records what would be written."""
from datetime import datetime

import pandas as pd
import pytest

from app import uploads

CID = "00000000-0000-0000-0000-000000000001"
MON = pd.Timestamp("2026-01-05")
FILES = {  # valid, typed rows per kind, as validate() returns them
    "products": dict(sku="P1", name="Soap", category="", pack_type="", mrp=10.0, ptr=8.0, cogs=5.0, case_size=12.0,
                     weight_g=float("nan")),
    "shops": dict(shop_id="S1", name="Shop", shop_type="", tier=None, union_or_ward_id=1, upazila_id=2, h3="x",
                  gps_imputed=False, lon=91.8, lat=24.9),
    "sales": dict(week_start=MON, shop_id="S1", sku="P1", qty=3.0, value=float("nan"), stockout_flag=False,
                  promo_flag=False),
    "stock": dict(week_start=MON, shop_id="S1", sku="P1", qty_on_hand=4.0),
    "salesmen": dict(salesman_id="M1", name="Hasan", base_union_or_ward_id=None),
    "visits": dict(salesman_id="M1", shop_id="S1", visit_ts=pd.Timestamp("2026-01-05 10:00"), productive=True, lines=2.0),
}


class FakeConn:
    def __init__(self):
        self.calls = []

    def execute(self, sql, params=None):
        self.calls.append((str(sql), params))


@pytest.fixture
def registry(monkeypatch):
    """Lets a test register a kind without leaving it behind."""
    for name in ("TEMPLATES", "CHECKS", "LOADERS", "NUMERIC", "NON_NEGATIVE"):
        monkeypatch.setattr(uploads, name, getattr(uploads, name).copy())


def _register(kind="dealers", **kw):
    args = dict(required=["code", "cartons"], optional=["area"], key=["code"], numeric=("cartons",),
                check=lambda df, rep, conn, cid: df, loader=lambda df, conn, p: len(df))
    uploads.register(kind, **{**args, **kw})


def test_every_kind_has_a_template_a_check_and_a_loader():
    assert set(uploads.TEMPLATES) == set(uploads.CHECKS) == set(uploads.LOADERS)


@pytest.mark.parametrize("kind", FILES)
def test_built_in_kind_writes_its_own_table_for_the_company(kind):
    conn = FakeConn()
    assert uploads.load(kind, pd.DataFrame([FILES[kind]]), conn, CID) == {"rows_written": 1}
    sql, rows = conn.calls[-1]
    table = {"sales": "sales_weekly", "stock": "stock_weekly"}.get(kind, kind)
    assert f"insert into {table} " in sql
    assert rows[0]["cid"] == CID and rows[0]["tag"] == "real"
    assert not any(isinstance(v, float) and pd.isna(v) for v in rows[0].values()), "NaN must be written as NULL"


def test_duplicate_sales_rows_are_summed_and_the_last_stock_row_wins():
    conn = FakeConn()
    sales = pd.DataFrame([FILES["sales"], {**FILES["sales"], "qty": 4.0}])
    assert uploads.load("sales", sales, conn, CID) == {"rows_written": 1}
    assert conn.calls[-1][1][0]["qty"] == 7
    stock = pd.DataFrame([FILES["stock"], {**FILES["stock"], "qty_on_hand": 9.0}])
    assert uploads.load("stock", stock, conn, CID) == {"rows_written": 1}
    assert conn.calls[-1][1][0]["qty_on_hand"] == 9


def test_visits_replace_only_their_salesmen_and_time_window():
    conn = FakeConn()
    uploads.load("visits", pd.DataFrame([FILES["visits"]]), conn, CID)
    sql, p = conn.calls[0]
    assert sql.startswith("delete from visits") and p["men"] == ["M1"] and p["cid"] == CID
    assert p["t0"] == p["t1"] == datetime(2026, 1, 5, 10)


def test_registered_kind_is_checked_and_loaded(registry):
    seen = {}

    def check(df, rep, conn, cid):
        rep.add("area", "error", "`area` is unknown.", df.area == "nowhere")
        return df

    def loader(df, conn, p):
        seen.update(p, codes=df.code.tolist(), cartons=df.cartons.tolist())
        return len(df)

    _register(check=check, loader=loader)
    assert uploads.template_csv("dealers") == "code,cartons,area\n"
    df, rep = uploads.read_csv(b"code,cartons,area\n0227,2.5,\nD2,1,nowhere\nD3,-1,\nD4,x,\n", "dealers")
    rows = uploads.validate("dealers", df, rep, None, CID)
    assert {i["check"] for i in rep.issues} == {"area", "negative", "number"}
    assert uploads.load("dealers", rows, None, CID) == {"rows_written": 1}
    assert seen == {"cid": CID, "tag": "real", "codes": ["0227"], "cartons": [2.5]}  # the leading zero is kept


def test_a_kind_can_be_registered_only_once(registry):
    _register()
    with pytest.raises(ValueError, match="'dealers' is already registered"):
        _register()


def test_unknown_kind_is_rejected_with_the_known_ones():
    with pytest.raises(ValueError, match="Unknown upload kind 'nope'. Known kinds: products, shops"):
        uploads.load("nope", pd.DataFrame(), FakeConn(), CID)


@pytest.mark.parametrize("lane", ["factory", "trade", "field", "reports"])
def test_a_route_added_to_a_lane_router_is_served(lane):
    import importlib

    from fastapi.testclient import TestClient

    from app.main import app
    router = importlib.import_module(f"app.routers.{lane}").router
    router.add_api_route("/_probe", lambda: {"lane": lane})
    try:
        assert TestClient(app).get(f"/{lane}/_probe").json() == {"lane": lane}
    finally:
        router.routes.pop()
