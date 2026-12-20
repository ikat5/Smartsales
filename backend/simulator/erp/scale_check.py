"""Real p95 ERP report benchmark runner for Ticket #30 [A8] (SRS NFR-05, NFR-10)."""
from __future__ import annotations

import argparse
import json
import os
import secrets
import time
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

os.environ.setdefault("JWT_SECRET", secrets.token_urlsafe(48))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.engine import Engine  # noqa: E402

from app import clock  # noqa: E402
from app.db import get_engine  # noqa: E402
from app.erp_config import get_erp_config  # noqa: E402
from app.main import app as fastapi_app  # noqa: E402
from app.security import create_user, issue_token  # noqa: E402
from simulator.erp.scale_seed import DEFAULT_AS_OF, DEFAULT_SLUG  # noqa: E402


@dataclass(frozen=True)
class TimingStats:
    p50_ms: float
    p95_ms: float
    max_ms: float
    mean_ms: float
    passed: bool


@dataclass(frozen=True)
class EndpointSpec:
    name: str
    path: str
    params: dict[str, str]


@dataclass(frozen=True)
class EndpointResult:
    name: str
    path: str
    params: dict[str, str]
    status_code: int
    row_count: int
    p50_ms: float
    p95_ms: float
    max_ms: float
    passed: bool


def percentile(samples_ms: Sequence[float], p: float) -> float:
    """Compute linear-interpolated percentile `p` in [0, 100] over millisecond timings."""
    if not samples_ms:
        raise ValueError("samples_ms must not be empty")
    if not (0.0 <= p <= 100.0):
        raise ValueError("p must be between 0 and 100")
    vals = sorted(float(x) for x in samples_ms)
    if len(vals) == 1:
        return round(vals[0], 2)
    rank = (p / 100.0) * (len(vals) - 1)
    lo = int(rank)
    hi = min(lo + 1, len(vals) - 1)
    frac = rank - lo
    return round(vals[lo] + (vals[hi] - vals[lo]) * frac, 2)


def summarize_timings(samples_ms: Sequence[float], target_ms: float = 2000.0) -> TimingStats:
    """Summarize raw latency samples against `target_ms` (pass iff p95 < target_ms)."""
    p50 = percentile(samples_ms, 50.0)
    p95 = percentile(samples_ms, 95.0)
    mx = round(max(float(x) for x in samples_ms), 2)
    mean = round(sum(float(x) for x in samples_ms) / len(samples_ms), 2)
    return TimingStats(p50_ms=p50, p95_ms=p95, max_ms=mx, mean_ms=mean, passed=p95 < target_ms)


def target_p95_ms() -> float:
    """Read `report_p95_target_s` from `config/erp.yaml` in milliseconds."""
    return float(get_erp_config()["report_p95_target_s"].value) * 1000.0


def _span_params(as_of: date, span_days: int) -> dict[str, str]:
    start = as_of - timedelta(days=max(1, span_days) - 1)
    return {"date_from": start.isoformat(), "date_to": as_of.isoformat()}


def discover_report_endpoints(
    openapi_paths: Iterable[str],
    *,
    sample_salesman_id: int,
    as_of: date = DEFAULT_AS_OF,
    days: int = 30,
) -> list[EndpointSpec]:
    """Return all mounted ERP report endpoints (plus optional B3/B6 endpoints if mounted)."""
    mounted = set(openapi_paths)
    win_full = _span_params(as_of, days)
    win_7d = _span_params(as_of, min(7, days))
    win_1d = _span_params(as_of, 1)

    candidates: list[tuple[str, str, str, dict[str, str]]] = [
        # Factory reports (Lane A)
        ("/factory/production/consumption", "RPT-01 Raw material consumption (30d)", "/factory/production/consumption", win_full),
        ("/factory/production/wastage", "RPT-02 Production wastage (30d)", "/factory/production/wastage", win_full),
        ("/factory/stock/ledger", "RPT-03 Company stock ledger (30d)", "/factory/stock/ledger", win_full),
        ("/factory/sr-targets/report", "A7 SR target achievement (30d, overall)", "/factory/sr-targets/report", {**win_full, "group": "overall"}),
        ("/factory/sr-targets/report", "A7 SR target achievement (30d, person)", "/factory/sr-targets/report", {**win_full, "group": "person"}),
        # Trade reports (Lane B)
        ("/trade/reports/sr-orders", "RPT-07 SR orders (1d default, person)", "/trade/reports/sr-orders", {**win_1d, "group": "person"}),
        ("/trade/reports/products-ordered", "RPT-07 Products ordered (7d)", "/trade/reports/products-ordered", win_7d),
        ("/trade/reports/top-sellers", "RPT-08 Top sellers per route (7d)", "/trade/reports/top-sellers", win_7d),
        ("/trade/reports/failed-pushes", "RPT-09 Failed pushes (7d)", "/trade/reports/failed-pushes", win_7d),
        # Optional B3/B6 trade reports (auto-detected if merged onto main)
        ("/trade/reports/lifting", "RPT-04 Dealer lifting (7d)", "/trade/reports/lifting", win_7d),
        ("/trade/reports/daily-summary", "RPT-05 Daily trade summary (7d)", "/trade/reports/daily-summary", win_7d),
        ("/trade/reports/primary-vs-secondary", "RPT-06 Primary vs secondary (30d)", "/trade/reports/primary-vs-secondary", win_full),
        ("/trade/reports/returns", "RPT-10 Returns report (7d)", "/trade/reports/returns", win_7d),
        # Field & alert reports (Lane C + F4)
        ("/field/reports/attendance", "RPT-13/14 Attendance (7d, person)", "/field/reports/attendance", {**win_7d, "group": "person"}),
        ("/field/reports/breaches", "RPT-12 Geofence breaches (7d, person)", "/field/reports/breaches", {**win_7d, "group": "person"}),
        ("/field/reports/visit-time", "RPT-11 Visit time vs orders (7d, person)", "/field/reports/visit-time", {**win_7d, "group": "person"}),
        ("/field/live", "RPT-15 Live SR list (1,500 SRs today)", "/field/live", {}),
        ("/field/live/{salesman_id}", "C4 Live single-SR day & adherence", f"/field/live/{sample_salesman_id}", {}),
        ("/reports/alerts", "F4 Alerts report (7d, overall)", "/reports/alerts", win_7d),
        ("/alerts", "F4 Management alert feed (limit=50)", "/alerts", {"limit": "50"}),
    ]
    return [
        EndpointSpec(name=name, path=concrete_path, params=params)
        for route_tmpl, name, concrete_path, params in candidates
        if route_tmpl in mounted
    ]


def _extract_row_count(payload: Any) -> int:
    if isinstance(payload, list):
        return len(payload)
    if isinstance(payload, Mapping):
        for key in ("rows", "summary", "items", "srs", "days"):
            val = payload.get(key)
            if isinstance(val, list):
                return len(val)
        if "path" in payload or "visits" in payload:
            return len(payload.get("path") or []) + len(payload.get("visits") or [])
    return 0


def benchmark_reports(
    app_instance,
    *,
    headers: dict[str, str],
    sample_salesman_id: int,
    as_of: date = DEFAULT_AS_OF,
    days: int = 30,
    warmup: int = 1,
    iterations: int = 10,
    target_ms: float | None = None,
) -> list[EndpointResult]:
    """Time every mounted ERP report endpoint against `app_instance` using FastAPI TestClient."""
    limit_ms = target_p95_ms() if target_ms is None else float(target_ms)
    specs = discover_report_endpoints(
        app_instance.openapi()["paths"].keys(),
        sample_salesman_id=sample_salesman_id,
        as_of=as_of,
        days=days,
    )
    client = TestClient(app_instance)
    results: list[EndpointResult] = []
    for spec in specs:
        for _ in range(warmup):
            client.get(spec.path, params=spec.params, headers=headers)
        samples: list[float] = []
        last_status = 0
        last_rows = 0
        for _ in range(iterations):
            t0 = time.perf_counter()
            resp = client.get(spec.path, params=spec.params, headers=headers)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            samples.append(elapsed_ms)
            last_status = resp.status_code
            if resp.status_code == 200:
                last_rows = _extract_row_count(resp.json())
        stats = summarize_timings(samples, target_ms=limit_ms)
        results.append(
            EndpointResult(
                name=spec.name,
                path=spec.path,
                params=spec.params,
                status_code=last_status,
                row_count=last_rows,
                p50_ms=stats.p50_ms,
                p95_ms=stats.p95_ms,
                max_ms=stats.max_ms,
                passed=last_status == 200 and stats.passed,
            )
        )
    return results


def ensure_scale_user(engine: Engine, slug: str = DEFAULT_SLUG) -> tuple[str, dict[str, str], int]:
    """Ensure a `company_user` exists for `slug` and return `(company_id, auth_headers, sample_salesman_id)`."""
    email = f"scale-bench@{slug}.local"
    with engine.begin() as conn:
        cid = conn.execute(text("select id from companies where slug = :s"), {"s": slug}).scalar()
        if cid is None:
            raise RuntimeError(f"Company '{slug}' not found. Run scale_seed first.")
        uid = conn.execute(
            text("select id from users where company_id = :c and role = 'company_user' order by created_at limit 1"),
            {"c": cid},
        ).scalar()
        if uid is None:
            uid = create_user(conn, email, secrets.token_urlsafe(20), "company_user", cid)
        sr_id = conn.execute(
            text("select id from salesmen where company_id = :c order by id limit 1"),
            {"c": cid},
        ).scalar()
        if sr_id is None:
            raise RuntimeError(f"Company '{slug}' has no salesmen. Run scale_seed first.")
    token = issue_token(uid, "company_user")
    return str(cid), {"Authorization": f"Bearer {token}"}, int(sr_id)


def render_markdown_report(
    before: Sequence[EndpointResult],
    after: Sequence[EndpointResult],
    *,
    counts: Mapping[str, int],
    target_ms: float,
    indexes: Sequence[tuple[str, str, str]],
    environment_note: str,
    rerun_cmd: str,
    notes: Sequence[str] = (),
) -> str:
    """Format a complete Markdown scale report comparing before vs after index migration."""
    after_by_key = {(r.name, r.path): r for r in after}
    lines = [
        "# ERP Scale Check Report (Ticket #30 / A8 — SRS NFR-05, NFR-10)",
        "",
        f"**Target:** Report p95 < `{target_ms:.0f} ms` (`report_p95_target_s` in `config/erp.yaml`).",
        "",
        "## 1. Environment & Transparency",
        "",
        environment_note,
        "",
        "Re-run against a Neon branch once `DATABASE_URL` points to Neon:",
        "```bash",
        rerun_cmd,
        "```",
        "",
        "## 2. Deterministic Seeded Dataset (`source_tag='simulated'`, `seed=20261220`)",
        "",
        "| Table | Rows |",
        "| --- | ---: |",
    ]
    for tbl, cnt in counts.items():
        lines.append(f"| `{tbl}` | {cnt:,} |")

    lines.extend([
        "",
        "## 3. Report Latency: Before (`0006`) vs After (`0007_scale_indexes`)",
        "",
        "| Report | Endpoint | HTTP | Rows | Before p50 (ms) | Before p95 (ms) | After p50 (ms) | After p95 (ms) | After max (ms) | Status |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ])
    for b in before:
        a = after_by_key.get((b.name, b.path), b)
        status = "PASS" if a.passed else "FAIL"
        lines.append(
            f"| {b.name} | `{b.path}` | {a.status_code} | {a.row_count:,} | "
            f"{b.p50_ms:.1f} | {b.p95_ms:.1f} | {a.p50_ms:.1f} | {a.p95_ms:.1f} | {a.max_ms:.1f} | **{status}** |"
        )

    lines.extend([
        "",
        "## 4. Additive Indexes Added (`0007_scale_indexes.py`)",
        "",
        "| Index | Target | Purpose |",
        "| --- | --- | --- |",
    ])
    for idx_name, target, purpose in indexes:
        lines.append(f"| `{idx_name}` | `{target}` | {purpose} |")

    if notes:
        lines.extend(["", "## 5. Analysis & Remaining Notes", ""])
        for n in notes:
            lines.append(f"- {n}")

    lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="python -m simulator.erp.scale_check", description="Benchmark ERP report endpoints.")
    ap.add_argument("--company", default=DEFAULT_SLUG)
    ap.add_argument("--as-of", default=DEFAULT_AS_OF.isoformat())
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--warmup", type=int, default=1)
    ap.add_argument("--iterations", type=int, default=10)
    ap.add_argument("--out-json", type=Path, default=None)
    args = ap.parse_args(argv)

    as_of_date = date.fromisoformat(args.as_of)
    fixed_now = datetime(as_of_date.year, as_of_date.month, as_of_date.day, 15, 0, tzinfo=clock.DHAKA)
    _, headers, sr_id = ensure_scale_user(get_engine(), args.company)

    fastapi_app.dependency_overrides[clock.now] = lambda: fixed_now
    fastapi_app.dependency_overrides[clock.today] = lambda: as_of_date
    try:
        results = benchmark_reports(
            fastapi_app,
            headers=headers,
            sample_salesman_id=sr_id,
            as_of=as_of_date,
            days=args.days,
            warmup=args.warmup,
            iterations=args.iterations,
        )
    finally:
        fastapi_app.dependency_overrides.pop(clock.now, None)
        fastapi_app.dependency_overrides.pop(clock.today, None)

    for r in results:
        tag = "PASS" if r.passed else "FAIL"
        print(f"[{tag}] {r.path:36s} status={r.status_code} rows={r.row_count:6d} p50={r.p50_ms:7.1f}ms p95={r.p95_ms:7.1f}ms max={r.max_ms:7.1f}ms")

    if args.out_json is not None:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(json.dumps([asdict(r) for r in results], indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
