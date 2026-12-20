"""Data update window: free by default; the admin can set `update_interval_days` and reopen it."""
from datetime import datetime

from app.clock import DHAKA


def _upload_products(cl, h) -> str:
    r = cl.post("/uploads", headers=h, data={"kind": "products"},
                files={"file": ("products.csv", b"sku,name\nWIN-1,Window test soap\n", "text/csv")})
    assert r.status_code == 201 and r.json()["status"] == "validated", r.text
    return r.json()["upload_id"]


def _opens_after(w) -> int:
    """Calendar days in Bangladesh between the last update and the midnight at which the next one opens."""
    last, nxt = (datetime.fromisoformat(w[k]).astimezone(DHAKA) for k in ("last_update_at", "next_update_at"))
    assert (nxt.hour, nxt.minute, nxt.second) == (0, 0, 0)
    return (nxt.date() - last.date()).days


def test_updates_are_free_until_the_admin_sets_a_limit(world, monkeypatch):
    # no real load job: a running worker would add the product to the shared test company
    monkeypatch.setattr("app.jobs.enqueue", lambda *a, **k: "job-stub")
    cl, h, ha, cid = world["client"], world["h_b"], world["h_admin"], world["b"]
    w = cl.get("/company/sales-history", headers=h).json()["window"]
    assert w["open"] and w["interval_days"] == 0 and w["next_update_at"] is None

    for _ in range(2):  # no limit by default: one update right after another
        r = cl.post("/company/weekly-update", headers=h, json={"upload_ids": [_upload_products(cl, h)]})
        assert r.status_code == 202 and r.json()["job_ids"] == ["job-stub"], r.text
        assert r.json()["window"]["open"] and r.json()["window"]["next_update_at"] is None

    w = cl.put(f"/admin/companies/{cid}/update-window", headers=ha, json={"interval_days": 1}).json()
    assert not w["open"] and 0 < w["seconds_left"] <= 86400 and _opens_after(w) == 1

    again = cl.post("/company/weekly-update", headers=h, json={"upload_ids": [_upload_products(cl, h)]})
    assert again.status_code == 409 and "next update is allowed from" in again.json()["detail"]

    # only the admin moves the window
    assert cl.put(f"/admin/companies/{cid}/update-window", headers=h, json={"interval_days": 1}).status_code == 403
    w = cl.put(f"/admin/companies/{cid}/update-window", headers=ha, json={"interval_days": 3}).json()
    assert w["interval_days"] == 3 and not w["open"]
    assert _opens_after(w) == 3
    assert cl.put(f"/admin/companies/{cid}/update-window", headers=ha, json={"interval_days": -1}).status_code == 422
    w = cl.put(f"/admin/companies/{cid}/update-window", headers=ha, json={"interval_days": 3, "reopen": True}).json()
    assert w["open"] and w["last_update_at"] is None and w["seconds_left"] == 0
    assert cl.get(f"/admin/companies/{cid}", headers=ha).json()["window"]["interval_days"] == 3


def test_update_rejects_unchecked_or_foreign_uploads(world):
    cl = world["client"]
    up = _upload_products(cl, world["h_a"])
    r = cl.post("/company/weekly-update", headers=world["h_b"], json={"upload_ids": [up]})  # company A's file
    assert r.status_code == 404
