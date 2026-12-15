"""Inventory endpoints: one company's results only, filters, shop detail, CSV export, source tags."""
import shutil

import pytest

from engines import data as D
from engines import inventory as IV
from engines.run import save
from tests.test_inventory import make, sales, series


@pytest.fixture
def a_inventory(world):
    cid = world["a"]
    r = IV.run(make([series(1, 10, 7), series(2, 10, 7), series(3, 10, 7, width=4), series(1, 20, 0.0)],
                    [(1, 10, "2026-11-30", 0, 0), (2, 10, "2026-11-30", 200, 0), (1, 20, "2026-11-30", 6, 0)],
                    [sales(1, 10, 7), sales(2, 10, 7), sales(3, 10, 7), sales(1, 20, [3] * 4 + [0] * 14)]))
    save(cid, "inventory", {"items": r.items, "shops": r.shops, "assortment": r.assortment, "transfers": r.transfers},
         {"tag": "real", "stock_tag": "real", "run_id": "test", **r.meta})
    yield cid
    shutil.rmtree(D.CACHE / str(cid) / "results" / "inventory", ignore_errors=True)


def test_inventory_endpoints(world, a_inventory):
    cl, ha = world["client"], world["h_a"]
    s = cl.get("/engines/inventory", headers=ha)
    assert s.status_code == 200, s.text
    body = s.json()
    assert body["tag"] == "real" and body["summary"]["totals"]["out_of_stock"] == 1
    assert body["shops"]["total"] == 3 and body["shops"]["items"][0]["shop_id"] == 1      # most urgent first

    risk = cl.get("/engines/inventory/stockout-risk", headers=ha).json()
    assert [i["status"] for i in risk["items"]] == ["out_of_stock"] and risk["items"][0]["why"]

    over = cl.get("/engines/inventory/overstock", headers=ha).json()
    assert {i["status"] for i in over["items"]} == {"overstock", "slow"}
    assert over["transfers"][0]["from_name"] == "Karim Traders" and over["transfers"][0]["to_name"] == "Rahman Store"

    items = cl.get("/engines/inventory/items", headers=ha, params={"status": ["slow", "no_stock_count"]}).json()
    assert {i["status"] for i in items["items"]} == {"slow", "no_stock_count"}
    assert cl.get("/engines/inventory/items", headers=ha, params={"q": "karim"}).json()["total"] == 1
    assert cl.get("/engines/inventory/items", headers=ha, params={"status": "nope"}).status_code == 422

    rem = cl.get("/engines/inventory/assortment", headers=ha, params={"change": "remove"}).json()
    assert rem["total"] == 1 and rem["items"][0]["sku"] == "CREAM"

    shop = cl.get("/engines/inventory/shops/1", headers=ha).json()
    assert shop["shop"]["name"] == "Rahman Store" and len(shop["items"]) == 2 and len(shop["transfers"]) == 1
    assert cl.get("/engines/inventory/shops/999", headers=ha).status_code == 404

    csv = cl.get("/engines/inventory/export.csv", headers=ha)
    assert csv.status_code == 200 and csv.text.splitlines()[0].startswith("shop_id,shop_name")


def test_inventory_is_isolated(world, a_inventory):
    cl, hb = world["client"], world["h_b"]
    assert cl.get("/engines/inventory", headers=hb).status_code == 404          # B has no results of its own
    for path in ("/engines/inventory", "/engines/inventory/items", "/engines/inventory/shops/1",
                 "/engines/inventory/export.csv"):
        assert cl.get(path, headers=hb, params={"company_id": str(a_inventory)}).status_code == 403, path
