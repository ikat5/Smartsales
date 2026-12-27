"""A fault inside our server answers with JSON, so the pages can tell it from a server that sleeps."""
from fastapi.testclient import TestClient

from app import security
from app.main import app


def test_a_fault_answers_with_json_and_no_detail(monkeypatch):
    def broken(*_a, **_k):
        raise RuntimeError("secret detail")
    monkeypatch.setattr(security, "get_engine", broken)
    token = security.issue_token("00000000-0000-0000-0000-000000000000", "sr")
    r = TestClient(app, raise_server_exceptions=False).get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 500 and r.json()["detail"] and "secret" not in r.text
