// Pure helpers for Excel / raw-file column mapping (A5).

export type TemplateSpec = { required: string[]; optional: string[] };
export type TargetField = { key: string; required: boolean; hint?: string };

export function isSpreadsheetName(name: string): boolean {
  return /\.(xlsx?|XLSX?)$/.test(name.trim());
}

/** Template columns for mapping. Products allow omitting `sku` (auto-generated from name + weight). */
export function targetFieldsFor(kind: string, tpl: TemplateSpec): TargetField[] {
  const req = tpl.required.map((key) =>
    kind === "products" && key === "sku"
      ? { key, required: false, hint: "Optional — generated from name + weight if blank" }
      : { key, required: true },
  );
  const opt = tpl.optional.map((key) => ({ key, required: false }));
  return [...req, ...opt];
}

/** Pick initial mapping: the saved columns that exist in `headers`. A saved column that is gone (the file renamed it)
 *  takes the suggested one, so a price column is not lost; with no saved column left, use the suggestions. */
export function initialMapping(
  headers: string[],
  saved: Record<string, string> | null,
  suggested: Record<string, string>,
): Record<string, string> {
  const set = new Set(headers);
  const fromSaved: Record<string, string> = {};
  if (saved) {
    for (const [k, v] of Object.entries(saved)) {
      if (v && set.has(v)) fromSaved[k] = v;
    }
  }
  if (Object.keys(fromSaved).length > 0) {
    for (const k of Object.keys(saved ?? {})) {
      const s = suggested[k];
      if (!fromSaved[k] && s && set.has(s) && !Object.values(fromSaved).includes(s)) fromSaved[k] = s;
    }
    return fromSaved;
  }
  const fromSuggested: Record<string, string> = {};
  for (const [k, v] of Object.entries(suggested)) {
    if (v && set.has(v)) fromSuggested[k] = v;
  }
  return fromSuggested;
}

/** Required target columns that have no source column selected yet. */
export function missingRequiredFields(kind: string, tpl: TemplateSpec, mapping: Record<string, string>): string[] {
  return targetFieldsFor(kind, tpl)
    .filter((f) => f.required && !mapping[f.key])
    .map((f) => f.key);
}
