/** Pure production calculations, search filters, and form validation (A1). */

export type RawMaterial = {
  id: number;
  code: string | null;
  name: string;
  unit: string;
  source_tag: string;
};

export type ProductOption = {
  id: number;
  sku: string;
  name: string;
  case_size: number | null;
  weight_g: number | null;
  attrs: Record<string, unknown>;
  source_tag: string;
};

export type ProductionInputLine = {
  raw_material_id: number;
  code: string | null;
  name: string;
  unit: string;
  kg: number;
};

export type ProductionOutputLine = {
  product_id: number;
  sku: string;
  name: string;
  case_size: number | null;
  weight_g: number | null;
  volume: string | null;
  cartons: number;
  kg: number | null;
};

export type ProductionDaySummary = {
  day: string;
  manpower: number | null;
  note: string | null;
  source_tag: string;
  input_kg: number;
  output_kg: number;
  wastage_kg: number;
  wastage_pct: number | null;
};

export type ProductionDayResponse = {
  day: string;
  exists: boolean;
  manpower: number | null;
  note: string | null;
  source_tag: string | null;
  inputs: ProductionInputLine[];
  outputs: ProductionOutputLine[];
  input_kg: number;
  output_kg: number;
  wastage_kg: number;
  wastage_pct: number | null;
  threshold_pct?: number;
  threshold_tag?: string;
  recent_days: ProductionDaySummary[];
};

export type WastageSummary = {
  inputKg: number;
  outputKg: number;
  wastageKg: number;
  wastagePct: number | null;
};

function roundTo(v: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

/**
 * Pre-fill output kg from cartons * pieces per carton * grams per piece / 1000.
 * Returns null when weight is in ml or unknown (missing/non-positive caseSize or weightG).
 */
export function prefillOutputKg(
  cartons: number,
  caseSize: number | null | undefined,
  weightG: number | null | undefined,
): number | null {
  if (!Number.isFinite(cartons) || cartons < 0) return null;
  if (caseSize == null || weightG == null || caseSize <= 0 || weightG <= 0) return null;
  if (cartons === 0) return 0;
  return roundTo((cartons * caseSize * weightG) / 1000, 3);
}

/** Compute live input kg, output kg, wastage kg, and wastage % (null when input is 0). */
export function computeWastage(inputsKg: number[], outputsKg: (number | null)[]): WastageSummary {
  const inputKg = roundTo(
    inputsKg.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0),
    3,
  );
  const outputKg = roundTo(
    outputsKg.reduce<number>((acc, v) => acc + (v != null && Number.isFinite(v) ? v : 0), 0),
    3,
  );
  const wastageKg = roundTo(inputKg - outputKg, 3);
  const wastagePct = inputKg > 0 ? roundTo((wastageKg / inputKg) * 100, 2) : null;
  return { inputKg, outputKg, wastageKg, wastagePct };
}

export function filterRawMaterials(items: RawMaterial[], query: string): RawMaterial[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (m) =>
      m.name.toLowerCase().includes(q) ||
      (m.code ?? "").toLowerCase().includes(q) ||
      m.unit.toLowerCase().includes(q),
  );
}

export function filterProducts(items: ProductOption[], query: string): ProductOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((p) => {
    const vol = typeof p.attrs?.volume === "string" ? p.attrs.volume.toLowerCase() : "";
    return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || vol.includes(q);
  });
}

export function formatProductLabel(p: ProductOption): string {
  const vol = typeof p.attrs?.volume === "string" && p.attrs.volume ? p.attrs.volume : null;
  const spec = [
    p.weight_g ? `${p.weight_g} g` : vol,
    p.case_size ? `${p.case_size}/ctn` : null,
  ]
    .filter(Boolean)
    .join(" × ");
  return spec ? `${p.name} (${p.sku} · ${spec})` : `${p.name} (${p.sku})`;
}

export type InputDraft = { rawMaterialId: number | ""; kg: string };
export type OutputDraft = { productId: number | ""; cartons: string; kg: string };

export function validateProductionForm(
  manpower: string,
  inputs: InputDraft[],
  outputs: OutputDraft[],
): string | null {
  if (manpower.trim() !== "") {
    const mp = Number(manpower);
    if (!Number.isFinite(mp) || mp < 0) return "Manpower head count cannot be negative.";
    if (!Number.isInteger(mp)) return "Manpower head count must be a whole number.";
  }

  const seenRm = new Set<number>();
  for (const row of inputs) {
    if (row.rawMaterialId === "") {
      if (row.kg.trim() !== "") return "Choose a raw material for the kg you typed, or clear that line.";
      continue;
    }
    const kg = Number(row.kg);
    if (row.kg.trim() === "" || !Number.isFinite(kg) || kg < 0) {
      return "Enter a valid non-negative kg for every raw material line.";
    }
    if (seenRm.has(row.rawMaterialId)) {
      return "Duplicate raw material in the same day: combine into one line.";
    }
    seenRm.add(row.rawMaterialId);
  }

  const seenProd = new Set<number>();
  for (const row of outputs) {
    if (row.productId === "") {
      if (row.cartons.trim() !== "" || row.kg.trim() !== "") return "Choose a product for the cartons or kg you typed, or clear that line.";
      continue;
    }
    const cartons = Number(row.cartons);
    if (row.cartons.trim() === "" || !Number.isFinite(cartons) || cartons < 0) {
      return "Enter a valid non-negative cartons value for every finished goods line.";
    }
    if (row.kg.trim() !== "") {
      const kg = Number(row.kg);
      if (!Number.isFinite(kg) || kg < 0) return "Output kg cannot be negative.";
    }
    if (seenProd.has(row.productId)) {
      return "Duplicate product in the same day: combine into one line.";
    }
    seenProd.add(row.productId);
  }

  return null;
}

/** The form's text fields for a saved day (or blank lines when the day has no record). Also what "Reset to saved" restores. */
export function draftFromDay(day: Pick<ProductionDayResponse, "manpower" | "note" | "inputs" | "outputs"> | null | undefined) {
  return {
    manpower: day?.manpower != null ? String(day.manpower) : "",
    note: day?.note ?? "",
    inputs: day?.inputs?.length
      ? day.inputs.map((x): InputDraft => ({ rawMaterialId: x.raw_material_id, kg: String(x.kg) }))
      : [{ rawMaterialId: "" as const, kg: "" }],
    outputs: day?.outputs?.length
      ? day.outputs.map((x): OutputDraft => ({ productId: x.product_id, cartons: String(x.cartons), kg: x.kg != null ? String(x.kg) : "" }))
      : [{ productId: "" as const, cartons: "", kg: "" }],
  };
}
