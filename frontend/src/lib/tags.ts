export type Tag = "real" | "estimated" | "simulated" | "quote_needed" | "benchmark";

export const TAGS: Record<Tag, { label: string; meaning: string; cls: string }> = {
  real: { label: "real", meaning: "Measured or published data (census, maps, weather, rate cards, your uploads).", cls: "bg-emerald-50 text-emerald-800 ring-emerald-600/30" },
  estimated: { label: "estimated", meaning: "Our estimate or model output; check before relying on it.", cls: "bg-amber-50 text-amber-800 ring-amber-600/30" },
  simulated: { label: "simulated", meaning: "Made by the demo sales simulator, not a real company's sales.", cls: "bg-violet-50 text-violet-800 ring-violet-600/30" },
  quote_needed: { label: "quote needed", meaning: "No reliable price yet: ask vendors for a quote.", cls: "bg-rose-50 text-rose-800 ring-rose-600/30" },
  benchmark: { label: "benchmark", meaning: "Public retail benchmark data, not Sylhet data.", cls: "bg-sky-50 text-sky-800 ring-sky-600/30" },
};

/** The weakest tag wins (same order as the backend). */
export function weakest(tags: (string | null | undefined)[]): Tag {
  for (const t of ["quote_needed", "simulated", "estimated", "benchmark"] as Tag[]) if (tags.includes(t)) return t;
  return "real";
}
