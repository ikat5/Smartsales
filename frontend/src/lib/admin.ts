export type CompanyRow = { id: string; slug: string; name: string; created_at: string; users: number; shops: number; products: number; sales_rows: number; sales_weeks: number; last_upload: string | null; engines_done: number; last_run: string | null };

/** Plain-language status of a company's data and analysis, with its pill colours. */
export const statusOf = (c: CompanyRow): [string, string] =>
  !c.sales_rows ? ["Waiting for data", "bg-slate-100 text-slate-600"] : c.engines_done >= 5 ? ["Analysed", "bg-emerald-50 text-emerald-800"] : ["Data in, not analysed", "bg-amber-50 text-amber-800"];
