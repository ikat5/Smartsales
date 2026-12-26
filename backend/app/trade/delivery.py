"""Pure business rules for dealer delivery and returns at delivery (B5: FR-ORD-08, FR-RTN-03..05, FR-SAL-01).

Zero database or HTTP imports: every calculation and validation rule is unit-tested directly.
"""
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from app.erp_config import get_erp_config

ORDER_STATUSES = ("requested", "placed", "delivered", "part_delivered", "cancelled")


@dataclass(frozen=True)
class OrderLineSpec:
    product_id: int
    ordered_qty: int
    unit_price: Decimal | float | int
    product_name: str = ""


@dataclass(frozen=True)
class DeliveryLineInput:
    product_id: int
    delivered_qty: int | None = None
    returned_qty: int = 0
    return_reason: str | None = None
    return_note: str | None = None


@dataclass(frozen=True)
class ValidatedLine:
    product_id: int
    ordered_qty: int
    delivered_qty: int
    returned_qty: int
    unit_price: Decimal
    delivered_value: Decimal
    return_reason: str | None
    return_note: str | None


@dataclass(frozen=True)
class DeliveryPlan:
    status: str
    lines: tuple[ValidatedLine, ...]
    delivered_qty: int
    delivered_value: Decimal
    returned_qty: int


def allowed_return_reasons() -> tuple[str, ...]:
    """Return reasons configured in config/erp.yaml."""
    return tuple(str(r) for r in get_erp_config()["return_reasons"].value)


def _line_label(spec: OrderLineSpec) -> str:
    return f"product {spec.product_id} ({spec.product_name})" if spec.product_name else f"product {spec.product_id}"


def validate_collected_amount(amount: Decimal | float | int | str | None) -> Decimal | None:
    if amount is None:
        return None
    try:
        dec = Decimal(str(amount))
    except InvalidOperation as e:
        raise ValueError("Collected amount must be a valid number.") from e
    if not dec.is_finite():
        raise ValueError("Collected amount must be a valid number.")
    if dec < 0:
        raise ValueError("Collected amount cannot be negative.")
    return dec


def delivery_status(lines: Sequence[ValidatedLine]) -> str:
    """'delivered' only when every line is delivered in full with zero returns; otherwise 'part_delivered'."""
    if all(x.delivered_qty == x.ordered_qty and x.returned_qty == 0 for x in lines):
        return "delivered"
    return "part_delivered"


def secondary_summary(lines: Sequence[ValidatedLine]) -> dict[str, int | float]:
    """Secondary sales (dealer to shop) count delivered pieces only."""
    return {
        "delivered_qty": sum(x.delivered_qty for x in lines),
        "returned_qty": sum(x.returned_qty for x in lines),
        "delivered_value": float(sum((x.delivered_value for x in lines), Decimal("0"))),
    }


def validate_delivery(
    order_lines: Sequence[OrderLineSpec],
    inputs: Sequence[DeliveryLineInput],
    return_reasons: Sequence[str] | None = None,
) -> DeliveryPlan:
    """Validate per-line delivered/returned quantities and return reasons, computing status and secondary value."""
    if not order_lines:
        raise ValueError("Order has no lines to deliver.")
    reasons = tuple(allowed_return_reasons() if return_reasons is None else return_reasons)
    specs = {x.product_id: x for x in order_lines}
    by_product: dict[int, DeliveryLineInput] = {}
    for inp in inputs:
        if inp.product_id in by_product:
            raise ValueError(f"Product {inp.product_id} is listed more than once; give each product once.")
        if inp.product_id not in specs:
            raise ValueError(f"Product {inp.product_id} is not on this order.")
        by_product[inp.product_id] = inp

    validated: list[ValidatedLine] = []
    for spec in order_lines:
        label = _line_label(spec)
        inp = by_product.get(spec.product_id)
        delivered = spec.ordered_qty if (inp is None or inp.delivered_qty is None) else inp.delivered_qty
        returned = 0 if inp is None else inp.returned_qty
        if delivered < 0 or returned < 0:
            raise ValueError(f"Line for {label}: delivered ({delivered}) and returned ({returned}) quantities cannot be negative.")
        if delivered + returned > spec.ordered_qty:
            raise ValueError(
                f"Line for {label}: delivered ({delivered}) + returned ({returned}) exceeds ordered ({spec.ordered_qty})."
            )
        reason: str | None = None
        note: str | None = None
        if returned > 0:
            raw_reason = (inp.return_reason or "").strip() if inp is not None else ""
            if not raw_reason:
                raise ValueError(f"Line for {label}: return reason is required when returned quantity ({returned}) > 0.")
            if raw_reason not in reasons:
                raise ValueError(f"Line for {label}: invalid return reason '{raw_reason}'. Allowed: {', '.join(reasons)}.")
            reason = raw_reason
            note = ((inp.return_note or "").strip() or None) if inp is not None else None
        price = Decimal(str(spec.unit_price))
        validated.append(
            ValidatedLine(
                product_id=spec.product_id,
                ordered_qty=spec.ordered_qty,
                delivered_qty=delivered,
                returned_qty=returned,
                unit_price=price,
                delivered_value=price * delivered,
                return_reason=reason,
                return_note=note,
            )
        )

    plan_lines = tuple(validated)
    return DeliveryPlan(
        status=delivery_status(plan_lines),
        lines=plan_lines,
        delivered_qty=sum(x.delivered_qty for x in plan_lines),
        delivered_value=sum((x.delivered_value for x in plan_lines), Decimal("0")),
        returned_qty=sum(x.returned_qty for x in plan_lines),
    )
