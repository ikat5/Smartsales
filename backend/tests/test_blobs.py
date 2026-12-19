"""Engine results are kept in the database too, so a wiped disk (a Render deploy) gets them back."""
import uuid

import pandas as pd

import engines.data as D
import engines.run as R
from app import blobs


def test_result_survives_a_wiped_disk(tmp_path, monkeypatch):
    cid = str(uuid.uuid4())
    monkeypatch.setattr(D, "CACHE", tmp_path / "a")
    R.save(cid, "forecast", {"series": pd.DataFrame({"x": [1, 2], "l": [[1], [2, 3]]})}, {"tag": "test"})
    try:
        monkeypatch.setattr(D, "CACHE", tmp_path / "b")              # a fresh, empty disk
        r = R.load_result(cid, "forecast", ("series",))
        assert r["summary"]["tag"] == "test" and r["series"].x.tolist() == [1, 2]
        assert R.load_result(cid, "hotspots") is None
    finally:
        blobs.delete(f"results/{cid}")
    assert R.load_result(str(uuid.uuid4()), "forecast") is None



def test_run_on_another_machine_replaces_the_disk_copy(tmp_path, monkeypatch):
    cid = str(uuid.uuid4())
    try:
        monkeypatch.setattr(D, "CACHE", tmp_path / "api")
        R.save(cid, "forecast", {}, {"run_id": "old"})
        monkeypatch.setattr(D, "CACHE", tmp_path / "worker")
        R.save(cid, "forecast", {}, {"run_id": "new"})
        monkeypatch.setattr(D, "CACHE", tmp_path / "api")
        assert R.load_result(cid, "forecast")["summary"]["run_id"] == "new"
    finally:
        blobs.delete(f"results/{cid}")
