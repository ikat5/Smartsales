"""Settings from .env. Spec names (DATABASE_URL, KAGGLE_*) win; legacy names in the local .env are accepted."""
from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = ROOT / "config"
RAW_DIR = ROOT / "data" / "raw"
DERIVED_DIR = ROOT / "data" / "derived"
REPORTS_DIR = ROOT / "reports"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore", populate_by_name=True)

    database_url: str = Field(validation_alias=AliasChoices("DATABASE_URL", "neo_db_db_url"))
    kaggle_username: str | None = Field(None, validation_alias=AliasChoices("KAGGLE_USERNAME"))
    kaggle_key: str | None = Field(None, validation_alias=AliasChoices("KAGGLE_KEY"))
    kaggle_api_token: str | None = Field(None, validation_alias=AliasChoices("KAGGLE_API_TOKEN", "kagle_api_token"))
    site_company: str | None = Field(None, validation_alias=AliasChoices("SITE_COMPANY"))  # one website = one company (ADR 0002)
    jwt_secret: str | None = Field(None, validation_alias=AliasChoices("JWT_SECRET"))
    firebase_key: str | None = Field(None, validation_alias=AliasChoices("FIREBASE_KEY"))  # the whole service-account JSON; only on the live server
    open_meteo_key: str | None = Field(None, validation_alias=AliasChoices("OPEN_METEO_KEY"))  # a paid key; empty: the free service, which is for non-commercial use only
    redis_url: str = Field("redis://localhost:6379/0", validation_alias=AliasChoices("REDIS_URL"))

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url
        for prefix in ("postgresql://", "postgres://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
