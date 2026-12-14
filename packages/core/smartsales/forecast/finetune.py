"""Fine-tuning hook for partner data. Never run in this project so far: treat it as untested.

Use it only when a partner supplies real sales history, and only if the fine-tuned model then beats
the zero-shot model on the frozen backtest (docs/evaluation_design.md). Do not train a foundation
model from scratch.

Chronos-2: `Chronos2Pipeline.fit`, below. IBM Granite TTM-r2 (Apache-2.0) would need the
`granite-tsfm` package, which is not installed: ask before adding it.
"""

from pathlib import Path
from typing import Any

from smartsales.forecast.chronos import pipeline
from smartsales.forecast.dataset import Dataset


def finetune_chronos2(
    data: Dataset, output_dir: Path, enabled: bool = False, steps: int = 200
) -> Any:
    if not enabled:
        raise RuntimeError("Fine-tuning is off. Pass enabled=True once partner data is approved.")
    frame = data.frame.dropna(subset=["y"])
    series = [{"target": g["y"].to_numpy()} for _, g in frame.groupby("unique_id")]
    return pipeline("chronos2").fit(
        series, prediction_length=2, num_steps=steps, output_dir=output_dir
    )
