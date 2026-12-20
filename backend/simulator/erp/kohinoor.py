"""Kohinoor demo company in one command (Z1):  python -m simulator.erp.kohinoor [--price-list PRICES.xls]

Creates the company `kohinoor` with 1 management, 1 production, 2 dealers and 3 SRs, imports the client's price list
through the A5 import path, then runs every lane's demo seeder (tag `simulated`). One transaction, so a failure leaves
nothing half-made, and a second run changes nothing. The price list is client data: pass its path, never commit it.

Passwords: SMARTSALES_DEMO_PASSWORD (same for every new user), else a random one per new user. They are printed once,
at the end, and nowhere else. Existing users keep their password.
"""
import argparse
import os
import secrets
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import text

from app import uploads
from app.db import get_engine
from app.factory import excel_import
from app.security import create_user
from simulator.erp.__main__ import run as run_seeders

SLUG, NAME = "kohinoor", "Kohinoor"
SHOP_LIMIT = 200  # what lane C's seeder takes: 4 markets x 2 routes x 25 shops


@dataclass(frozen=True)
class Person:
    role: str
    email: str | None
    phone: str | None
    name: str
    code: str | None = None  # dealers.code for a dealer, salesmen.ext_id for an SR


def build_people() -> list[Person]:
    """The seven demo logins. The 0100 numbers belong to no operator, so nobody real is called. Pure."""
    people = [Person("company_user", "management@kohinoor.demo", None, "Kohinoor Management"),
              Person("production", "production@kohinoor.demo", None, "Kohinoor Production")]
    people += [Person("dealer", None, f"+8801000{800000 + i:06d}", f"Kohinoor Dealer {i}", f"KOH-D{i}") for i in (1, 2)]
    # DEMO-SR-n is the ext_id lane C's seeder uses, so these SRs get its routes and assignments too
    people += [Person("sr", None, f"+8801000{900000 + i:06d}", f"Kohinoor SR {i}", f"DEMO-SR-{i}") for i in (1, 2, 3)]
    return people


def pick_password(shared: str | None) -> str:
    return shared or secrets.token_urlsafe(12)


def ensure_company(conn) -> tuple[object, bool]:
    row = conn.execute(text("select id from companies where slug = :s"), {"s": SLUG}).scalar()
    if row is not None:
        return row, False
    cid = conn.execute(text("""insert into companies (id, slug, name, profile)
                               values (gen_random_uuid(), :s, :n, '{"simulated": true}') returning id"""),
                       {"s": SLUG, "n": NAME}).scalar_one()
    return cid, True


def _link_id(conn, cid, p: Person) -> dict:
    """Create (once) the dealers / salesmen row a dealer or SR login points to."""
    if p.role == "dealer":
        conn.execute(text("""insert into dealers (company_id, code, name, area, phone, source_tag)
                             values (:c, :k, :n, 'Demo area', :p, 'simulated') on conflict (company_id, code) do nothing"""),
                     dict(c=cid, k=p.code, n=p.name, p=p.phone))
        return {"dealer_id": conn.execute(text("select id from dealers where company_id = :c and code = :k"),
                                          dict(c=cid, k=p.code)).scalar_one()}
    if p.role == "sr":
        conn.execute(text("""insert into salesmen (company_id, ext_id, name, phone, attrs, source_tag)
                             values (:c, :k, :n, :p, '{}', 'simulated') on conflict (company_id, ext_id) do nothing"""),
                     dict(c=cid, k=p.code, n=p.name, p=p.phone))
        return {"salesman_id": conn.execute(text("select id from salesmen where company_id = :c and ext_id = :k"),
                                            dict(c=cid, k=p.code)).scalar_one()}
    return {}


def ensure_people(conn, cid, shared_password: str | None) -> list[tuple[str, str, str | None]]:
    """Returns (role, login, password) per person; password is None when the user already existed."""
    out = []
    for p in build_people():
        login = p.email or p.phone
        found = conn.execute(text("select company_id from users where email = :e or phone = :p"),
                             dict(e=p.email, p=p.phone)).first()
        if found is not None:
            if found[0] != cid:
                raise SystemExit(f"{login} already belongs to another company; remove it first.")
            out.append((p.role, login, None))
            continue
        pw = pick_password(shared_password)
        create_user(conn, p.email, pw, p.role, cid, phone=p.phone, **_link_id(conn, cid, p))
        out.append((p.role, login, pw))
    return out


def copy_public_shops(conn, cid) -> int:
    """Give the company simulated shops (copies of public ones, in H3 order) so lane C has routes to build.
    Skipped once the company has shops of its own. Idempotent: a copy is keyed by the public shop's id."""
    return conn.execute(text("""insert into shops (company_id, source, ext_id, name, shop_type, tier, union_or_ward_id,
            upazila_id, h3, gps_imputed, attrs, source_tag, geom)
        select :c, 'simulator', 'KOH-' || s.id, s.name, s.shop_type, s.tier, s.union_or_ward_id, s.upazila_id, s.h3,
               s.gps_imputed, '{"copied_public_shop": true}', 'simulated', s.geom
        from (select * from shops where company_id is null and geom is not null order by h3, id limit :n) s
        where not exists (select 1 from shops where company_id = :c and source <> 'simulator')
        on conflict do nothing"""), {"c": cid, "n": SHOP_LIMIT}).rowcount


def import_price_list(conn, cid, path: Path) -> dict:
    """The A5 path: read the sheet, detect the header, map the columns, run the quality checks, load the valid rows."""
    raw = path.read_bytes()
    _, _, grid = excel_import.read_raw_grid(raw, path.name)
    h_row, sub = excel_import.detect_header_row(grid, "products")
    headers, rows = excel_import.extract_table(grid, h_row, sub)
    df, _ = excel_import.apply_mapping(headers, rows, "products", excel_import.suggest_mapping(headers, "products", rows))
    df, rep = uploads.read_csv(excel_import.to_canonical_csv(df), "products")
    valid = None if df is None else uploads.validate("products", df, rep, conn, cid)
    if valid is None or rep.fatal or valid.empty:
        raise SystemExit("The price list failed the quality checks: " + "; ".join(i["message"] for i in rep.issues))
    return {"rows_in": rep.rows_in, "rows_valid": len(valid), **uploads.load("products", valid, conn, cid)}


def seed_demo_flows(conn) -> dict[str, dict[str, int]]:
    """All lanes, twice. shortcut: lane A runs before lane C creates its SRs, so their targets only appear on a second
    pass; two passes make the rerun of the whole bootstrap a no-op. Drop this when the seeders are order-independent."""
    first, second = run_seeders(conn, SLUG), run_seeders(conn, SLUG)
    return {lane: {t: n + second[lane].get(t, 0) for t, n in tables.items()} for lane, tables in first.items()}


def bootstrap(conn, price_list: Path | None = None, shared_password: str | None = None) -> dict:
    cid, created = ensure_company(conn)
    logins = ensure_people(conn, cid, shared_password)
    shops = copy_public_shops(conn, cid)
    prices = import_price_list(conn, cid, price_list) if price_list else None
    return {"company_id": cid, "company_created": created, "logins": logins, "shops_copied": shops,
            "price_list": prices, "seeded": seed_demo_flows(conn)}


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="python -m simulator.erp.kohinoor", description=__doc__.split("\n")[0])
    ap.add_argument("--price-list", type=Path, help="the client's price list (.xls/.xlsx); read, never copied")
    args = ap.parse_args(argv)
    shared = os.environ.get("SMARTSALES_DEMO_PASSWORD") or None
    with get_engine().begin() as conn:
        done = bootstrap(conn, args.price_list, shared)
    print(f"company {SLUG}: {'created' if done['company_created'] else 'already there'}; shops copied {done['shops_copied']}; "
          f"price list: {done['price_list'] or 'not given'}")
    for lane, tables in done["seeded"].items():
        print(f"{lane}: " + (", ".join(f"{t} {n}" for t, n in tables.items()) or "nothing to seed yet"))
    print("\nLogins (shown once; an existing user keeps its password):")
    for role, login, pw in done["logins"]:
        print(f"  {role:13} {login:28} " + ("(set from SMARTSALES_DEMO_PASSWORD)" if pw and shared else pw or "(exists)"))


if __name__ == "__main__":
    main()
