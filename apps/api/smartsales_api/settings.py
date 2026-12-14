from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore", env_ignore_empty=True)

    kaggle_api_token: SecretStr
    database_url: SecretStr
    database_url_direct: SecretStr
    jwt_secret: SecretStr
    seed_password: SecretStr
    models_dir: Path = ROOT / "models"
    db_statement_cache_size: int = 0  # raise only for a direct (unpooled) connection
    cookie_secure: bool = True  # browsers treat http://localhost as secure


@lru_cache
def get_settings() -> Settings:
    try:
        return Settings()
    except ValidationError as exc:
        names = ", ".join(sorted(str(e["loc"][0]).upper() for e in exc.errors()))
        # `from None`: pydantic's error carries input values, which may be secrets.
        raise RuntimeError(f"Missing or invalid environment variables: {names}") from None
