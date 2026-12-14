"""Result files written by the pipelines: data/results/<tenant id>/<kind>/ and
data/plans/<plan id>/. Large tables stay in parquet; the database keeps what people change."""

from functools import lru_cache
from pathlib import Path
from uuid import UUID

import pandas as pd

from smartsales_api.settings import ROOT

RESULTS = ROOT / "data" / "results"
PLANS = ROOT / "data" / "plans"


@lru_cache(maxsize=48)
def _read(path: str, changed: float) -> pd.DataFrame:
    return pd.read_parquet(path)


def read(path: Path) -> pd.DataFrame | None:
    """A cached copy, reread when the file changes. Callers must not modify it."""
    if not path.exists():
        return None
    return _read(str(path), path.stat().st_mtime)


def tenant_file(tenant_id: UUID, kind: str, name: str) -> Path:
    return RESULTS / str(tenant_id) / kind / name


def frame(tenant_id: UUID, kind: str, name: str) -> pd.DataFrame | None:
    return read(tenant_file(tenant_id, kind, f"{name}.parquet"))


def plan_file(plan_id: UUID) -> Path:
    return PLANS / str(plan_id) / "targets.parquet"


def plan_targets(plan_id: UUID) -> pd.DataFrame | None:
    return read(plan_file(plan_id))
