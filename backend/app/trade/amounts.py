"""Pieces to taka. One place with one rounding rule, so every screen shows the same amount for the same record.

Money is Decimal inside and is rounded to paisa, half up; it becomes a float only in an answer. A missing price gives no
amount, never zero."""
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


def cents(v) -> Decimal:
    return Decimal(str(v)).quantize(CENT, ROUND_HALF_UP)


def amount(qty, price) -> float | None:
    """The value of `qty` pieces at `price`."""
    return None if price is None or qty is None else float(cents(Decimal(str(qty)) * Decimal(str(price))))


def total(pairs) -> float:
    """The sum of (pieces, price); a line without a price is left out."""
    return float(cents(sum((Decimal(str(q)) * Decimal(str(p)) for q, p in pairs if p is not None and q), Decimal(0))))


def priced(rows: list[dict], prices: dict, *fields: str) -> list[dict]:
    """Rows with `product_id`: adds the price of the product and `<field>_amount` for each field of pieces."""
    out = []
    for r in rows:
        p = r.get("price", prices.get(r["product_id"]))
        out.append(r | {"price": None if p is None else float(p)} | {f"{f}_amount": amount(r.get(f), p) for f in fields})
    return out


def of_order(lines: list[dict], status: str, rest_open: bool, trips: list[dict]) -> dict:
    """What of an order is delivered, still pending, refused or cancelled, in pieces and taka. Adds `pending_qty` to each line.
    Pending needs an order that is open: requested, placed, or part delivered with an open rest."""
    refused: dict[int, int] = {}
    for t in trips:
        for x in t.get("lines") or []:
            refused[x["product_id"]] = refused.get(x["product_id"], 0) + (x.get("returned") or 0)
    is_open = status in ("requested", "placed") or rest_open
    sums = {"pending": [], "cancelled": []}
    for x in lines:
        left = max(x["qty"] - (x["delivered_qty"] or 0) - refused.get(x["product_id"], 0), 0)
        x["pending_qty"] = left if is_open else 0
        sums["pending" if is_open else "cancelled"].append((left, x["unit_price"]))
    return {f"{k}_{what}": v for k, rows in sums.items() for what, v in (("qty", sum(q for q, _ in rows)), ("total_value", total(rows)))}
