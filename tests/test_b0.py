import pytest
from fastapi.testclient import TestClient

from smartsales_api.db.engine import engine_args
from smartsales_api.deps import database_ok, models_loaded
from smartsales_api.main import app
from smartsales_api.settings import Settings, get_settings

REQUIRED = [
    "KAGGLE_API_TOKEN",
    "DATABASE_URL",
    "DATABASE_URL_DIRECT",
    "JWT_SECRET",
    "SEED_PASSWORD",
]


@pytest.fixture(autouse=True)
def fake_env(monkeypatch):
    # Never read the real .env in tests.
    monkeypatch.setitem(Settings.model_config, "env_file", None)
    for name in REQUIRED:
        monkeypatch.setenv(name, "postgresql://u:p@localhost/db")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
    app.dependency_overrides.clear()


def test_missing_variables_are_named_without_values(monkeypatch):
    monkeypatch.delenv("JWT_SECRET")
    monkeypatch.setenv("SEED_PASSWORD", "")
    with pytest.raises(RuntimeError) as exc:
        get_settings()
    assert str(exc.value) == "Missing or invalid environment variables: JWT_SECRET, SEED_PASSWORD"
    assert exc.value.__suppress_context__


def test_healthz():
    with TestClient(app) as client:
        assert client.get("/api/v1/healthz").json() == {"status": "ok"}


@pytest.mark.parametrize(
    ("database", "models", "code"),
    [(True, True, 200), (False, True, 503), (True, False, 503)],
)
def test_readyz(database, models, code):
    app.dependency_overrides[database_ok] = lambda: database
    app.dependency_overrides[models_loaded] = lambda: models
    with TestClient(app) as client:
        response = client.get("/api/v1/readyz")
    assert response.status_code == code
    assert response.json()["checks"] == {"database": database, "models": models}


def test_engine_args_strips_libpq_options():
    url, args = engine_args("postgresql://u:p@host/db?sslmode=require&channel_binding=require")
    assert url.drivername == "postgresql+asyncpg"
    assert dict(url.query) == {}
    assert args["ssl"] == "require"


def test_engine_args_does_not_leak_bad_url():
    with pytest.raises(RuntimeError) as exc:
        engine_args("not-a-url-secret")
    assert "secret" not in str(exc.value)
