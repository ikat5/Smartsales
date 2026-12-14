"""Sign in as the demo manager, call every dashboard endpoint and check that each answer has data
and that every number carries a source label.

Run: uv run python scripts/demo_smoke.py   (after scripts/run_demo_pipeline.py; uses the app
in-process with the database in .env; prints no secrets)
"""

import asyncio
import sys
import time
from typing import Any

import httpx

from smartsales_api.main import app
from smartsales_api.settings import get_settings

LABELS = {"PUBLIC_DATASET", "PUBLIC_BENCHMARK", "SYNTHETIC", "ASSUMPTION", "PARTNER"}


def numbers(body: Any) -> list[dict[str, Any]]:
    """Every Measured value in a response."""
    found = []
    if isinstance(body, dict):
        if {"value", "unit", "type", "period", "source"} <= body.keys():
            found.append(body)
        for value in body.values():
            found += numbers(value)
    elif isinstance(body, list):
        for value in body:
            found += numbers(value)
    return found


def labelled(body: Any) -> bool:
    """A label somewhere in the answer: a Measured source, a label field, or GeoJSON properties."""
    text = str(body)
    return any(label in text for label in LABELS)


async def run() -> int:
    password = get_settings().seed_password.get_secret_value()
    failures = 0
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport, base_url="https://demo/api/v1", timeout=300
        ) as client:
            login = await client.post(
                "/auth/login", json={"email": "manager@kohinoor.demo", "password": password}
            )
            if login.status_code != 200:
                print(f"login failed: {login.status_code}")
                return 1
            headers = {"Authorization": f"Bearer {login.json()['accessToken']}"}
            plan = (await client.get("/plans", headers=headers)).json()["items"][-1]["id"]
            scenario = (await client.get("/network/scenarios", headers=headers)).json()[0]["id"]
            month = (await client.get("/forecasts?pageSize=1", headers=headers)).json()["items"][0][
                "month"
            ]
            paths = [
                "/parameters", "/products", "/datasets",
                "/forecasts?product=1&district=Rangpur", "/forecasts/leaderboard",
                f"/forecasts/drivers?product=1&district=Rangpur&month={month}",
                f"/forecasts/map?product=1&month={month}",
                f"/plans/{plan}/kpis", f"/plans/{plan}/targets?nonzero=true",
                f"/plans/{plan}/salesman-targets", f"/plans/{plan}/fairness",
                "/network/scenarios", f"/network/scenarios/{scenario}/flows",
                "/network/waterfall?kind=A", "/network/tornado", "/network/montecarlo",
                "/network/frontier", "/network/zones",
                "/territories", "/beats", "/beats/metrics", "/beats/deferred",
                "/trucks/kpis", "/trucks/lanes", "/trucks/load-plans",
            ]  # fmt: skip
            for path in paths:
                started = time.monotonic()
                response = await client.get(path, headers=headers)
                body = response.json() if response.status_code == 200 else None
                items = body.get("items", body) if isinstance(body, dict) else body
                problems = []
                if response.status_code != 200:
                    problems.append(f"status {response.status_code}")
                elif not items:
                    problems.append("empty")
                elif not labelled(body):
                    problems.append("no source label")
                bad = [n for n in numbers(body) if n["source"]["label"] not in LABELS]
                if bad:
                    problems.append(f"{len(bad)} numbers without a valid label")
                failures += bool(problems)
                status = "FAIL " + ", ".join(problems) if problems else "ok"
                print(f"{status:<28} {time.monotonic() - started:5.1f}s  {path}")
            csv = await client.get("/trucks/lane-forecast", headers=headers)
            ok = csv.status_code == 200 and "SYNTHETIC" in csv.text
            failures += not ok
            print(f"{'ok' if ok else 'FAIL':<28}         /trucks/lane-forecast")
    print("all good" if not failures else f"{failures} failed")
    return int(failures > 0)


if __name__ == "__main__":
    sys.exit(asyncio.run(run()))
