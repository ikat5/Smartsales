from typing import Literal

from pydantic import BaseModel


class Health(BaseModel):
    status: Literal["ok"] = "ok"


class ReadyChecks(BaseModel):
    database: bool
    models: bool


class Readiness(BaseModel):
    status: Literal["ready", "not_ready"]
    checks: ReadyChecks
