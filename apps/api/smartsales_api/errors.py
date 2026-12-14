"""RFC 9457 problem+json with a traceId on every error."""

import logging
import time
from collections.abc import Awaitable, Callable
from http import HTTPStatus
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from smartsales_api.security.scope import Forbidden

log = logging.getLogger(__name__)


def problem(
    request: Request,
    status: int,
    detail: str | None = None,
    errors: list[dict[str, str]] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    body: dict[str, Any] = {
        "type": "about:blank",
        "title": HTTPStatus(status).phrase,
        "status": status,
        "traceId": getattr(request.state, "trace_id", ""),
    }
    if detail:
        body["detail"] = detail
    if errors:
        body["errors"] = errors
    return JSONResponse(
        body, status_code=status, media_type="application/problem+json", headers=headers
    )


async def _trace(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    request.state.trace_id = uuid4().hex
    started = time.monotonic()
    response = await call_next(request)
    response.headers["X-Trace-Id"] = request.state.trace_id
    log.info(
        "request",
        extra={
            "fields": {
                "traceId": request.state.trace_id,
                "method": request.method,
                "path": request.url.path,  # no query string
                "status": response.status_code,
                "ms": round((time.monotonic() - started) * 1000),
            }
        },
    )
    return response


async def _http(request: Request, exc: Exception) -> Response:
    assert isinstance(exc, HTTPException)
    headers = dict(exc.headers) if exc.headers else None
    return problem(request, exc.status_code, str(exc.detail), headers=headers)


async def _validation(request: Request, exc: Exception) -> Response:
    assert isinstance(exc, RequestValidationError)
    # Field and message only: the rejected input may be a password.
    errors = [
        {"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()
    ]
    return problem(request, 422, "The request is not valid.", errors)


async def _forbidden(request: Request, exc: Exception) -> Response:
    return problem(request, 403, "You do not have access to this.")


async def _unexpected(request: Request, exc: Exception) -> Response:
    log.error(
        "unhandled error",
        exc_info=exc,
        extra={"fields": {"traceId": getattr(request.state, "trace_id", "")}},
    )
    return problem(request, 500, "Something went wrong. Quote the traceId when you report it.")


def install(app: FastAPI) -> None:
    app.middleware("http")(_trace)
    app.add_exception_handler(HTTPException, _http)
    app.add_exception_handler(RequestValidationError, _validation)
    app.add_exception_handler(Forbidden, _forbidden)
    app.add_exception_handler(Exception, _unexpected)
