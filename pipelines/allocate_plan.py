"""Recalculate the shop targets of one plan version (the API's allocation job).

Run: uv run python pipelines/allocate_plan.py --plan <plan id>   (needs make targets)
"""

import argparse
import logging
from pathlib import Path
from uuid import UUID

import pandas as pd

from smartsales.targets import draft

ROOT = Path(__file__).resolve().parents[1]
log = logging.getLogger("smartsales.targets")


def allocate(plan_id: UUID) -> Path:
    potential = pd.read_parquet(ROOT / "data" / "targets" / "shop_potential.parquet")
    shops = draft.demo_shops(ROOT, potential.set_index("shop_code")["potential"])
    table, _ = draft.plan_table(ROOT)
    targets, infeasible = draft.build(ROOT, shops, table, draft.salesman_of(ROOT, shops))
    if infeasible:
        log.warning("%d product-district plans could not be allocated", len(infeasible))
    return draft.write_plan(ROOT, plan_id, targets)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--plan", required=True, type=UUID)
    args = parser.parse_args()
    logging.basicConfig(format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    log.setLevel(logging.INFO)
    log.info("wrote %s", allocate(args.plan).relative_to(ROOT))


if __name__ == "__main__":
    main()
