"""Run every Phase 1 ETL step in dependency order. Each step is idempotent.

Usage: python -m etl.run_all [--from STEP] [--m5]
"""
import importlib
import sys

STEPS = ["boundaries", "census", "population", "osm", "shops", "weather", "flood", "h3_features", "calendar",
         "costs", "kaggle_fetch", "report"]


def main(argv: list[str]) -> None:
    start = argv[argv.index("--from") + 1] if "--from" in argv else STEPS[0]
    for step in STEPS[STEPS.index(start):]:
        print(f"\n##### etl.{step}", flush=True)
        mod = importlib.import_module(f"etl.{step}")
        mod.main("--m5" in argv) if step == "kaggle_fetch" else mod.main()


if __name__ == "__main__":
    main(sys.argv[1:])
