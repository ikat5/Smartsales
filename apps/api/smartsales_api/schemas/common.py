from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class Schema(BaseModel):
    """camelCase on the wire, as the frontend expects."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class Page[T](Schema):
    items: list[T]
    total: int
    page: int
    page_size: int


class Problem(Schema):
    type: str = "about:blank"
    title: str
    status: int
    trace_id: str
    detail: str | None = None
    errors: list[dict[str, str]] | None = None


PROBLEMS: dict[int | str, dict[str, object]] = {
    code: {"model": Problem} for code in (401, 403, 404, 409, 422)
}
