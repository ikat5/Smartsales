"""Phase 4: engine endpoints keep companies apart, tag every number, and engine code holds no place names."""
import ast
import json
import re
import shutil
from pathlib import Path

import pandas as pd
import pytest
from sqlalchemy import text

from engines import data as D
from engines.run import ENGINES, load_result, save

ENGINE_DIR = Path(__file__).resolve().parents[1] / "engines"
TAGS = {"real", "estimated", "simulated", "quote_needed", "benchmark"}


@pytest.fixture
def a_results(world):
    """A tiny cached forecast + targets result for company A only."""
    cid = world["a"]
    agg = pd.DataFrame({"kind": "forecast", "level": "division", "unit_id": "BGD.008", "product_id": 0,
                        "week_start": pd.to_datetime(["2027-01-04"]), "p10": [1.0], "p50": [2.0], "p90": [3.0],
                        "value_p50": [200.0]})
    drivers = pd.DataFrame({"level": ["division"], "unit_id": ["BGD.008"], "product_id": [0], "rank": [1],
                            "driver": ["season"], "effect_pct": [5.0], "text": ["Time of year +5%"]})
    save(cid, "forecast", {"agg": agg, "drivers": drivers, "series": agg.head(0), "backtest": agg.head(0)},
         {"tag": "real", "metrics": {"series": {"wape_model": 0.5}}, "run_id": "test"})
    yield cid
    shutil.rmtree(D.CACHE / str(cid), ignore_errors=True)


def test_results_are_isolated(world, a_results):
    cl, ha, hb = world["client"], world["h_a"], world["h_b"]
    r = cl.get("/engines/forecast", headers=ha)
    assert r.status_code == 200, r.text
    assert r.json()["tag"] == "real" and r.json()["rows"][0]["p50"] == 2.0
    assert cl.get("/engines/forecast", headers=hb).status_code == 404       # B has no results of its own
    assert cl.get("/engines", headers=hb).json()["forecast"] is None
    for path in ("/engines", "/engines/forecast", "/engines/runs", "/engines/targets/export.csv"):
        assert cl.get(path, headers=hb, params={"company_id": str(a_results)}).status_code == 403, path
    assert cl.post("/engines/forecast/run", headers=hb, params={"company_id": str(a_results)}).status_code == 403


def test_run_is_a_job_for_own_company(world, eng):
    cl, ha = world["client"], world["h_a"]
    r = cl.post("/engines/hotspots/run", headers=ha)
    assert r.status_code == 202 and r.json()["job_id"]
    with eng.begin() as c:
        row = c.execute(text("select company_id, kind, params from jobs where id = :id"), {"id": r.json()["job_id"]}).one()
        c.execute(text("delete from jobs where id = :id"), {"id": r.json()["job_id"]})  # not run in tests
    assert str(row.company_id) == str(world["a"]) and row.kind == "engine_run" and row.params["engine"] == "hotspots"
    assert cl.post("/engines/nope/run", headers=ha).status_code == 422


def test_demo_results_are_tagged_simulated(world, eng):
    """Precomputed demo results (python -m engines.run all --company demo) carry source tags everywhere."""
    demo = eng.connect().execute(text("select id from companies where slug = 'demo'")).scalar()
    if demo is None or any(load_result(demo, e) is None for e in ENGINES):
        pytest.skip("demo results not precomputed")
    cl, h = world["client"], world["h_admin"]
    p = {"company_id": str(demo)}
    f = cl.get("/engines/forecast", headers=h, params=p).json()
    assert f["tag"] == "simulated" and f["accuracy"]["division_product_week"]["wape_model"] is not None
    pid = cl.get("/products", headers=h, params=p).json()[0]["id"]
    hs = cl.get("/engines/hotspots", headers=h, params=dict(p, product_id=pid)).json()
    assert hs["tag_potential"] == "estimated" and hs["tag_sales"] == "simulated" and hs["hotspots"]
    d = cl.get("/engines/distribution", headers=h, params=p).json()
    assert {x["tag"] for x in d["lines"]} <= TAGS and d["plan"]["status"]
    t = cl.get("/engines/targets", headers=h, params=dict(p, page_size=5)).json()
    assert t["tag"] == "simulated" and t["shops"]["total"] > 0 and len(t["shops"]["items"]) == 5
    rt = cl.get("/engines/routes", headers=h, params=p).json()
    assert rt["routes"] and rt["baseline"].startswith("estimated")
    w = cl.post("/engines/distribution/what-if", headers=h, params=p, json={"fuel_price_factor": 1.5})
    assert w.status_code == 200 and w.json()["plan"]["monthly"] > 0
    csv = cl.get("/engines/targets/export.csv", headers=h, params=p)
    assert csv.status_code == 200 and csv.text.splitlines()[0].startswith("shop_id,tier")


def _code_words():
    """Words in engine code: string literals (not docstrings or comments) and identifiers."""
    out = []
    for p in sorted(ENGINE_DIR.glob("*.py")):
        tree = ast.parse(p.read_text())
        docs = {id(n.body[0].value) for n in ast.walk(tree)
                if isinstance(n, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and n.body
                and isinstance(n.body[0], ast.Expr) and isinstance(n.body[0].value, ast.Constant)}
        for n in ast.walk(tree):
            s = n.value if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs else \
                n.id if isinstance(n, ast.Name) else n.attr if isinstance(n, ast.Attribute) else None
            if s:
                out += [(p.name, n.lineno, w) for w in re.findall(r"[A-Za-z][A-Za-z'\-]{3,}", s)]
    return out


def test_engine_code_has_no_place_names(q):
    """Hard rule 3: place names come from data (localities, admin units), never from engine code."""
    names = q("select name from localities union select name from admin_units").name.dropna()
    places = {n.strip().lower() for n in names if len(n.strip()) >= 4}
    assert len(places) > 100
    hits = [h for h in _code_words() if h[2].lower() in places]
    assert not hits, f"place names in engine code: {hits[:10]}"


def test_engine_config_has_no_winners():
    """No option is pre-chosen in config: the distribution option list is a list, never a pick."""
    cfg = json.dumps(D.load_yaml("engines.yaml")["distribution"])
    assert "chosen" not in cfg and "winner" not in cfg


def test_delete_my_data_removes_engine_results(world):
    cl, hb, cid = world["client"], world["h_b"], world["b"]
    save(cid, "hotspots", {}, {"tag": "real", "run_id": "test"})
    assert load_result(cid, "hotspots") is not None
    assert cl.delete("/company/data", headers=hb).status_code == 200
    assert load_result(cid, "hotspots") is None and not (D.CACHE / str(cid)).exists()
