"""Create a user from the command line (the first admin cannot be made through the API).

Usage: python -m app.manage create-user EMAIL --role admin
       python -m app.manage create-user EMAIL --role company_user --company SLUG
The password is read from the SMARTSALES_PASSWORD env var, or prompted; it is never a command-line argument.
"""
import argparse
import getpass
import os

from sqlalchemy import text

from app.db import get_engine
from app.security import ROLES, create_user


def main() -> None:
    ap = argparse.ArgumentParser(description="Sylhet SmartSales user admin")
    sub = ap.add_subparsers(dest="cmd", required=True)
    cu = sub.add_parser("create-user")
    cu.add_argument("email")
    cu.add_argument("--role", choices=ROLES, required=True)
    cu.add_argument("--company", help="company slug (needed for company_user)")
    a = ap.parse_args()
    password = os.environ.get("SMARTSALES_PASSWORD") or getpass.getpass("Password: ")
    with get_engine().begin() as c:
        cid = None
        if a.company:
            cid = c.execute(text("select id from companies where slug = :s"), {"s": a.company}).scalar()
            if cid is None:
                raise SystemExit(f"No company with slug {a.company}")
        uid = create_user(c, a.email, password, a.role, cid)
    print(f"created {a.role} {a.email.lower()} ({uid})")


if __name__ == "__main__":
    main()
