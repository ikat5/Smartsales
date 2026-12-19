"""F4: the report frame on fixture rows (no database)."""
import csv
import io
from datetime import date

import pandas as pd
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app import clock
from app.report_frame import Column, Report, build, fetch, report_query, respond, search, to_csv, weakest_tag

PUSHES = Report("failed-pushes", keys=[Column("product", "Product")],
                measures=[Column("qty", "Pieces", "number"), Column("shop_id", "Shops", "number", agg="nunique")])
TOTAL = Report("total", measures=[Column("qty", "Pieces", "number")])
COLS = ["sr_id", "sr", "sr_phone", "market_id", "market", "region", "product", "shop_id", "qty", "source_tag"]
ROWS = [
    [1, "Hasan Ali", "01711000001", 10, "Colony Bazar", "Sylhet", "Tibet Detergent", 100, 5, "real"],
    [1, "Hasan Ali", "01711000001", 10, "Colony Bazar", "Sylhet", "Tibet Detergent", 100, 2, "real"],
    [2, "Hasan Ali", "01711000002", 11, "Station Road", "Habiganj", "Tibet Detergent", 101, 3, "simulated"],
    [3, "রহিম", None, 11, "Station Road", "Habiganj", "Beli Soap", 102, 4, "real"],
    [None, None, None, None, None, None, "Beli Soap", 103, 1, "real"],
]


@pytest.fixture
def df():
    return pd.DataFrame(ROWS, columns=COLS)


def table(report, df, q="", group="overall"):
    columns, rows = build(report, df, q, group)
    return [tuple(r[c.key] for c in columns) for r in rows]


def test_group_by_person_keeps_two_srs_with_the_same_name_apart(df):
    assert table(PUSHES, df, group="person") == [
        ("Hasan Ali", "01711000001", "Tibet Detergent", 7, 1), ("Hasan Ali", "01711000002", "Tibet Detergent", 3, 1),
        ("রহিম", None, "Beli Soap", 4, 1), ("Not assigned", None, "Beli Soap", 1, 1)]


def test_group_by_area_region_and_overall(df):
    assert table(PUSHES, df, group="area") == [
        ("Colony Bazar", "Tibet Detergent", 7, 1), ("Station Road", "Beli Soap", 4, 1),
        ("Station Road", "Tibet Detergent", 3, 1), ("Not assigned", "Beli Soap", 1, 1)]
    assert table(TOTAL, df, group="region") == [("Habiganj", 7), ("Sylhet", 7), ("Not assigned", 1)]
    assert table(PUSHES, df) == [("Beli Soap", 5, 2), ("Tibet Detergent", 10, 2)]
    assert table(TOTAL, df) == [(15,)]


def test_every_grouping_adds_up_to_the_same_total(df):
    for group in ("person", "area", "region", "overall"):
        assert sum(r[-1] for r in table(TOTAL, df, group=group)) == 15


@pytest.mark.parametrize("q, pieces", [
    ("hasan", 10), ("HASAN ALI", 10), ("  beli ", 5), ("রহিম", 4), ("station", 7), ("habiganj", 7),  # names, product
    ("01711000002", 3), ("+880 1711-000002", 3), ("000001", 7),                                        # mobile
    ("", 15), ("nobody", 0), ("a.*", 0), ("-", 0)])
def test_search(df, q, pieces):
    assert search(df, q).qty.sum() == pieces


def test_search_finds_bangla_typed_with_other_code_points():
    df = pd.DataFrame({"shop": ["\u09a6\u09df\u09be\u09b2 \u09b8\u09cd\u099f\u09cb\u09b0"]})  # the letter as one code point
    assert len(search(df, "\u09a6\u09af\u09bc\u09be\u09b2")) == 1                            # the same letter as two


def test_no_rows_gives_headings_and_an_empty_table(df):
    columns, rows = build(PUSHES, df.iloc[0:0], "", "person")
    assert [c.label for c in columns] == ["SR", "Mobile", "Product", "Pieces", "Shops"] and rows == []
    assert build(PUSHES, df, "nobody", "overall")[1] == []


def test_row_tag_is_the_weakest_of_its_detail_rows(df):
    tags = {r["product"]: r["source_tag"] for r in build(PUSHES, df, "", "overall")[1]}
    assert tags == {"Tibet Detergent": "simulated", "Beli Soap": "real"}
    assert weakest_tag(["real", "benchmark", "estimated"]) == "estimated" and weakest_tag(["quote_needed", "simulated"]) == "quote_needed"


def test_a_missing_column_names_the_report_and_the_column(df):
    with pytest.raises(ValueError, match="'total' needs the columns region"):
        build(TOTAL, df.drop(columns="region"), "", "region")


def test_csv_rows_equal_the_table_rows(df):
    columns, rows = build(PUSHES, df, "", "person")
    text = to_csv(columns, rows)
    assert text.startswith("\ufeff")  # Excel reads Bangla
    head, *body = csv.reader(io.StringIO(text[1:]))
    assert head == ["SR", "Mobile", "Product", "Pieces", "Shops", "Source"]
    assert body == [["" if r[c.key] is None else str(r[c.key]) for c in columns] + [r["source_tag"]] for r in rows]


def test_csv_does_not_run_uploaded_text_as_a_formula():
    cols = [Column("sr", "SR"), Column("sr_phone", "Mobile"), Column("qty", "Pieces", "number")]
    text = to_csv(cols, [dict(sr='=HYPERLINK("http://x")', sr_phone="+8801711000001", qty=-3, source_tag="real")])
    assert next(csv.reader([text.splitlines()[1]])) == ["'=HYPERLINK(\"http://x\")", "+8801711000001", "-3", "real"]


def test_fetch_refuses_sql_without_the_company_or_the_dates():
    with pytest.raises(ValueError, match="must filter by :cid"):
        fetch(None, "select * from orders where day between :date_from and :date_to", "c", None)


@pytest.fixture
def client(df):
    """A test report served the way a lane serves one, on 20 December 2026."""
    app = FastAPI()

    @app.get("/r")
    def r(q=Depends(report_query)):
        return respond(PUSHES, df if q.date_from <= q.date_to else df.iloc[0:0], q)

    app.dependency_overrides[clock.today] = lambda: date(2026, 12, 20)
    return TestClient(app)


def test_endpoint_defaults_to_the_last_seven_days(client):
    r = client.get("/r").json()
    assert (r["date_from"], r["date_to"], r["group"]) == ("2026-12-14", "2026-12-20", "overall")
    assert r["columns"][0] == {"key": "product", "label": "Product", "kind": "text"}
    assert r["rows"][0] == {"product": "Beli Soap", "qty": 5, "shop_id": 2, "source_tag": "real"}
    r = client.get("/r?date_to=2026-11-30").json()
    assert r["date_from"] == "2026-11-24"


def test_endpoint_empty_range_is_empty_and_bad_input_is_422(client):
    r = client.get("/r?date_from=2026-12-20&date_to=2026-12-01")
    assert r.status_code == 200 and r.json()["rows"] == []
    for bad in ("date_from=yesterday", "group=country", "format=xml", "q=" + "x" * 101):
        assert client.get(f"/r?{bad}").status_code == 422


def test_endpoint_csv_has_the_rows_of_the_table(client):
    rows = client.get("/r?group=area&q=station").json()["rows"]
    r = client.get("/r?group=area&q=station&format=csv")
    assert r.headers["content-type"].startswith("text/csv")
    assert 'filename="failed-pushes_area_2026-12-14_2026-12-20.csv"' in r.headers["content-disposition"]
    body = list(csv.reader(io.StringIO(r.text.lstrip("\ufeff"))))[1:]
    assert body == [[str(v) for v in row.values()] for row in rows] and len(body) == 2
