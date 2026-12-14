"""Database tests. They use a throwaway database named smartsales_test, created and dropped here.

Server: TEST_DATABASE_URL, else DATABASE_URL_DIRECT from .env. Skipped if neither is set.
"""

import asyncio
import os
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
import pytest_asyncio
from alembic.config import Config
from dotenv import dotenv_values
from sqlalchemy import func, select, text, update
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError

from alembic import command
from smartsales_api.db import models as m
from smartsales_api.db.engine import make_engine
from smartsales_api.jobs import worker
from smartsales_api.main import app
from smartsales_api.security.scope import Forbidden, scoped
from smartsales_api.security.tokens import hash_password
from smartsales_api.services.auth import principal_for
from smartsales_api.settings import Settings, get_settings

ROOT = Path(__file__).resolve().parents[1]
NAME = "smartsales_test"
PASSWORD = "correct horse battery"


async def _admin(url: str, *statements: str) -> None:
    engine = make_engine(url)
    async with engine.connect() as connection:
        connection = await connection.execution_options(isolation_level="AUTOCOMMIT")
        for statement in statements:
            await connection.execute(text(statement))
    await engine.dispose()


@pytest.fixture(scope="module")
def test_url():
    server = os.environ.get("TEST_DATABASE_URL") or dotenv_values(ROOT / ".env").get(
        "DATABASE_URL_DIRECT"
    )
    if not server:
        pytest.skip("no database: set TEST_DATABASE_URL")
    url = make_url(server).set(database=NAME).render_as_string(hide_password=False)
    drop = f"DROP DATABASE IF EXISTS {NAME} WITH (FORCE)"
    asyncio.run(_admin(server, drop, f"CREATE DATABASE {NAME}"))
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "apps" / "api" / "alembic"))
    config.attributes["url"] = url
    command.upgrade(config, "head")
    yield url
    asyncio.run(_admin(server, drop))


@pytest_asyncio.fixture
async def api(test_url, monkeypatch):
    monkeypatch.setitem(Settings.model_config, "env_file", None)
    for name in ("KAGGLE_API_TOKEN", "SEED_PASSWORD"):
        monkeypatch.setenv(name, "unused")
    monkeypatch.setenv("DATABASE_URL", test_url)
    monkeypatch.setenv("DATABASE_URL_DIRECT", test_url)
    monkeypatch.setenv("JWT_SECRET", "test-secret-" * 4)
    monkeypatch.setenv("DB_STATEMENT_CACHE_SIZE", "100")  # not pooled, so safe; fewer round trips
    get_settings.cache_clear()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="https://test/api/v1") as client:
            # The worker takes the oldest queued job, so clear what earlier tests left behind.
            async with app.state.sessions.begin() as session:
                await session.execute(update(m.Job).values(status="cancelled"))
            yield client, app.state.sessions
    get_settings.cache_clear()


async def make_tenant(sessions):
    """A tenant with a manager, a salesman and two territories of one shop each."""
    tag = uuid4().hex[:8]
    async with sessions.begin() as s:
        tenant = m.Tenant(name=f"t-{tag}")
        district = m.District(name=f"d-{tag}", division="x", population=1, source_label="SYNTHETIC")
        s.add_all([tenant, district])
        await s.flush()
        users = {
            role: m.User(
                tenant_id=tenant.id,
                email=f"{role}-{tag}@test",
                name=role,
                password_hash=hash_password(PASSWORD),
                roles=[role],
            )
            for role in ("manager", "salesman")
        }
        territories = [
            m.Territory(tenant_id=tenant.id, name=n, district_id=district.id) for n in ("a", "b")
        ]
        shops = [
            m.Shop(
                tenant_id=tenant.id,
                code=n,
                district_id=district.id,
                visits_per_month=4,
                visits_source="ASSUMPTION default",
                gps_quality="missing",
                source_label="SYNTHETIC",
            )
            for n in ("a", "b")
        ]
        s.add_all([*users.values(), *territories, *shops])
        await s.flush()
        s.add_all(
            [
                *[
                    m.TerritoryShop(tenant_id=tenant.id, territory_id=t.id, shop_id=shop.id)
                    for t, shop in zip(territories, shops, strict=True)
                ],
                m.UserTerritoryScope(
                    tenant_id=tenant.id,
                    user_id=users["salesman"].id,
                    territory_id=territories[0].id,
                ),
            ]
        )
    return {"tenant": tenant, "territories": territories} | users


async def sign_in(client, user):
    response = await client.post("/auth/login", json={"email": user.email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['accessToken']}"}


async def add_job(sessions, user, kind="forecast", **values):
    async with sessions.begin() as s:
        job = m.Job(tenant_id=user.tenant_id, created_by=user.id, kind=kind, **values)
        s.add(job)
    return job.id


async def read_job(sessions, job_id):
    async with sessions() as s:
        return await s.get_one(m.Job, job_id)


async def test_login_me_refresh_and_reuse_detection(api):
    client, sessions = api
    who = await make_tenant(sessions)
    headers = await sign_in(client, who["salesman"])
    me = (await client.get("/auth/me", headers=headers)).json()
    assert me["roles"] == ["salesman"]
    assert me["tenant"]["name"] == who["tenant"].name
    assert me["permissions"] == ["target.view", "territory.view"]
    assert me["territoryScope"] == [str(who["territories"][0].id)]

    first = client.cookies["refresh_token"]
    assert (await client.post("/auth/refresh")).status_code == 200
    second = client.cookies["refresh_token"]
    assert second != first
    client.cookies.clear()
    reused = await client.post("/auth/refresh", headers={"Cookie": f"refresh_token={first}"})
    assert reused.status_code == 401
    stolen = await client.post("/auth/refresh", headers={"Cookie": f"refresh_token={second}"})
    assert stolen.status_code == 401  # the whole family is revoked


async def test_logout_ends_the_session(api):
    client, sessions = api
    who = await make_tenant(sessions)
    await sign_in(client, who["manager"])
    token = client.cookies["refresh_token"]
    assert (await client.post("/auth/logout")).status_code == 204
    again = await client.post("/auth/refresh", headers={"Cookie": f"refresh_token={token}"})
    assert again.status_code == 401


async def test_errors_are_problem_json_and_do_not_echo_input(api):
    client, sessions = api
    who = await make_tenant(sessions)
    wrong = await client.post(
        "/auth/login", json={"email": who["manager"].email, "password": "nope"}
    )
    assert wrong.status_code == 401
    assert wrong.headers["content-type"] == "application/problem+json"
    assert wrong.json()["traceId"] == wrong.headers["x-trace-id"]
    invalid = await client.post("/auth/login", json={"email": "a", "password": "secret" * 100})
    assert invalid.status_code == 422
    assert "secretsecret" not in invalid.text
    assert (await client.get("/auth/me")).status_code == 401


async def test_salesman_cannot_read_another_territory(api):
    _, sessions = api
    who = await make_tenant(sessions)
    async with sessions() as s:
        salesman = await principal_for(s, who["salesman"].id)
        manager = await principal_for(s, who["manager"].id)
        for principal, expected in ((salesman, ["a"]), (manager, ["a", "b"])):
            shops = await s.scalars(scoped(m.Shop, principal).order_by(m.Shop.code))
            assert [x.code for x in shops] == expected
            names = await s.scalars(scoped(m.Territory, principal).order_by(m.Territory.name))
            assert [x.name for x in names] == expected
        other = scoped(m.Territory, salesman).where(m.Territory.id == who["territories"][1].id)
        assert await s.scalar(other) is None
        with pytest.raises(Forbidden):
            scoped(m.Parameter, salesman)


async def test_cross_tenant_access_is_refused(api):
    client, sessions = api
    ours, theirs = await make_tenant(sessions), await make_tenant(sessions)
    job_id = await add_job(sessions, theirs["manager"])
    headers = await sign_in(client, ours["manager"])
    assert (await client.get(f"/jobs/{job_id}", headers=headers)).status_code == 404
    assert (await client.post(f"/jobs/{job_id}/cancel", headers=headers)).status_code == 404
    assert (await client.get(f"/jobs/{job_id}/events", headers=headers)).status_code == 404
    assert (await client.get("/jobs", headers=headers)).json()["total"] == 0
    assert (await read_job(sessions, job_id)).status == "queued"


@pytest.mark.parametrize(
    "statement",
    ["UPDATE audit_log SET reason = 'x'", "DELETE FROM audit_log", "TRUNCATE audit_log"],
)
async def test_audit_log_is_append_only(api, statement):
    _, sessions = api
    async with sessions.begin() as s:
        s.add(
            m.AuditLog(
                tenant_id=uuid4(),
                actor_name="a",
                actor_role="owner",
                action="test",
                entity_type="t",
                entity_id="1",
            )
        )
    with pytest.raises(DBAPIError, match="append-only"):
        async with sessions.begin() as s:
            await s.execute(text(statement))


async def test_cancel_queued_and_running_job(api, monkeypatch):
    client, sessions = api
    who = await make_tenant(sessions)
    headers = await sign_in(client, who["manager"])

    queued = await add_job(sessions, who["manager"])
    response = await client.post(f"/jobs/{queued}/cancel", headers=headers)
    assert response.json()["status"] == "cancelled"

    reached = []

    async def handler(ctx):
        await ctx.stage("first", 0.3)
        reached.append("first")
        answer = await client.post(f"/jobs/{ctx.job_id}/cancel", headers=headers)
        assert answer.json()["status"] == "cancelling"
        await ctx.stage("second", 0.6)
        reached.append("second")

    monkeypatch.setitem(worker.HANDLERS, "forecast", handler)
    running = await add_job(sessions, who["manager"])
    assert await worker.run_one(sessions)
    job = await read_job(sessions, running)
    assert (job.status, job.stage, reached) == ("cancelled", "first", ["first"])
    events = await client.get(f"/jobs/{running}/events", headers=headers)
    assert '"status":"cancelled"' in events.text
    assert not await worker.run_one(sessions)


async def test_job_outcomes(api, monkeypatch):
    _, sessions = api
    who = await make_tenant(sessions)

    async def good(ctx):
        return {"type": "forecast", "id": "1"}

    async def fallback(ctx):
        return {"fallback": True}

    async def slow(ctx):
        await asyncio.sleep(5)

    async def broken(ctx):
        raise ValueError("boom")

    for handler, limit, status in (
        (good, 60, "succeeded"),
        (fallback, 60, "succeeded_with_fallback"),
        (slow, 1, "failed"),
        (broken, 60, "failed"),
        (None, 60, "failed"),
    ):
        if handler:
            monkeypatch.setitem(worker.HANDLERS, "forecast", handler)
        else:
            monkeypatch.delitem(worker.HANDLERS, "forecast")
        job_id = await add_job(sessions, who["manager"], time_limit_s=limit)
        assert await worker.run_one(sessions)
        job = await read_job(sessions, job_id)
        assert job.status == status, job.error
        assert job.finished_at is not None


async def test_stale_running_job_is_failed(api):
    _, sessions = api
    who = await make_tenant(sessions)
    stale = await add_job(sessions, who["manager"], status="running")
    fresh = await add_job(sessions, who["manager"], status="running")
    async with sessions.begin() as s:
        await s.execute(
            update(m.Job)
            .where(m.Job.id == stale)
            .values(heartbeat_at=func.now() - timedelta(minutes=5))
        )
        await s.execute(update(m.Job).where(m.Job.id == fresh).values(heartbeat_at=func.now()))
    await worker.fail_stale(sessions)
    assert (await read_job(sessions, stale)).status == "failed"
    assert (await read_job(sessions, fresh)).status == "running"
    async with sessions() as s:
        assert await s.scalar(select(m.Job.status).where(m.Job.id == fresh)) == "running"
