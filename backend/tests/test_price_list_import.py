"""Price list import: a product keeps its own price whatever the row order, and every row of the file is accounted for."""
import numpy as np
import pytest

from app import uploads
from app.factory import excel_import as X

HEAD = "S.L,NAME OF PRODUCTS,WEIGHT,TRADE PRICE,M.R.P\n"


def run(body: str, existing=(), head: str = HEAD, mapping=None):
    """CSV text -> (valid rows, report), through the same steps as the import endpoints."""
    _, _, grid = X.read_raw_grid((head + body).encode(), "list.csv")
    h, sub = X.detect_header_row(grid, "products")
    headers, rows = X.extract_table(grid, h, sub)
    df, stats = X.apply_mapping(headers, rows, "products", mapping or X.suggest_mapping(headers, "products", rows), existing)
    parsed, rep = uploads.read_csv(X.to_canonical_csv(df), "products", stats["lines"], stats["notes"])
    return uploads.validate("products", parsed, rep, None, "x"), rep.as_dict()


def prices(df):
    return {n: (float(t), float(m)) for n, t, m in zip(df.name, df.ptr, df.mrp)}


def test_a_serial_number_is_never_the_product_code():
    one, _ = run("1,Soap,75 GM,48,55\n2,Cream,50 GM,85,100\n")
    two, _ = run("1,Cream,50 GM,90,110\n2,Balm,10 GM,20,25\n3,Soap,75 GM,50,58\n")
    a, b = dict(zip(one.name, one.sku)), dict(zip(two.name, two.sku))
    assert a["Soap"] == b["Soap"] and a["Cream"] == b["Cream"] and len(set(b.values())) == 3
    assert prices(two)["Soap"] == (50, 58) and prices(two)["Cream"] == (90, 110)


def test_a_saved_mapping_to_the_serial_number_is_ignored_and_reported():
    saved = {"sku": "S.L", "name": "NAME OF PRODUCTS", "weight_g": "WEIGHT", "ptr": "TRADE PRICE", "mrp": "M.R.P"}
    df, rep = run("1,Soap,75 GM,48,55\n2,Cream,50 GM,85,100\n", mapping=saved)
    assert df.sku.str.startswith("SKU-").all()
    assert any(i["check"] == "serial_number" for i in rep["issues"])


def test_an_sl_column_that_holds_real_codes_is_still_used():
    df, _ = run("0227,Soap,75 GM,48,55\n1501,Cream,50 GM,85,100\n")
    assert df.sku.tolist() == ["0227", "1501"]


@pytest.mark.parametrize("values, want", [
    (["1", "2", "3"], True), (["1", "", "2"], True), (["1", "2", "1", "2"], True), (["01", "02"], True),
    (["0227", "0228"], False), (["1", "3"], False), (["A1"], False), (["", ""], False), ([], False)])
def test_is_serial(values, want):
    assert X.is_serial(values) is want


def test_a_price_goes_to_the_product_the_company_already_has():
    have = [dict(sku="SOAP-100", name="Beauty soap 100 g", weight_g=112.0, volume=None),
            dict(sku="LOT-200", name="Body lotion 200 ml", weight_g=230.0, volume=None),
            dict(sku="OLD", name="Night cream", weight_g=50.0, volume=None)]
    df, rep = run("1,BEAUTY SOAP,100 GM,60,70\n2,Body Lotion,200 ML,272,320\n3,Night cream,20 GM,30,40\n4,Night Cream,50 gm,80,90\n", have)
    assert df.sku.tolist()[:2] == ["SOAP-100", "LOT-200"]
    assert df.sku.tolist()[2].startswith("SKU-") and df.sku.tolist()[3] == "OLD"  # another size is another product
    assert any(i["check"] == "matched" and i["rows"] == 3 for i in rep["issues"])


def test_two_existing_products_with_one_name_are_not_guessed():
    have = [dict(sku="A", name="Soap", weight_g=75.0, volume=None), dict(sku="B", name="Soap", weight_g=75.0, volume=None)]
    df, rep = run("1,Soap,75 GM,48,55\n2,Cream,50 GM,85,100\n", have)
    assert df.name.tolist() == ["Cream"]
    assert "A, B" in " ".join(rep["failed_rows"][0]["reasons"])


def test_every_row_is_accounted_for_with_its_line_in_the_file():
    df, rep = run("1,Soap,75 GM,48/-,55\n,,,,\n2,,50 GM,85,100\n3,Soap,75 gm,49,56\n4,Oil,170 ML,abc,60\n5,Balm,10 GM,20,-5\n6,Gel,20 GM,10,12\n")
    assert prices(df) == {"Soap": (48, 55), "Gel": (10, 12)}
    assert (rep["rows_in"], rep["rows_valid"], rep["rows_excluded"], rep["rows_duplicate"]) == (6, 2, 4, 1)
    got = {f["line"]: " ".join(f["reasons"]) for f in rep["failed_rows"]}
    assert sorted(got) == [4, 5, 6, 7]  # line 1 is the header, line 3 is empty
    assert "name" in got[4] and "Duplicate" in got[5] and "not a number" in got[6] and "negative" in got[7]


def test_values_the_table_cannot_hold_fail_their_row_not_the_whole_file():
    head = "sku,name,mrp,ptr,case_size,pack_type\n"
    _, rep = run(f"A,{'x' * 201},5,4,12,jar\nB,Big,99999999999,4,12,jar\nC,Half,5,4,12.5,jar\nD,Pack,5,4,12,{'y' * 17}\nE,Good,5,4,12,jar\n", head=head)
    assert rep["rows_valid"] == 1 and len(rep["failed_rows"]) == 4


def test_a_product_without_a_price_is_loaded_with_a_warning():
    df, rep = run("1,Soap,75 GM,,\n2,Cream,50 GM,-,100\n")
    assert len(df) == 2
    assert next(i for i in rep["issues"] if i["check"] == "no_price")["rows"] == 1


@pytest.mark.parametrize("raw, want", [("120/-", "120"), ("Tk 1,250/=", "1250"), ("85 Tk", "85"), ("১২০.৫০", "120.50"), ("-", ""), ("-5", "-5"), ("abc", "abc")])
def test_clean_money_accepts_the_ways_prices_are_written(raw, want):
    assert X.clean_money(raw) == want


@pytest.mark.parametrize("raw, want", [(12345.67, "12345.67"), (48.0, "48"), (8.5, "8.5"), (47.99999999999, "48"), (1234567.89, "1234567.89")])
def test_a_price_keeps_its_decimals(raw, want):
    assert X._cell_str(raw) == want


def test_headers_with_a_unit_are_recognised_but_a_carton_price_is_not_a_piece_price():
    m = X.suggest_mapping(["Product Name", "T.P. (Tk)", "MRP (BDT)", "Trade Price (CTN)"], "products")
    assert m["ptr"] == "T.P. (Tk)" and m["mrp"] == "MRP (BDT)"
    assert "ptr" not in X.suggest_mapping(["Product Name", "Trade Price (CTN)"], "products")


def test_plain_csv_prices_with_commas_load():
    df, rep = uploads.read_csv(b'sku,name,mrp,ptr\nA,Soap,"Tk 1,250.50","1,100"\n', "products")
    ok = uploads.validate("products", df, rep, None, "x")
    assert (float(ok.mrp.iloc[0]), float(ok.ptr.iloc[0])) == (1250.5, 1100)


def test_failed_rows_are_capped_but_still_counted():
    df, rep = uploads.read_csv(("sku,name\n" + ",x\n" * 500).encode(), "products")
    uploads.validate("products", df, rep, None, "x")
    r = rep.as_dict()
    assert r["rows_excluded"] == 500 and len(r["failed_rows"]) == uploads.MAX_FAILED_ROWS and not np.any(~rep.bad)


# ---------- with the database: the whole flow over the API ----------
def _send(world, body: str, name="list.csv", h="h_a"):
    r = world["client"].post("/uploads", headers=world[h], data={"kind": "products"}, files={"file": (name, body.encode())})
    assert r.status_code == 201, r.text
    return r.json()


def _load(world, eng, body: str) -> dict:
    """Upload, confirm, and run only this job (run_pending would also run jobs of other companies)."""
    from types import SimpleNamespace

    from app import jobs
    up = _send(world, body)
    return jobs.load_upload(SimpleNamespace(params={"upload_id": up["upload_id"]}, company_id=world["a"]))


def test_next_months_list_updates_the_right_products(world, eng, q):
    _load(world, eng, "sku,name,category,mrp,ptr,cogs\nSOAP-1,Soap 75 g,sachet_soap,55,48,20\nCRM-1,Cream 50 g,powder,100,85,40\n")
    done = _load(world, eng, HEAD + "1,Cream,50 GM,90.25,110\n2,Balm,10 GM,20,25\n3,Soap,75 GM,50,58\n4,Soap,75 GM,51,59\n5,Oil,20 GM,abc,9\n")
    assert done == dict(rows_written=3, rows_new=1, rows_updated=2, rows_valid=3, rows_excluded=2)
    p = q("select sku, name, category, ptr::float ptr, mrp::float mrp, cogs::float cogs from products where company_id = :c "
          "and (sku in ('SOAP-1', 'CRM-1') or name = 'Balm')", c=world["a"]).set_index("sku")
    assert len(p) == 3
    assert p.loc["SOAP-1", ["ptr", "mrp", "cogs", "category"]].tolist() == [50, 58, 20, "sachet_soap"]
    assert p.loc["CRM-1", ["ptr", "mrp", "cogs", "category"]].tolist() == [90.25, 110, 40, "powder"]


def test_a_code_that_changes_its_name_is_flagged(world, eng):
    _load(world, eng, "sku,name,ptr\nZ1,Alpha,5\n")
    rep = _send(world, "sku,name,ptr\nZ1,Omega,7\n")["report"]
    assert any(i["check"] == "renamed" and i["examples"] == [2] for i in rep["issues"])
    other = _send(world, "sku,name,ptr\nZ1,Omega,7\n", h="h_b")["report"]  # another company's products are not seen
    assert not any(i["check"] == "renamed" for i in other["issues"])


def test_a_csv_that_cannot_be_mapped_names_the_missing_columns(world):
    up = _send(world, "foo,bar\n1,2\n")
    assert up["status"] == "rejected" and "Missing required columns" in up["report"]["issues"][0]["message"]
