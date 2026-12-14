"""The decision ledger: every target is a sum of named steps, with a fixed-text reason card."""

import pandas as pd

STEPS = ["plan_share", "potential_score", "cap_adjustment", "rounding", "manual_override"]

# Numbers are inserted into fixed sentences; no text is generated.
CARDS = {
    "en": (
        "Target {final:.0f} pieces of {product}. "
        "Equal share of the distributor plan {plan_share:.1f}; "
        "shop potential {potential_score:+.1f}; sales-history limits {cap_adjustment:+.1f}; "
        "rounding {rounding:+.1f}; manual change {manual_override:+.0f}."
    ),
    "bn": (
        "{product}: লক্ষ্য {final:.0f} পিস। পরিবেশকের পরিকল্পনার সমান ভাগ {plan_share:.1f}; "
        "দোকানের সম্ভাবনা {potential_score:+.1f}; আগের বিক্রির সীমা {cap_adjustment:+.1f}; "
        "পূর্ণসংখ্যা করা {rounding:+.1f}; হাতে পরিবর্তন {manual_override:+.0f}।"
    ),
}


def new_ledger(targets: pd.DataFrame) -> pd.DataFrame:
    """Add the override columns and check that the steps add up to the target."""
    out = targets.assign(manual_override=0.0, override_reason=None, override_actor=None)
    out["final"] = out["units"].astype(float)
    check(out)
    return out


def check(ledger: pd.DataFrame) -> None:
    gap = (ledger[STEPS].sum(axis=1) - ledger["final"]).abs()
    assert gap.max() < 1e-6, "the ledger does not add up to the target"


def override(
    ledger: pd.DataFrame, shop_code: str, value: int, reason: str, actor: str
) -> pd.DataFrame:
    """Set one shop's target by hand. A reason and a named person are required."""
    if not reason.strip() or not actor.strip():
        raise ValueError("an override needs a reason and the person who made it")
    if value < 0:
        raise ValueError("a target cannot be negative")
    rows = ledger["shop_code"] == shop_code
    if rows.sum() != 1:
        raise KeyError(f"expected one target for shop {shop_code}, found {rows.sum()}")
    out = ledger.copy()
    before = out.loc[rows, "final"]
    out.loc[rows, "manual_override"] += value - before
    out.loc[rows, "final"] = float(value)
    out.loc[rows, "override_reason"] = reason.strip()
    out.loc[rows, "override_actor"] = actor.strip()
    check(out)
    return out


def card(row: pd.Series, product: str, language: str = "en") -> str:
    return CARDS[language].format(product=product, **{k: row[k] for k in [*STEPS, "final"]})


def steps_long(ledger: pd.DataFrame, keys: list[str]) -> pd.DataFrame:
    """One row per target and step, in order (the target_ledger_steps table)."""
    long = ledger.melt(id_vars=keys, value_vars=STEPS, var_name="step", value_name="value")
    long["position"] = long["step"].map({name: i + 1 for i, name in enumerate(STEPS)})
    return long.sort_values([*keys, "position"], ignore_index=True)
