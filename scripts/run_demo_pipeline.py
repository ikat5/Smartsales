"""Rebuild the whole demo in one command and print how long each step took.

Steps: download (optional), reference data, synthetic panel, database schema and seed, forecasts,
targets, network scenarios, beats, truck plans, and loading the results for the API.

Run: uv run python scripts/run_demo_pipeline.py [--download] [--fresh-forecast] [--from STEP]
"""

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
STEPS: list[tuple[str, list[str]]] = [
    ("download", ["pipelines/download.py"]),
    ("reference", ["pipelines/build_reference.py"]),
    ("synthetic", ["pipelines/make_synthetic.py"]),
    ("migrate", ["-m", "alembic", "upgrade", "head"]),
    ("seed", ["pipelines/seed_db.py"]),
    ("forecast", ["pipelines/train_forecast.py", "--reuse"]),
    ("targets", ["pipelines/train_targets.py"]),
    ("network", ["pipelines/compare_distribution.py"]),
    ("beats", ["pipelines/plan_beats.py"]),
    ("trucks", ["pipelines/plan_trucks.py"]),
    ("load", ["pipelines/load_results.py"]),
]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--download", action="store_true", help="download raw data again")
    parser.add_argument("--fresh-forecast", action="store_true", help="recompute backtests")
    parser.add_argument("--from", dest="start", choices=[s for s, _ in STEPS], default=None)
    args = parser.parse_args()
    # The child processes need the .env values (Kaggle token, database URLs); never printed.
    env = os.environ | {k: v for k, v in dotenv_values(ROOT / ".env").items() if v is not None}
    names = [s for s, _ in STEPS]
    first = names.index(args.start) if args.start else 0
    took: list[tuple[str, float]] = []
    started = time.monotonic()
    for name, command in STEPS[first:]:
        if name == "download" and not args.download:
            continue
        if name == "forecast" and args.fresh_forecast:
            command = command[:-1]
        print(f"--> {name}", flush=True)
        t = time.monotonic()
        result = subprocess.run([sys.executable, *command], cwd=ROOT, env=env, check=False)
        took.append((name, time.monotonic() - t))
        if result.returncode:
            print(f"step {name} failed with code {result.returncode}; stopped", file=sys.stderr)
            sys.exit(result.returncode)
    for name, seconds in took:
        print(f"{name:>10}  {seconds / 60:6.1f} min")
    print(f"{'total':>10}  {(time.monotonic() - started) / 60:6.1f} min")


if __name__ == "__main__":
    main()
