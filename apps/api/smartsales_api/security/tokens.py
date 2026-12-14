import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from pwdlib import PasswordHash

ACCESS_MINUTES = 15
REFRESH_DAYS = 14

_hasher = PasswordHash.recommended()  # Argon2id
_DUMMY_HASH = _hasher.hash("no such user")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, hashed: str | None) -> bool:
    """Takes the same time whether or not the user exists."""
    ok = _hasher.verify(password, hashed or _DUMMY_HASH)
    return ok and hashed is not None


def issue_access(user_id: UUID, secret: str) -> str:
    now = datetime.now(UTC)
    claims = {"sub": str(user_id), "iat": now, "exp": now + timedelta(minutes=ACCESS_MINUTES)}
    return jwt.encode(claims, secret, algorithm="HS256")


def read_access(token: str, secret: str) -> UUID | None:
    try:
        claims = jwt.decode(
            token, secret, algorithms=["HS256"], options={"require": ["sub", "exp"]}
        )
        return UUID(claims["sub"])
    except (jwt.PyJWTError, ValueError):
        return None


def new_refresh() -> tuple[str, str]:
    """(token for the cookie, hash stored in the database)."""
    token = secrets.token_urlsafe(48)
    return token, hash_refresh(token)


def hash_refresh(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
