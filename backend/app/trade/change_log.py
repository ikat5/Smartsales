"""Who approved, refused or changed what (section 6 of MASTER_PROMPT.md). Only added to."""
import json
from datetime import datetime

from sqlalchemy import text


def log_change(conn, cid, at: datetime, user_id, what: str, subject: str | None, before=None, after=None, note: str | None = None, tag: str = "real") -> None:
    conn.execute(text("""insert into change_log (company_id, at, user_id, what, subject, before, after, note, source_tag)
        values (:c, :at, :u, :w, :s, cast(:b as jsonb), cast(:a as jsonb), :n, :t)"""),
                 {"c": cid, "at": at, "u": user_id, "w": what, "s": subject and subject[:200], "b": None if before is None else json.dumps(before, default=str),
                  "a": None if after is None else json.dumps(after, default=str), "n": note, "t": tag})
