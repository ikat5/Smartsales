import json
import os
import subprocess
import sys
from pathlib import Path

from etl.common import REPORTS_DIR

BACKEND = Path(__file__).resolve().parents[1]


def test_kaggle_fetch_fails_gracefully_with_bad_token(tmp_path):
    env = {**os.environ, "KAGGLE_API_TOKEN": "KGAT_invalid_token_for_test", "KAGGLE_CONFIG_DIR": str(tmp_path)}
    env.pop("KAGGLE_USERNAME", None)
    env.pop("KAGGLE_KEY", None)
    code = ("from etl import kaggle_fetch as k; import json; "
            "s = k.fetch(); print(json.dumps({'auth': s.get('auth'), 'fmcg': s.get('fmcg', {}).get('status')}))")
    r = subprocess.run([sys.executable, "-c", code], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=300)
    assert r.returncode == 0, r.stderr[-2000:]
    s = json.loads(r.stdout.strip().splitlines()[-1])
    # Either auth fails, or (if the fmcg files are already cached) nothing crashes.
    assert s["auth"].startswith("failed") or s["fmcg"] in ("ok", "failed")


def test_kaggle_status_recorded():
    s = json.loads((REPORTS_DIR / "kaggle_fetch_status.json").read_text())
    assert s["tag"] == "benchmark"
    assert s["auth"] == "ok" and s["fmcg"]["status"] == "ok" or s["auth"].startswith("failed")
