"""Deterministic, idempotent demo seeder for raw materials and daily production (A1)."""
from __future__ import annotations

import random
from datetime import date, timedelta

from sqlalchemy import text

from app import clock
from app.factory.production import prefill_output_kg

DEMO_RAW_MATERIALS: list[tuple[str, str, str]] = [
    ("RM-001", "Palm Oil", "kg"),
    ("RM-002", "Coconut Oil", "kg"),
    ("RM-003", "Caustic Soda", "kg"),
    ("RM-004", "Glycerine", "kg"),
    ("RM-005", "Sodium Silicate", "kg"),
    ("RM-006", "Fragrance Oil", "kg"),
    ("RM-007", "Herbal Extract", "kg"),
    ("RM-008", "Mineral Oil", "kg"),
    ("RM-009", "Stearic Acid", "kg"),
    ("RM-010", "Titanium Dioxide", "kg"),
    ("RM-011", "Packaging Wrapper", "kg"),
    ("RM-012", "Outer Carton Board", "kg"),
]


def seed_production(conn, company_id, *, today: date | None = None, days: int = 14) -> dict[str, int]:
    """Seed raw materials and recent production days tagged `simulated`; second run inserts 0 rows."""
    rng = random.Random(42)
    ref_day = today or clock.today(clock.now())

    rm_inserted = 0
    for code, name, unit in DEMO_RAW_MATERIALS:
        res = conn.execute(
            text("""insert into raw_materials (company_id, code, name, unit, source_tag)
                    values (:cid, :code, :name, :unit, 'simulated')
                    on conflict (company_id, name) do nothing
                    returning id"""),
            {"cid": company_id, "code": code, "name": name, "unit": unit},
        ).scalar()
        if res is not None:
            rm_inserted += 1

    rm_ids = list(
        conn.execute(
            text("select id from raw_materials where company_id = :cid order by id"),
            {"cid": company_id},
        ).scalars()
    )
    products = conn.execute(
        text("select id, case_size, weight_g from products where company_id = :cid and sku <> 'SIM-SOAP-75' order by id limit 12"),
        {"cid": company_id},
    ).mappings().all()

    if not rm_ids or not products:
        return {"raw_materials": rm_inserted, "production_days": 0, "production_inputs": 0, "production_outputs": 0}

    days_inserted = 0
    inputs_inserted = 0
    outputs_inserted = 0

    for offset in range(days - 1, -1, -1):
        d = ref_day - timedelta(days=offset)
        manpower = rng.randint(14, 24)
        pd_id = conn.execute(
            text("""insert into production_days (company_id, day, manpower, note, source_tag)
                    values (:cid, :day, :manpower, :note, 'simulated')
                    on conflict (company_id, day) do nothing
                    returning id"""),
            {"cid": company_id, "day": d, "manpower": manpower, "note": "Regular shift"},
        ).scalar()

        # Advance RNG deterministically whether inserted or skipped, then skip child writes if day already exists.
        k_prods = rng.randint(min(2, len(products)), min(4, len(products)))
        chosen_prods = rng.sample(products, k=k_prods)
        out_rows: list[dict] = []
        total_out_kg = 0.0
        for pr in chosen_prods:
            cartons = float(rng.randint(15, 45))
            kg = prefill_output_kg(cartons, pr["case_size"], pr["weight_g"])
            if kg is None:
                kg = round(cartons * rng.uniform(3.5, 6.0), 3)
            total_out_kg += kg
            out_rows.append({"product_id": pr["id"], "cartons": cartons, "kg": kg})

        # Wastage ratio 7%..22% so downstream wastage reports and high-wastage alerts have realistic variation.
        wastage_ratio = rng.uniform(0.07, 0.22)
        target_in_kg = round(total_out_kg / (1.0 - wastage_ratio), 3)
        k_rms = rng.randint(min(3, len(rm_ids)), min(5, len(rm_ids)))
        chosen_rms = rng.sample(rm_ids, k=k_rms)
        weights = [rng.uniform(0.5, 2.5) for _ in chosen_rms]
        w_sum = sum(weights)
        in_rows: list[dict] = []
        running = 0.0
        for idx, (rm_id, w) in enumerate(zip(chosen_rms, weights)):
            if idx == len(chosen_rms) - 1:
                kg_val = round(max(0.0, target_in_kg - running), 3)
            else:
                kg_val = round(target_in_kg * (w / w_sum), 3)
                running += kg_val
            in_rows.append({"raw_material_id": rm_id, "kg": kg_val})

        if pd_id is None:
            continue

        days_inserted += 1
        conn.execute(
            text("""insert into production_inputs (production_day_id, raw_material_id, company_id, kg, source_tag)
                    values (:pdid, :raw_material_id, :cid, :kg, 'simulated')"""),
            [{"pdid": pd_id, "cid": company_id, **r} for r in in_rows],
        )
        inputs_inserted += len(in_rows)
        conn.execute(
            text("""insert into production_outputs (production_day_id, product_id, company_id, cartons, kg, source_tag)
                    values (:pdid, :product_id, :cid, :cartons, :kg, 'simulated')"""),
            [{"pdid": pd_id, "cid": company_id, **r} for r in out_rows],
        )
        outputs_inserted += len(out_rows)

    return {
        "raw_materials": rm_inserted,
        "production_days": days_inserted,
        "production_inputs": inputs_inserted,
        "production_outputs": outputs_inserted,
    }
