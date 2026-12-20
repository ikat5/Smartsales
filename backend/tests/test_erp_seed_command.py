"""`python -m simulator.erp --company <slug>` runs the lane seeders with no date given; they must use the real clock."""
import secrets

from sqlalchemy import text

from simulator.erp.factory import _seed_sr_targets


def test_sr_targets_seeder_works_without_an_explicit_month(world, eng):
    tag = secrets.token_hex(3)
    with eng.connect() as c, c.begin() as tx:
        cid = world["a"]
        c.execute(text("insert into salesmen (company_id, ext_id, name, attrs, source_tag) values (:c, :e, 'S', '{}', 'simulated')"),
                  {"c": cid, "e": f"seed-{tag}"})
        c.execute(text("insert into products (company_id, sku, name, attrs, source_tag) values (:c, :s, 'P', '{}', 'simulated')"),
                  {"c": cid, "s": f"seed-{tag}"})
        out = _seed_sr_targets(c, cid)  # month=None, as the command calls it
        assert out["sr_targets"] >= 1
        assert _seed_sr_targets(c, cid) == {"sr_targets": 0}  # a second run changes nothing
        tx.rollback()
