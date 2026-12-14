"""Job handlers: each runs pipeline scripts in a child process, checking for cancel requests.

The pipelines build the demo tenant's data (Kohinoor Demo); other tenants get a clear failure.
"""

import asyncio
import sys
from typing import Any

from sqlalchemy import select

from smartsales_api.db import models as m
from smartsales_api.jobs.worker import HANDLERS, Cancelled, JobContext
from smartsales_api.services.parameters import TENANT
from smartsales_api.settings import ROOT

CHECK_S = 5.0
LOAD = ["pipelines/load_results.py"]
STEPS: dict[str, list[tuple[str, list[str]]]] = {
    "forecast": [("forecasting", ["pipelines/train_forecast.py", "--reuse"]), ("loading", LOAD)],
    "network": [("comparing models", ["pipelines/compare_distribution.py"]), ("loading", LOAD)],
    "optimize_routes": [("planning beats", ["pipelines/plan_beats.py"]), ("loading", LOAD)],
    "trucks": [("planning trucks", ["pipelines/plan_trucks.py"]), ("loading", LOAD)],
}


async def run_script(ctx: JobContext, stage: str, progress: float, args: list[str]) -> None:
    process = await asyncio.create_subprocess_exec(
        sys.executable, *args, cwd=ROOT,
        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
    )  # fmt: skip
    try:
        while True:
            try:
                await asyncio.wait_for(process.wait(), CHECK_S)
                break
            except TimeoutError:
                await ctx.stage(stage, progress)  # raises Cancelled when asked to stop
    except (Cancelled, asyncio.CancelledError):
        process.kill()
        await process.wait()
        raise
    if process.returncode:
        assert process.stderr is not None
        tail = (await process.stderr.read())[-300:].decode(errors="replace").strip()
        last = tail.splitlines()[-1] if tail else "no message"
        raise RuntimeError(f"{args[0]} stopped with code {process.returncode}: {last}")


async def demo_only(ctx: JobContext) -> None:
    async with ctx.sessions() as session:
        name = await session.scalar(select(m.Tenant.name).where(m.Tenant.id == ctx.tenant_id))
    if name != TENANT:
        raise PermissionError("The planning pipelines run only for the demo tenant.")


def pipeline(kind: str) -> Any:
    async def handler(ctx: JobContext) -> dict[str, Any]:
        await demo_only(ctx)
        steps = STEPS[kind]
        for i, (stage, args) in enumerate(steps):
            await ctx.stage(stage, i / len(steps))
            await run_script(ctx, stage, i / len(steps), args)
        return {"kind": kind}

    return handler


async def allocate(ctx: JobContext) -> dict[str, Any]:
    await demo_only(ctx)
    plan_id = str(ctx.params["planId"])
    await ctx.stage("allocating", 0.0)
    await run_script(ctx, "allocating", 0.0, ["pipelines/allocate_plan.py", "--plan", plan_id])
    return {"planId": plan_id}


def install() -> None:
    for kind in STEPS:
        HANDLERS[kind] = pipeline(kind)
    HANDLERS["allocate"] = allocate
