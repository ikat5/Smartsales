"""Download Kaggle benchmark data (testing/benchmarking only, never Sylhet data).

Never raises: a bad key or unaccepted competition rules are logged and the demo continues.
Usage: python -m etl.kaggle_fetch [--m5]
"""
import json
import os
import sys
from datetime import datetime, timezone

from app.config import get_settings
from etl.common import RAW_DIR, REPORTS_DIR, etl_run, log

L = log("etl.kaggle")
FMCG = "beatafaron/fmcg-daily-sales-data-to-2022-2024"
M5 = "m5-forecasting-accuracy"


def _api():
    s = get_settings()
    if s.kaggle_api_token:
        os.environ.setdefault("KAGGLE_API_TOKEN", s.kaggle_api_token)
    if s.kaggle_username and s.kaggle_key:
        os.environ.setdefault("KAGGLE_USERNAME", s.kaggle_username)
        os.environ.setdefault("KAGGLE_KEY", s.kaggle_key)
    from kaggle.api.kaggle_api_extended import KaggleApi
    api = KaggleApi()
    api.authenticate()
    return api


def fetch(include_m5: bool = False) -> dict:
    status: dict = {"checked_at": datetime.now(timezone.utc).isoformat(), "tag": "benchmark"}
    try:
        api = _api()
    except (Exception, SystemExit) as e:  # kaggle exits the process on missing credentials
        status["auth"] = f"failed: {e!r}"[:300]
        L.warning("Kaggle authentication failed (%s); continuing without Kaggle data.", status["auth"])
        return status
    status["auth"] = "ok"
    dest = RAW_DIR / "kaggle" / "fmcg"
    try:
        if not any(dest.glob("*.csv")):
            api.dataset_download_files(FMCG, path=str(dest), unzip=True, quiet=True)
        status["fmcg"] = {"status": "ok", "files": sorted(p.name for p in dest.glob("*"))}
    except (Exception, SystemExit) as e:
        status["fmcg"] = {"status": "failed", "error": repr(e)[:300]}
        L.warning("FMCG download failed: %s", e)
    if include_m5:
        m5 = RAW_DIR / "kaggle" / "m5"
        try:
            if not any(m5.glob("*.csv")):
                api.competition_download_files(M5, path=str(m5), quiet=True)
            status["m5"] = {"status": "ok", "files": sorted(p.name for p in m5.glob("*"))}
        except (Exception, SystemExit) as e:
            status["m5"] = {"status": "failed", "error": repr(e)[:300],
                            "hint": "Accept the M5 competition rules on kaggle.com and check they allow this use."}
            L.warning("M5 download failed (rules not accepted?): %s", e)
    else:
        status["m5"] = {"status": "skipped", "hint": "run with --m5 after accepting the competition rules"}
    return status


def main(include_m5: bool = False) -> dict:
    with etl_run("kaggle_fetch", __file__, params={"include_m5": include_m5},
                 inputs={"datasets": [FMCG] + ([M5] if include_m5 else [])}) as out:
        out.update(fetch(include_m5))
    REPORTS_DIR.mkdir(exist_ok=True)
    (REPORTS_DIR / "kaggle_fetch_status.json").write_text(json.dumps(out, indent=2))
    L.info("Kaggle fetch: auth=%s fmcg=%s m5=%s", out.get("auth"), out.get("fmcg", {}).get("status"),
           out.get("m5", {}).get("status"))
    return out


if __name__ == "__main__":
    main("--m5" in sys.argv)
