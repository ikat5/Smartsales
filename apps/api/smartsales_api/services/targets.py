"""F2 shop targets. A plan's computed targets live in data/plans/<plan id>/targets.parquet;
manual overrides live in the database (targets, target_ledger_steps) and win over the file."""

from typing import Any
from uuid import UUID

import numpy as np
import pandas as pd
from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from smartsales.targets import ledger as steps
from smartsales.targets import salesmen
from smartsales_api.db import models as m
from smartsales_api.schemas import plans as s
from smartsales_api.schemas.values import measured, month
from smartsales_api.security.scope import Principal, scoped
from smartsales_api.services import audit, results

SHAP_NOTE = (
    "Reasons explain the shop potential model, which was trained on company target projections "
    "(PUBLIC_DATASET), not on sales."
)


async def plan(session: AsyncSession, who: Principal, plan_id: UUID) -> m.PlanVersion:
    row = await session.scalar(scoped(m.PlanVersion, who).where(m.PlanVersion.id == plan_id))
    if row is None:
        raise HTTPException(404, "No such plan version.")
    return row


async def visible_codes(session: AsyncSession, who: Principal) -> set[str] | None:
    """Shop codes a territory-limited user may see; None means all."""
    if who.territory_ids is None:
        return None
    shops = scoped(m.Shop, who).with_only_columns(m.Shop.code)
    return set(await session.scalars(shops))


async def overrides(session: AsyncSession, who: Principal, plan_id: UUID) -> pd.DataFrame:
    stmt = (
        scoped(m.Target, who)
        .where(m.Target.plan_version_id == plan_id)
        .outerjoin(
            m.TargetLedgerStep,
            (m.TargetLedgerStep.target_id == m.Target.id)
            & (m.TargetLedgerStep.step == "manual_override"),
        )
        .with_only_columns(m.Target.id, m.Target.value, m.Target.etag, m.TargetLedgerStep.reason)
    )
    rows = (await session.execute(stmt)).all()
    return pd.DataFrame(
        [(str(r[0]), r[1], r[2], r[3]) for r in rows],
        columns=["target_id", "value", "etag", "reason"],
    )


async def table(session: AsyncSession, who: Principal, plan_id: UUID) -> pd.DataFrame:
    """The plan's targets the caller may see, overrides applied, with an etag column."""
    base = results.plan_targets(plan_id)
    if base is None:
        raise HTTPException(409, "This plan has no targets yet. Run the allocation first.")
    codes = await visible_codes(session, who)
    out = base if codes is None else base[base["shop_code"].isin(codes)]
    out = out.assign(etag=1, override_reason=out["override_reason"])
    found = await overrides(session, who, plan_id)
    if not found.empty:
        found = found.set_index("target_id")
        hit = out["target_id"].isin(found.index)
        ids = out.loc[hit, "target_id"]
        computed = out.loc[hit, steps.STEPS[:-1]].sum(axis=1)
        out = out.copy()
        out.loc[hit, "final"] = ids.map(found["value"]).to_numpy()
        out.loc[hit, "manual_override"] = out.loc[hit, "final"] - computed
        out.loc[hit, "etag"] = ids.map(found["etag"]).to_numpy()
        out.loc[hit, "override_reason"] = ids.map(found["reason"]).to_numpy()
    return out


def _target(row: Any) -> s.ShopTarget:
    period = month(pd.Timestamp(row["month"]).date())
    return s.ShopTarget(
        id=row["target_id"], shop_code=row["shop_code"], district=row["district"],
        distributor=row["distributor"],
        salesman=None if pd.isna(row["salesman"]) else row["salesman"],
        product=int(row["sku_id"]), potential=float(row["potential"]), etag=int(row["etag"]),
        overridden=bool(row["manual_override"] != 0),
        target=measured(row["final"], row["unit"], "approved_target", period,
                        row["source_label"], f"plan:{row['target_id']}"),
        last_sales=measured(row["last"], row["unit"], "actual_sales", period, "SYNTHETIC",
                            "mean of the last 3 months, synthetic shop sales"),
    )  # fmt: skip


def page(
    frame: pd.DataFrame, filters: dict[str, Any], number: int, size: int
) -> tuple[list[s.ShopTarget], int]:
    for column in ("district", "salesman", "shop_code"):
        if filters.get(column):
            frame = frame[frame[column] == filters[column]]
    if filters.get("product"):
        frame = frame[frame["sku_id"] == filters["product"]]
    if filters.get("nonzero"):
        frame = frame[frame["final"] > 0]
    chunk = frame.sort_values(["district", "shop_code", "sku_id"]).iloc[
        (number - 1) * size : number * size
    ]
    return [_target(r) for r in chunk.to_dict("records")], len(frame)


def _row(frame: pd.DataFrame, target_id: UUID) -> dict[str, Any]:
    rows = frame[frame["target_id"] == str(target_id)]
    if rows.empty:
        raise HTTPException(404, "No such target in this plan.")
    return dict(rows.iloc[0].to_dict())


def detail(
    frame: pd.DataFrame, target_id: UUID, product_name: str, tenant_id: UUID
) -> s.TargetDetail:
    row = _row(frame, target_id)
    shap = results.frame(tenant_id, "targets", "target_shap")
    found = [] if shap is None else shap[shap["shop_code"] == row["shop_code"]].to_dict("records")
    series = pd.Series(row)
    return s.TargetDetail(
        **_target(row).model_dump(),
        ledger=[s.LedgerStep(position=i + 1, step=k, value=float(row[k]))
                for i, k in enumerate(steps.STEPS)],
        override_reason=None if pd.isna(row["override_reason"]) else row["override_reason"],
        card_en=steps.card(series, product_name, "en"),
        card_bn=steps.card(series, product_name, "bn"),
        reasons=[s.ShapReason(**r) for r in found],
        reasons_note=SHAP_NOTE,
    )  # fmt: skip


async def override(
    session: AsyncSession,
    who: Principal,
    plan_row: m.PlanVersion,
    target_id: UUID,
    body: s.OverrideRequest,
    if_match: str | None,
) -> int:
    """Set one target by hand; returns the new etag."""
    if plan_row.status != "draft":
        raise HTTPException(409, "Only a draft plan can be changed.")
    if if_match is None:
        raise HTTPException(428, "Send If-Match with the target's etag.")
    frame = await table(session, who, plan_row.id)
    row = _row(frame, target_id)
    if if_match.strip('W/"') != str(row["etag"]):
        raise HTTPException(412, "The target changed since you read it. Reload and try again.")
    shop_id = await session.scalar(
        select(m.Shop.id).where(m.Shop.tenant_id == who.tenant_id, m.Shop.code == row["shop_code"])
    )
    product_id = await session.scalar(
        select(m.Product.id).where(
            m.Product.tenant_id == who.tenant_id, m.Product.sku_no == int(row["sku_id"])
        )
    )
    if shop_id is None or product_id is None:
        raise HTTPException(409, "The shop or product is not in the database.")
    existing = await session.get(m.Target, target_id, with_for_update=True)
    etag = int(row["etag"]) + 1
    if existing is None:
        session.add(
            m.Target(
                id=target_id, tenant_id=who.tenant_id, plan_version_id=plan_row.id,
                shop_id=shop_id, product_id=product_id, month=pd.Timestamp(row["month"]).date(),
                value=float(body.value), unit=row["unit"], number_type="approved_target",
                source_label=row["source_label"], etag=etag,
            )
        )  # fmt: skip
        await session.flush()
    else:
        if existing.etag != int(row["etag"]):
            raise HTTPException(412, "The target changed since you read it.")
        existing.value, existing.etag = float(body.value), etag
    computed = sum(float(row[k]) for k in steps.STEPS[:-1])
    values = {k: float(row[k]) for k in steps.STEPS[:-1]}
    values["manual_override"] = body.value - computed
    await session.execute(
        delete(m.TargetLedgerStep).where(m.TargetLedgerStep.target_id == target_id)
    )
    for position, name in enumerate(steps.STEPS, start=1):
        session.add(
            m.TargetLedgerStep(
                tenant_id=who.tenant_id, target_id=target_id, position=position, step=name,
                value=values[name],
                actor_id=who.user_id if name == "manual_override" else None,
                reason=body.reason if name == "manual_override" else None,
            )
        )  # fmt: skip
    audit.record(
        session, who, "target.override", "target", str(target_id), body.reason,
        {"value": float(row["final"]), "etag": int(row["etag"])},
        {"value": float(body.value), "etag": etag},
    )  # fmt: skip
    plan_row.etag += 1
    await session.commit()
    return etag


def by_salesman(frame: pd.DataFrame) -> pd.DataFrame:
    return frame.groupby(["district", "sku_id", "salesman"], as_index=False).agg(
        target=("final", "sum"), potential=("potential", "sum"), shops=("shop_code", "size"),
        unit=("unit", "first"), month=("month", "first"), label=("source_label", "first"),
    )  # fmt: skip


def fairness(frame: pd.DataFrame) -> pd.DataFrame:
    # Potential is per shop and repeats on every product row: count each shop once.
    table_ = frame.groupby(["district", "salesman"], as_index=False).agg(target=("final", "sum"))
    shops = frame.drop_duplicates("shop_code").groupby(["district", "salesman"])["potential"].sum()
    table_["potential"] = table_.set_index(["district", "salesman"]).index.map(shops)
    table_["sku_id"] = 0
    return salesmen.fairness(table_)


def kpis(frame: pd.DataFrame, plan_id: UUID) -> s.PlanKpis:
    per_salesman = frame.groupby(["district", "salesman"])["final"].sum().reset_index()
    gini = {
        str(d): round(float(salesmen.gini(g["final"].to_numpy())), 4)
        for d, g in per_salesman.groupby("district")
    }
    when = pd.Timestamp(frame["month"].iat[0]).date()
    flags = fairness(frame)
    return s.PlanKpis(
        plan_id=plan_id,
        total_units=measured(frame["final"].sum(), "pieces", "approved_target", month(when),
                             frame["source_label"].iat[0], f"plan:{plan_id}"),
        shops_with_target=int(frame.loc[frame["final"] > 0, "shop_code"].nunique()),
        overrides=int((frame["manual_override"] != 0).sum()),
        gini_by_district=gini, flagged_salesmen=int((flags["flag"] != "").sum()),
    )  # fmt: skip


def changed(a: pd.DataFrame, b: pd.DataFrame) -> int:
    key = ["shop_code", "sku_id"]
    joined = a[[*key, "final"]].merge(b[[*key, "final"]], on=key, how="outer")
    return int((~np.isclose(joined["final_x"].fillna(-1), joined["final_y"].fillna(-1))).sum())


async def product_name(session: AsyncSession, tenant_id: UUID, sku: int) -> str:
    name = await session.scalar(
        select(m.Product.name).where(m.Product.tenant_id == tenant_id, m.Product.sku_no == sku)
    )
    return name or f"SKU {sku}"


async def person_names(session: AsyncSession, tenant_id: UUID) -> dict[str, str]:
    """Territory name -> the name of the salesman who covers it. Allocation keys salesmen by
    territory; screens show the person."""
    rows = await session.execute(
        select(m.Territory.name, m.Salesman.name)
        .join(m.Salesman, m.Salesman.id == m.Territory.salesman_id)
        .where(m.Territory.tenant_id == tenant_id)
    )
    return dict(rows.tuples().all())
