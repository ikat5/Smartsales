"""Plan versions and F2 shop and salesman targets."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status

from smartsales_api.deps import PrincipalDep, SessionDep, require
from smartsales_api.schemas.common import PROBLEMS, Page, Problem
from smartsales_api.schemas.plans import (
    FairnessRow,
    OverrideRequest,
    PlanAction,
    PlanComparison,
    PlanCreate,
    PlanKpis,
    PlanOut,
    SalesmanTarget,
    ShopTarget,
    TargetDetail,
)
from smartsales_api.schemas.platform import JobAccepted
from smartsales_api.schemas.values import label_of, measured, month
from smartsales_api.schemas.views import ApprovalOut, ChecklistItem
from smartsales_api.security.scope import Principal
from smartsales_api.services import jobs, plans, targets, views

router = APIRouter(prefix="/plans", tags=["plans"], responses=PROBLEMS)
Viewer = Annotated[Principal, Depends(require("target.view"))]
Editor = Annotated[Principal, Depends(require("target.override"))]
Restorer = Annotated[Principal, Depends(require("plan.restore"))]


@router.get("")
async def list_plans(
    who: Viewer,
    session: SessionDep,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(20, ge=1, le=100, alias="pageSize"),
) -> Page[PlanOut]:
    items, total = await plans.page(session, who, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_plan(body: PlanCreate, who: Editor, session: SessionDep) -> PlanOut:
    return plans.out(await plans.create(session, who, body.name, body.parent_id, "plan.create"))


@router.get("/{plan_id}")
async def get_plan(plan_id: UUID, who: Viewer, session: SessionDep) -> PlanOut:
    return plans.out(await targets.plan(session, who, plan_id))


@router.post("/{plan_id}/allocate", status_code=status.HTTP_202_ACCEPTED)
async def allocate(plan_id: UUID, who: Editor, session: SessionDep) -> JobAccepted:
    row = await targets.plan(session, who, plan_id)
    if row.status != "draft":
        raise HTTPException(409, "Only a draft plan can be recalculated.")
    job = await jobs.enqueue(session, who, "allocate", {"planId": str(plan_id)})
    return JobAccepted(job_id=job.id)


@router.post("/{plan_id}/submit")
async def submit_plan(
    plan_id: UUID, body: PlanAction, who: PrincipalDep, session: SessionDep
) -> PlanOut:
    return plans.out(await plans.move(session, who, plan_id, "submit", body.reason))


@router.post("/{plan_id}/reject")
async def reject_plan(
    plan_id: UUID, body: PlanAction, who: PrincipalDep, session: SessionDep
) -> PlanOut:
    return plans.out(await plans.move(session, who, plan_id, "reject", body.reason))


@router.post("/{plan_id}/approve")
async def approve_plan(
    plan_id: UUID, body: PlanAction, who: PrincipalDep, session: SessionDep
) -> PlanOut:
    return plans.out(await plans.move(session, who, plan_id, "approve", body.reason))


@router.post("/{plan_id}/publish")
async def publish_plan(
    plan_id: UUID, body: PlanAction, who: PrincipalDep, session: SessionDep
) -> PlanOut:
    return plans.out(await plans.move(session, who, plan_id, "publish", body.reason))


@router.post("/{plan_id}/restore", status_code=status.HTTP_201_CREATED)
async def restore_plan(
    plan_id: UUID, body: PlanAction, who: Restorer, session: SessionDep
) -> PlanOut:
    """A new draft copied from this version (any status)."""
    parent = await targets.plan(session, who, plan_id)
    row = await plans.create(session, who, f"{parent.name} (restored)", plan_id, "plan.restore")
    return plans.out(row)


@router.get("/{plan_id}/approvals")
async def plan_approvals(plan_id: UUID, who: Viewer, session: SessionDep) -> list[ApprovalOut]:
    """The plan's steps (create, submit, approve, reject, publish, restore) from the audit log."""
    return await views.approvals(session, who, plan_id)


@router.get("/{plan_id}/checklist")
async def plan_checklist(plan_id: UUID, who: Viewer, session: SessionDep) -> list[ChecklistItem]:
    return await views.checklist(session, who, plan_id)


@router.get("/{plan_id}/kpis")
async def plan_kpis(plan_id: UUID, who: Viewer, session: SessionDep) -> PlanKpis:
    await targets.plan(session, who, plan_id)
    return targets.kpis(await targets.table(session, who, plan_id), plan_id)


@router.get("/{plan_id}/compare")
async def compare_plans(
    plan_id: UUID, other: UUID, who: Viewer, session: SessionDep
) -> PlanComparison:
    await targets.plan(session, who, plan_id)
    await targets.plan(session, who, other)
    a = await targets.table(session, who, plan_id)
    b = await targets.table(session, who, other)
    return PlanComparison(
        base=targets.kpis(a, plan_id), other=targets.kpis(b, other),
        changed_targets=targets.changed(a, b),
    )  # fmt: skip


@router.get("/{plan_id}/targets")
async def list_targets(
    plan_id: UUID,
    who: Viewer,
    session: SessionDep,
    district: str | None = None,
    salesman: str | None = None,
    shop: str | None = None,
    product: int | None = Query(None, ge=1, le=100_000),
    nonzero: bool = False,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(50, ge=1, le=500, alias="pageSize"),
) -> Page[ShopTarget]:
    await targets.plan(session, who, plan_id)
    frame = await targets.table(session, who, plan_id)
    filters = {"district": district, "salesman": salesman, "shop_code": shop,
               "product": product, "nonzero": nonzero}  # fmt: skip
    items, total = targets.page(frame, filters, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/{plan_id}/targets/{target_id}")
async def get_target(
    plan_id: UUID, target_id: UUID, who: Viewer, session: SessionDep, response: Response
) -> TargetDetail:
    await targets.plan(session, who, plan_id)
    frame = await targets.table(session, who, plan_id)
    sku = frame.loc[frame["target_id"] == str(target_id), "sku_id"]
    name = await targets.product_name(session, who.tenant_id, int(sku.iat[0])) if len(sku) else ""
    found = targets.detail(frame, target_id, name, who.tenant_id)
    response.headers["ETag"] = f'"{found.etag}"'
    return found


@router.post(
    "/{plan_id}/targets/{target_id}/override",
    responses={code: {"model": Problem} for code in (412, 428)},
)
async def override_target(
    plan_id: UUID,
    target_id: UUID,
    body: OverrideRequest,
    who: Editor,
    session: SessionDep,
    response: Response,
    if_match: Annotated[str | None, Header()] = None,
) -> TargetDetail:
    row = await targets.plan(session, who, plan_id)
    etag = await targets.override(session, who, row, target_id, body, if_match)
    response.headers["ETag"] = f'"{etag}"'
    frame = await targets.table(session, who, plan_id)
    sku = int(frame.loc[frame["target_id"] == str(target_id), "sku_id"].iat[0])
    name = await targets.product_name(session, who.tenant_id, sku)
    return targets.detail(frame, target_id, name, who.tenant_id)


@router.get("/{plan_id}/salesman-targets")
async def salesman_targets(
    plan_id: UUID,
    who: Viewer,
    session: SessionDep,
    district: str | None = None,
    page: int = Query(1, ge=1, le=100_000),
    page_size: int = Query(100, ge=1, le=500, alias="pageSize"),
) -> Page[SalesmanTarget]:
    await targets.plan(session, who, plan_id)
    table = targets.by_salesman(await targets.table(session, who, plan_id))
    if district:
        table = table[table["district"] == district]
    chunk = table.iloc[(page - 1) * page_size : page * page_size]
    items = [
        SalesmanTarget(
            salesman=r["salesman"],
            district=r["district"],
            product=int(r["sku_id"]),
            shops=int(r["shops"]),
            target=measured(
                r["target"],
                r["unit"],
                "approved_target",
                month(r["month"].date()),
                r["label"],
                f"plan:{plan_id}",
            ),
        )  # fmt: skip
        for r in chunk.to_dict("records")
    ]
    return Page(items=items, total=len(table), page=page, page_size=page_size)


@router.get("/{plan_id}/fairness")
async def fairness(plan_id: UUID, who: Viewer, session: SessionDep) -> list[FairnessRow]:
    await targets.plan(session, who, plan_id)
    frame = await targets.table(session, who, plan_id)
    table = targets.fairness(frame)
    label = label_of(str(frame["source_label"].iat[0])) if len(frame) else "SYNTHETIC"
    names = await targets.person_names(session, who.tenant_id)
    return [
        FairnessRow(
            salesman=names.get(r["salesman"], r["salesman"]),
            area=r["salesman"],
            district=r["district"],
            target_units=r["target"],
            potential=r["potential"],
            ratio_to_average=r["ratio_to_average"],
            flag=r["flag"],
            label=label,
        )
        for r in table.to_dict("records")
    ]
