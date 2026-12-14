"""B10 API surface: plans and targets, parameters, results, RBAC, tenant isolation, jobs.

Uses the throwaway database of test_b4 (smartsales_test) and writes result files to tmp_path.
"""

import asyncio
from uuid import UUID

import pandas as pd
import pytest
import test_b4
from sqlalchemy import select
from test_b4 import make_tenant, read_job, sign_in

from smartsales.targets import draft
from smartsales_api.db import models as m
from smartsales_api.jobs import handlers, worker
from smartsales_api.main import app
from smartsales_api.services import plans, results

pytestmark = pytest.mark.filterwarnings("ignore::DeprecationWarning")
test_url, api = test_b4.test_url, test_b4.api  # the throwaway database and client


@pytest.fixture
def files(tmp_path, monkeypatch):
    monkeypatch.setattr(results, "RESULTS", tmp_path / "data" / "results")
    monkeypatch.setattr(results, "PLANS", tmp_path / "data" / "plans")
    monkeypatch.setattr(plans, "ROOT", tmp_path)
    return tmp_path


def targets_frame() -> pd.DataFrame:
    """Two shops (a, b) x one product; steps add up to the target."""
    rows = []
    for code, salesman, share in (("a", "T-a", 6.0), ("b", "T-b", 4.0)):
        rows.append(
            {"shop_code": code, "distributor": "org_1", "potential": 10.0, "last": 5.0,
             "low": 0, "high": 20, "plan_share": share, "potential_score": 1.0,
             "cap_adjustment": 0.0, "rounding": 0.0, "units": int(share + 1), "district": "D",
             "sku_id": 1, "month": pd.Timestamp("2026-12-01"), "manual_override": 0.0,
             "override_reason": None, "override_actor": None, "final": share + 1.0,
             "salesman": salesman, "number_type": "approved_target", "plan_status": "draft",
             "unit": "pieces", "period_type": "month", "source_label": "SYNTHETIC"}
        )  # fmt: skip
    return pd.DataFrame(rows)


async def add_product(sessions, tenant_id):
    async with sessions.begin() as s:
        s.add(
            m.Product(
                tenant_id=tenant_id, sku_no=1, name="Test Powder", category="c",
                season_group="s", pack_size="100 g", units_per_carton=48,
                carton_weight_kg=6.0, carton_volume_m3=0.02, price_bdt=80.0,
                shelf_life_months=24, source_label="SYNTHETIC",
            )
        )  # fmt: skip


async def new_plan(client, headers, root, name="May plan") -> str:
    response = await client.post("/plans", headers=headers, json={"name": name})
    assert response.status_code == 201, response.text
    plan_id = response.json()["id"]
    assert response.json()["hasTargets"] is False
    draft.write_plan(root, UUID(plan_id), targets_frame())
    return plan_id


async def test_every_data_route_needs_a_token(api):
    client, _ = api
    open_paths = {"/api/v1/healthz", "/api/v1/readyz", "/api/v1/auth/login",
                  "/api/v1/auth/refresh", "/api/v1/auth/logout"}  # fmt: skip
    checked = 0
    for path, operations in app.openapi()["paths"].items():
        if path in open_paths:
            continue
        concrete = path.replace("{", "").replace("}", "").removeprefix("/api/v1")
        for method in operations:
            response = await client.request(method.upper(), concrete)
            assert response.status_code == 401, (method, path, response.status_code)
            checked += 1
    assert checked >= 45


async def test_targets_override_approval_and_restore(api, files):
    client, sessions = api
    who = await make_tenant(sessions)
    await add_product(sessions, who["tenant"].id)
    manager = await sign_in(client, who["manager"])
    salesman = await sign_in(client, who["salesman"])

    empty = (await client.post("/plans", headers=manager, json={"name": "empty"})).json()["id"]
    assert (await client.get(f"/plans/{empty}/targets", headers=manager)).status_code == 409
    plan_id = await new_plan(client, manager, files)

    listed = (await client.get(f"/plans/{plan_id}/targets", headers=manager)).json()
    assert listed["total"] == 2
    item = listed["items"][0]
    assert item["target"]["type"] == "approved_target"
    assert item["target"]["source"]["label"] == "SYNTHETIC"
    assert item["lastSales"]["type"] == "actual_sales"
    own = (await client.get(f"/plans/{plan_id}/targets", headers=salesman)).json()
    assert [t["shopCode"] for t in own["items"]] == ["a"]  # territory a only

    target = next(t for t in listed["items"] if t["shopCode"] == "a")
    url = f"/plans/{plan_id}/targets/{target['id']}"
    detail = await client.get(url, headers=manager)
    assert detail.headers["etag"] == '"1"'
    body = detail.json()
    assert sum(step["value"] for step in body["ledger"]) == pytest.approx(7.0)
    assert body["cardEn"].startswith("Target 7 pieces of Test Powder")
    assert "লক্ষ্য" in body["cardBn"]

    change = {"value": 12, "reason": "new display shelf"}
    assert (await client.post(f"{url}/override", headers=manager, json=change)).status_code == 428
    stale = manager | {"If-Match": '"5"'}
    assert (await client.post(f"{url}/override", headers=stale, json=change)).status_code == 412
    blocked = salesman | {"If-Match": '"1"'}
    assert (await client.post(f"{url}/override", headers=blocked, json=change)).status_code == 403
    no_reason = {"value": 12, "reason": ""}
    fresh = manager | {"If-Match": '"1"'}
    assert (await client.post(f"{url}/override", headers=fresh, json=no_reason)).status_code == 422

    done = await client.post(f"{url}/override", headers=fresh, json=change)
    assert done.status_code == 200, done.text
    assert done.headers["etag"] == '"2"'
    result = done.json()
    assert result["target"]["value"] == 12 and result["overridden"]
    assert result["overrideReason"] == "new display shelf"
    assert sum(step["value"] for step in result["ledger"]) == pytest.approx(12.0)
    again = await client.post(f"{url}/override", headers=fresh, json=change)
    assert again.status_code == 412  # the etag moved on

    async with sessions() as s:
        steps = await s.scalars(select(m.TargetLedgerStep).order_by(m.TargetLedgerStep.position))
        steps = [x for x in steps if str(x.target_id) == target["id"]]
        entry = await s.scalar(select(m.AuditLog).where(m.AuditLog.entity_id == target["id"]))
    assert [x.step for x in steps][-1] == "manual_override" and steps[-1].reason
    assert entry.action == "target.override" and entry.before["value"] == 7.0

    kpis = (await client.get(f"/plans/{plan_id}/kpis", headers=manager)).json()
    assert kpis["totalUnits"]["value"] == 17 and kpis["overrides"] == 1

    reason = {"reason": "ready"}
    assert (
        await client.post(f"/plans/{plan_id}/approve", headers=manager, json=reason)
    ).status_code == 409
    submitted = await client.post(f"/plans/{plan_id}/submit", headers=manager, json=reason)
    assert submitted.json()["status"] == "pending_approval"
    locked = await client.post(
        f"{url}/override", headers=manager | {"If-Match": '"2"'}, json=change
    )
    assert locked.status_code == 409
    assert (
        await client.post(f"/plans/{plan_id}/approve", headers=salesman, json=reason)
    ).status_code == 403
    approved = await client.post(f"/plans/{plan_id}/approve", headers=manager, json=reason)
    assert approved.json()["status"] == "approved"
    published = await client.post(f"/plans/{plan_id}/publish", headers=manager, json=reason)
    assert published.json()["status"] == "published"

    restored = await client.post(f"/plans/{plan_id}/restore", headers=manager, json=reason)
    assert restored.status_code == 201
    copy = restored.json()
    assert copy["status"] == "draft" and copy["parentId"] == plan_id and copy["hasTargets"]
    compared = await client.get(f"/plans/{plan_id}/compare?other={copy['id']}", headers=manager)
    assert compared.json()["changedTargets"] == 0  # the override travelled with the copy
    copied = (await client.get(f"/plans/{copy['id']}/targets?shop=a", headers=manager)).json()
    assert copied["items"][0]["target"]["value"] == 12 and copied["items"][0]["etag"] == 1

    fair = (await client.get(f"/plans/{plan_id}/fairness", headers=manager)).json()
    assert {row["salesman"] for row in fair} == {"T-a", "T-b"}


async def test_other_tenant_cannot_see_a_plan(api, files):
    client, sessions = api
    one, two = await make_tenant(sessions), await make_tenant(sessions)
    plan_id = await new_plan(client, await sign_in(client, one["manager"]), files)
    other = await sign_in(client, two["manager"])
    assert (await client.get(f"/plans/{plan_id}", headers=other)).status_code == 404
    assert (await client.get(f"/plans/{plan_id}/targets", headers=other)).status_code == 404
    assert (await client.get("/plans", headers=other)).json()["total"] == 0
    huge = await client.get("/plans?page=99999999999", headers=other)
    assert huge.status_code == 422  # not a database overflow (500)
    assert huge.headers["content-type"].startswith("application/problem+json")


async def test_parameter_change_needs_a_manager_and_is_audited(api):
    client, sessions = api
    who = await make_tenant(sessions)
    async with sessions.begin() as s:
        s.add(
            m.Parameter(
                tenant_id=who["tenant"].id,
                key="fuel",
                value={"v": 110.0},
                unit="BDT per litre",
                source="BPC price list",
                tag="VERIFIED",
            )
        )
    manager = await sign_in(client, who["manager"])
    salesman = await sign_in(client, who["salesman"])
    change = {"value": 120.0, "reason": "price rise"}
    assert (await client.get("/parameters", headers=salesman)).status_code == 403
    assert (
        await client.patch("/parameters/fuel", headers=salesman, json=change)
    ).status_code == 403
    assert (await client.patch("/parameters/none", headers=manager, json=change)).status_code == 404
    response = await client.patch("/parameters/fuel", headers=manager, json=change)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["value"]["value"] == 120.0 and body["tag"] == "ASSUMPTION"
    assert "price rise" in body["sourceText"]
    audit = (await client.get("/audit?entityType=parameter", headers=manager)).json()
    assert audit["items"][0]["before"]["value"] == 110.0
    assert audit["items"][0]["reason"] == "price rise"


async def test_result_panels_come_from_the_callers_tenant(api, files):
    client, sessions = api
    one, two = await make_tenant(sessions), await make_tenant(sessions)
    folder = files / "data" / "results" / str(one["tenant"].id)
    (folder / "network").mkdir(parents=True)
    (folder / "trucks").mkdir(parents=True)
    pd.DataFrame(
        {"kind": ["A", "B"], "cost": [10.0, 12.0], "service": [0.99, 0.98], "risk": [1.0, 2.0],
         "working_capital": [5.0, 9.0], "control": [4.0, 2.0], "co2": [1.0, 2.0],
         "source_label": "SYNTHETIC"}
    ).to_parquet(folder / "network" / "decision_table.parquet")  # fmt: skip
    (folder / "trucks" / "lane_forecast.csv").write_text("origin,destination\nx,y\n")
    first = await sign_in(client, one["manager"])
    second = await sign_in(client, two["manager"])

    ranked = await client.post("/network/topsis", headers=first, json={"weights": {}})
    assert ranked.json()["ranking"][0]["kind"] == "A"  # dominates B on every criterion
    bad = await client.post("/network/topsis", headers=first, json={"weights": {"taste": 1}})
    assert bad.status_code == 422
    csv = await client.get("/trucks/lane-forecast", headers=first)
    assert csv.headers["content-type"].startswith("text/csv") and "x,y" in csv.text
    assert (
        await client.post("/network/topsis", headers=second, json={"weights": {}})
    ).status_code == 404
    assert (await client.get("/trucks/lane-forecast", headers=second)).status_code == 404


async def test_long_work_returns_a_job(api):
    client, sessions = api
    who = await make_tenant(sessions)
    manager = await sign_in(client, who["manager"])
    salesman = await sign_in(client, who["salesman"])
    for path, kind in (
        ("/forecasts/run", "forecast"),
        ("/network/scenarios/run", "network"),
        ("/beats/optimize", "optimize_routes"),
        ("/trucks/plan", "trucks"),
    ):
        assert (await client.post(path, headers=salesman)).status_code == 403
        response = await client.post(path, headers=manager)
        assert response.status_code == 202, (path, response.text)
        job = await read_job(sessions, UUID(response.json()["jobId"]))
        assert job.kind == kind and job.status == "queued"


async def test_pipeline_job_refuses_other_tenants_and_can_be_cancelled(api, monkeypatch):
    client, sessions = api
    who = await make_tenant(sessions)
    headers = await sign_in(client, who["manager"])
    handlers.install()
    response = await client.post("/trucks/plan", headers=headers)
    job_id = UUID(response.json()["jobId"])
    assert await worker.run_one(sessions)
    job = await read_job(sessions, job_id)
    assert job.status == "failed" and job.error["detail"] == "PermissionError"

    # A running child process stops when the job is cancelled.
    monkeypatch.setattr(handlers, "TENANT", who["tenant"].name)
    monkeypatch.setattr(handlers, "CHECK_S", 0.2)
    monkeypatch.setitem(
        handlers.STEPS, "trucks", [("sleeping", ["-c", "import time; time.sleep(120)"])]
    )
    monkeypatch.setitem(worker.HANDLERS, "trucks", handlers.pipeline("trucks"))
    job_id = UUID((await client.post("/trucks/plan", headers=headers)).json()["jobId"])

    async def cancel_soon():
        await asyncio.sleep(1.0)
        await client.post(f"/jobs/{job_id}/cancel", headers=headers)

    started = asyncio.get_running_loop().time()
    await asyncio.gather(worker.run_one(sessions), cancel_soon())
    assert asyncio.get_running_loop().time() - started < 60
    assert (await read_job(sessions, job_id)).status == "cancelled"
