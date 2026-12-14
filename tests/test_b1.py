import zipfile
from datetime import date

import polars as pl

from smartsales.data import fetch, interim, open_meteo


def test_snake_columns():
    names = ["Shop Code", "shopCode", "GPSLatitude", " total_(tk) "]
    assert interim.snake_columns(names) == ["shop_code", "shop_code_2", "gps_latitude", "total_tk"]


def test_convert_keeps_every_row_and_late_text(tmp_path):
    src = tmp_path / "raw" / "a" / "t.csv"
    src.parent.mkdir(parents=True)
    src.write_text("A Value\n1\n\nNA\nM\n")
    out = interim.convert(src, tmp_path / "raw", tmp_path / "interim")
    rows, columns = interim.profile(out)
    assert rows == 4
    assert columns == [("a_value", "String", 2)]


def test_last_complete_month_end():
    assert open_meteo.last_complete_month_end(date(2026, 12, 13)) == date(2026, 11, 30)
    assert open_meteo.last_complete_month_end(date(2027, 1, 1)) == date(2026, 12, 31)


def test_weather_cache(tmp_path):
    path = tmp_path / "d.parquet"
    assert not open_meteo.is_cached(path, date(2026, 11, 30))
    pl.DataFrame({"date": [date(2026, 10, 31)]}).write_parquet(path)
    assert not open_meteo.is_cached(path, date(2026, 11, 30))
    assert open_meteo.is_cached(path, date(2026, 10, 31))


def test_hand_downloaded_zip_is_used_without_calling_kaggle(tmp_path):
    with zipfile.ZipFile(tmp_path / "comp.zip", "w") as z:
        z.writestr("train.csv", "a\n1\n")
    assert fetch.fetch_kaggle(tmp_path, "comp", competition=True) is None
    assert (tmp_path / "train.csv").exists()


def test_unreadable_archive_is_reported_not_fatal(tmp_path):
    (tmp_path / "broken.zip").write_bytes(b"not a zip")
    with zipfile.ZipFile(tmp_path / "good.zip", "w") as z:
        z.writestr("train.csv", "a\n1\n")
    assert fetch.unzip_all(tmp_path) == ["broken.zip"]
    assert (tmp_path / "train.csv").exists()
