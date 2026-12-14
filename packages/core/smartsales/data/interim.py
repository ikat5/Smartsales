"""Raw CSV/Excel to typed parquet. Every row and column is kept; names are snake_cased."""

import re
from pathlib import Path

import pandas as pd
import polars as pl


def snake_case(name: str) -> str:
    s = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name.strip())
    s = re.sub(r"(?<=[A-Z])(?=[A-Z][a-z])", "_", s)
    return re.sub(r"[\W_]+", "_", s).strip("_").lower() or "column"


def snake_columns(names: list[str]) -> list[str]:
    out: list[str] = []
    for name in map(snake_case, names):
        candidate, n = name, 2
        while candidate in out:
            candidate, n = f"{name}_{n}", n + 1
        out.append(candidate)
    return out


def read_table(path: Path) -> pl.DataFrame:
    if path.suffix == ".xlsx":
        frame = pl.from_pandas(pd.read_excel(path))
    else:
        # Full-file type inference: a late text value must not break or blank a column.
        frame = pl.read_csv(path, infer_schema_length=None, null_values=["", "NA", "NULL"])
    frame.columns = snake_columns(frame.columns)
    return frame


def convert(src: Path, raw: Path, interim: Path) -> Path:
    out = (interim / src.relative_to(raw)).with_suffix(".parquet")
    if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
        out.parent.mkdir(parents=True, exist_ok=True)
        read_table(src).write_parquet(out)
    return out


def profile(path: Path, max_columns: int = 30) -> tuple[int, list[tuple[str, str, int]]]:
    """Row count and (column, dtype, nulls). Very wide tables are summarised at the end."""
    frame = pl.read_parquet(path)
    nulls = frame.null_count().row(0)
    columns = [(c, str(t), n) for c, t, n in zip(frame.columns, frame.dtypes, nulls, strict=True)]
    if len(columns) > max_columns:
        rest = columns[max_columns:]
        dtypes = "/".join(sorted({t for _, t, _ in rest}))
        label = f"{len(rest)} more columns ({rest[0][0]} … {rest[-1][0]})"
        columns = [*columns[:max_columns], (label, dtypes, sum(n for _, _, n in rest))]
    return frame.height, columns
