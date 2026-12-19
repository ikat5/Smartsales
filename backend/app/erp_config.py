"""Loader for config/erp.yaml. Every entry must carry value, unit, source, as_of and tag, or loading fails."""
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, field_validator

from app.config import CONFIG_DIR
from app.models import SOURCE_TAGS


class ErpValue(BaseModel):
    value: Any
    unit: str
    source: str
    as_of: date
    tag: str

    @field_validator("unit", "source")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("must not be blank")
        return v

    @field_validator("tag")
    @classmethod
    def _known_tag(cls, v: str) -> str:
        if v not in SOURCE_TAGS:
            raise ValueError(f"tag must be one of {SOURCE_TAGS}")
        return v

    @field_validator("value")
    @classmethod
    def _usable(cls, v: Any) -> Any:
        if v is None or v == [] or v == "":
            raise ValueError("value must not be empty")
        if isinstance(v, (int, float)) and not isinstance(v, bool) and v <= 0:
            raise ValueError("a number must be positive")
        return v


def load_erp_config(path: Path | None = None) -> dict[str, ErpValue]:
    raw = yaml.safe_load((path or CONFIG_DIR / "erp.yaml").read_text(encoding="utf-8"))
    return {key: ErpValue(**entry) for key, entry in raw.items()}


@lru_cache
def get_erp_config() -> dict[str, ErpValue]:
    return load_erp_config()
