"""Pure production logic: kg prefill, wastage calculation, and validation (no DB or HTTP)."""
from __future__ import annotations

from collections.abc import Iterable, Mapping


def prefill_output_kg(cartons: float, case_size: int | None, weight_g: float | None) -> float | None:
    """Compute output kg from cartons * pieces per carton * grams per piece / 1000.

    Returns None when weight is in ml or unknown (weight_g or case_size missing/non-positive).
    """
    if cartons < 0:
        raise ValueError("Output cartons cannot be negative.")
    if case_size is None or weight_g is None or case_size <= 0 or weight_g <= 0:
        return None
    if cartons == 0:
        return 0.0
    return round(float(cartons) * int(case_size) * float(weight_g) / 1000.0, 3)


def compute_wastage(inputs_kg: Iterable[float], outputs_kg: Iterable[float | None]) -> dict[str, float | None]:
    """Return total input kg, total output kg, wastage kg, and wastage % (None if 0 input)."""
    total_in = round(sum(float(x) for x in inputs_kg), 3)
    total_out = round(sum(float(x) for x in outputs_kg if x is not None), 3)
    wastage_kg = round(total_in - total_out, 3)
    wastage_pct = round((wastage_kg / total_in) * 100.0, 2) if total_in > 0 else None
    return {
        "input_kg": total_in,
        "output_kg": total_out,
        "wastage_kg": wastage_kg,
        "wastage_pct": wastage_pct,
    }


def validate_raw_material(name: str, code: str | None = None, unit: str | None = None) -> tuple[str, str | None, str]:
    """Normalise and validate raw material fields; returns (name, code, unit)."""
    clean_name = (name or "").strip()
    if not clean_name:
        raise ValueError("Raw material name cannot be blank.")
    if len(clean_name) > 120:
        raise ValueError("Raw material name must be at most 120 characters.")
    clean_code = (code or "").strip() or None
    if clean_code and len(clean_code) > 32:
        raise ValueError("Raw material code must be at most 32 characters.")
    clean_unit = (unit or "").strip() or "kg"
    if len(clean_unit) > 16:
        raise ValueError("Raw material unit must be at most 16 characters.")
    return clean_name, clean_code, clean_unit


def validate_production_day(
    manpower: int | None,
    inputs: list[Mapping[str, object]],
    outputs: list[Mapping[str, object]],
) -> None:
    """Reject negative manpower/kg/cartons and duplicate material or product lines within one day."""
    if manpower is not None and manpower < 0:
        raise ValueError("manpower cannot be negative.")
    seen_rm: set[int] = set()
    for row in inputs:
        rm_id = int(row["raw_material_id"])
        kg = float(row["kg"])
        if kg < 0:
            raise ValueError("Input kg cannot be negative.")
        if rm_id in seen_rm:
            raise ValueError(f"Duplicate raw material id {rm_id} in the same day.")
        seen_rm.add(rm_id)

    seen_prod: set[int] = set()
    for row in outputs:
        prod_id = int(row["product_id"])
        cartons = float(row["cartons"])
        kg_val = row.get("kg")
        if cartons < 0:
            raise ValueError("Output cartons cannot be negative.")
        if kg_val is not None and float(kg_val) < 0:
            raise ValueError("Output kg cannot be negative.")
        if prod_id in seen_prod:
            raise ValueError(f"Duplicate product id {prod_id} in the same day.")
        seen_prod.add(prod_id)


def validate_input_ids(inputs: list[Mapping[str, object]], known_raw_material_ids: set[int]) -> list[dict]:
    """Verify every raw_material_id belongs to the company and round kg to 3 decimals."""
    out: list[dict] = []
    for row in inputs:
        rm_id = int(row["raw_material_id"])
        if rm_id not in known_raw_material_ids:
            raise ValueError(f"Unknown raw material id {rm_id}.")
        out.append({"raw_material_id": rm_id, "kg": round(float(row["kg"]), 3)})
    return out


def resolve_output_lines(
    outputs: list[Mapping[str, object]],
    products_by_id: Mapping[int, Mapping[str, object]],
) -> list[dict]:
    """Verify every product_id belongs to the company and pre-fill kg when omitted."""
    out: list[dict] = []
    for row in outputs:
        prod_id = int(row["product_id"])
        prod = products_by_id.get(prod_id)
        if prod is None:
            raise ValueError(f"Unknown product id {prod_id}.")
        cartons = round(float(row["cartons"]), 3)
        kg_raw = row.get("kg")
        if kg_raw is None:
            kg = prefill_output_kg(cartons, prod.get("case_size"), prod.get("weight_g"))
        else:
            kg = round(float(kg_raw), 3)
        out.append({"product_id": prod_id, "cartons": cartons, "kg": kg})
    return out
