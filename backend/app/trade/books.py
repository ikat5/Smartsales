"""Balanced double entries, computed from the records of deliveries and the shop ledger (ADR 0004: a balance is never stored).

Every record becomes lines that add up to zero: plus is debit, minus is credit. The receivables must equal what the shops owe."""
from collections import defaultdict
from decimal import Decimal

from sqlalchemy import text

from app.trade import dues

WALLETS = ("bkash", "nagad", "rocket", "bank")


def entries(r: dict) -> list[tuple[str, Decimal]]:
    """The lines of one row of `dues.ROWS_SQL`. A delivery whose collected amount nobody wrote down has none, as in the balance."""
    if r["credit"] is None:
        return []
    out = []
    if r["debit"]:
        out += [("receivable", r["debit"]), ("sales" if r["kind"] == "delivery" else "opening", -r["debit"])]
    if r["credit"]:
        m = r["method"]
        out += [("returns" if m == "return" else "discounts" if m == "adjust" else "wallets" if m in WALLETS else "cash", r["credit"]), ("receivable", -r["credit"])]
    return out


def trial_balance(rows: list[dict]) -> dict[str, dict[str, Decimal]]:
    out: dict[str, dict[str, Decimal]] = defaultdict(lambda: {"debit": Decimal(0), "credit": Decimal(0)})
    for r in rows:
        for account, amount in entries(r):
            out[account]["debit" if amount > 0 else "credit"] += abs(amount)
    return dict(out)


def of_dealer(conn, cid, dealer_id: int) -> dict:
    rows = [dict(r) for r in conn.execute(text(dues.ROWS_SQL), {"c": cid, "d": dealer_id, "s": None}).mappings()]
    book = trial_balance(rows)
    receivable = sum((x["debit"] - x["credit"] for a, x in book.items() if a == "receivable"), Decimal(0))
    owed = conn.execute(text(f"select coalesce(sum(u.owed), 0) from {dues.DUES} u"), {"c": cid, "d": dealer_id}).scalar()
    totals = [sum((x[side] for x in book.values()), Decimal(0)) for side in ("debit", "credit")]
    return {"accounts": [{"account": a, "debit": float(x["debit"]), "credit": float(x["credit"])} for a, x in sorted(book.items())], "debit": float(totals[0]), "credit": float(totals[1]),
            "balanced": totals[0] == totals[1] and receivable == owed, "shops_owe": float(owed), "unknown": sum(r["credit"] is None for r in rows)}
