"""B12 frontend read models: config plan, overview, plan approvals and checklist, shops,
salesmen, territory detail, a salesman's day, and profile preferences."""

import pytest
import test_b4
from test_b4 import make_tenant, sign_in
from test_b10 import add_product, files, new_plan  # noqa: F401  (files is a fixture)

from smartsales_api.db import models as m

pytestmark = pytest.mark.filterwarnings("ignore::DeprecationWarning")
test_url, api = test_b4.test_url, test_b4.api


async def link_salesman(sessions, who):
    """Salesman row for the salesman user, owning territory a."""
    async with sessions.begin() as s:
        row = m.Salesman(tenant_id=who["tenant"].id, name="Sal", user_id=who["salesman"].id,
                         source_label="SYNTHETIC")  # fmt: skip
        s.add(row)
        await s.flush()
        territory = await s.get(m.Territory, who["territories"][0].id)
        territory.salesman_id = row.id


async def test_overview_checklist_and_approvals(api, files):  # noqa: F811
    client, sessions = api
    who = await make_tenant(sessions)
    await add_product(sessions, who["tenant"].id)
    manager = await sign_in(client, who["manager"])
    plan_id = await new_plan(client, manager, files)

    config = (await client.get("/config", headers=manager)).json()
    assert config["currentPlanId"] == plan_id

    overview = (await client.get("/reports/overview", headers=manager)).json()
    assert overview["planId"] == plan_id and overview["planStatus"] == "draft"
    assert overview["totalTarget"]["value"] == pytest.approx(12.0)
    assert overview["totalTarget"]["source"]["label"] == "SYNTHETIC"
    assert overview["shopsWithTarget"] == 2 and overview["plansAwaitingApproval"] == 0

    checklist = (await client.get(f"/plans/{plan_id}/checklist", headers=manager)).json()
    by_key = {c["key"]: c for c in checklist}
    assert by_key["targets_ready"] == {"key": "targets_ready", "ok": True, "count": 2}
    assert by_key["overrides_have_reason"]["ok"]

    sent = await client.post(f"/plans/{plan_id}/submit", headers=manager, json={"reason": "ready"})
    assert sent.status_code == 200, sent.text
    steps = (await client.get(f"/plans/{plan_id}/approvals", headers=manager)).json()
    assert [s["action"] for s in steps] == ["create", "submit"]
    assert steps[-1]["fromStatus"] == "draft" and steps[-1]["toStatus"] == "pending_approval"
    assert steps[-1]["reason"] == "ready"
    overview = (await client.get("/reports/overview", headers=manager)).json()
    assert overview["plansAwaitingApproval"] == 1


async def test_shops_salesmen_and_territory_follow_scope(api):
    client, sessions = api
    who = await make_tenant(sessions)
    await link_salesman(sessions, who)
    manager = await sign_in(client, who["manager"])
    salesman = await sign_in(client, who["salesman"])
    a, b = (str(t.id) for t in who["territories"])

    every = (await client.get("/shops", headers=manager)).json()
    assert every["total"] == 2
    own = (await client.get("/shops", headers=salesman)).json()
    assert [s["code"] for s in own["items"]] == ["a"]
    assert own["items"][0]["territoryId"] == a and own["items"][0]["territory"] == "a"
    assert own["items"][0]["location"] is None  # gps missing
    other_shop = next(s["id"] for s in every["items"] if s["code"] == "b")
    assert (await client.get(f"/shops/{other_shop}", headers=salesman)).status_code == 404
    filtered = (await client.get(f"/shops?territory={b}", headers=manager)).json()
    assert [s["code"] for s in filtered["items"]] == ["b"]

    assert (await client.get(f"/territories/{a}", headers=salesman)).json()["name"] == "a"
    assert (await client.get(f"/territories/{b}", headers=salesman)).status_code == 404

    listed = (await client.get("/salesmen", headers=manager)).json()
    assert listed["total"] == 1
    assert [t["name"] for t in listed["items"][0]["territories"]] == ["a"]


async def test_today_needs_a_linked_salesman(api, files):  # noqa: F811
    client, sessions = api
    who = await make_tenant(sessions)
    await add_product(sessions, who["tenant"].id)
    manager = await sign_in(client, who["manager"])
    assert (await client.get("/me/today", headers=manager)).status_code == 404
    await link_salesman(sessions, who)
    salesman = await sign_in(client, who["salesman"])
    day = await client.get("/me/today", headers=salesman)
    assert day.status_code == 200, day.text
    body = day.json()
    assert body["salesman"] == "Sal" and [t["name"] for t in body["territories"]] == ["a"]
    assert body["beat"] is None and body["monthTarget"] is None  # no beats, no plan yet


async def test_profile_preferences(api):
    client, sessions = api
    who = await make_tenant(sessions)
    manager = await sign_in(client, who["manager"])
    done = await client.patch("/auth/me", headers=manager, json={"locale": "bn"})
    assert done.status_code == 200 and done.json()["locale"] == "bn"
    assert (await client.get("/auth/me", headers=manager)).json()["locale"] == "bn"
    bad = await client.patch("/auth/me", headers=manager, json={"locale": "fr"})
    assert bad.status_code == 422
