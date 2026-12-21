// Presentation logic for the upload pages: what the quality report means in plain words, and which step the user is on.
import type { Step } from "@/components/kit/stepper";
import { num } from "./format";

export type Issue = { check: string; severity: "error" | "warning" | "info" | string; rows: number; examples?: number[]; message: string };
export type FailedRow = { line: number; label: string; reasons: string[] };
export type Report = { rows_duplicate?: number; failed_rows?: FailedRow[]; rows_in: number; rows_valid: number; rows_excluded: number; can_load: boolean; forecast_blocked: boolean | null; issues: Issue[]; stats?: Record<string, string | number | undefined> };

export const MAX_MB = 50; // the server's limit (backend uploads.MAX_BYTES)

/** Plain title and fix for every check code the upload API returns. The server's own message stays shown beside it. */
const TEXT: Record<string, [title: string, fix: string]> = {
  encoding: ["The file is not saved as UTF-8", "In Excel choose File, Save as, then 'CSV UTF-8'. Bangla names need UTF-8."],
  csv_format: ["The file could not be read as a table", "Open it, check that every line has the same number of commas, save it as CSV UTF-8 and choose it again."],
  empty: ["The file has no rows", "Add your rows under the header line, save the file and choose it again."],
  columns: ["Some required columns are missing", "Download the template for this file type, copy your data under its column names and choose the file again."],
  blank: ["A required cell is empty", "Fill in the empty cells in this column, or delete those lines."],
  number: ["A cell is not a number", "Write the number with digits only, for example 120 or 12.5. Remove letters, spaces and units such as kg."],
  negative: ["A number is below zero", "Use zero or more. If it is a mistake, correct the number in these lines."],
  boolean: ["A cell is not yes or no", "Write yes or no (true, false, 1 and 0 also work)."],
  date: ["A date is not in the right form", "Write dates as 2026-12-21 (year, month, day), for example in the column named here."],
  week_start: ["The date is not a Monday", "Nothing to fix: we moved it to the Monday that starts its week. Check it if the week looks wrong."],
  month: ["A month is not in the right form", "Write the month as 2026-12 or 2026-12-01."],
  duplicate: ["The same row appears twice", "Delete the repeated lines. We keep the first one and leave out the others."],
  duplicate_seq: ["Two stops have the same position", "Give each stop in a route its own number: 1, 2, 3 and so on."],
  seq: ["A stop position is not a whole number", "Write whole numbers from 1: 1, 2, 3 and so on."],
  gps_missing: ["A shop has no place on the map", "Fill in lat and lon for these shops, or write their upazila so we can place them."],
  outside_sylhet: ["A shop is outside Sylhet Division", "Check that lat comes before lon, for example lat 24.89 and lon 91.87."],
  unknown_product: ["A product code is not in your product list", "Upload products first, or correct the sku in these lines."],
  unknown_shop: ["A shop is not in your shop list", "Upload shops first, or correct the shop_id in these lines."],
  unknown_salesman: ["A salesman is not in your salesman list", "Upload salesmen first, or correct the salesman_id in these lines."],
  unknown_dealer: ["A dealer code is not known", "Add the dealer first, or leave the dealer_code empty in these lines."],
  unknown_market: ["A market is not known", "Create the market first (Field, Markets), or correct the market name."],
  unknown_unit: ["A union or ward is not known", "Nothing blocks the upload: we left it empty. Correct the id if you want it kept."],
  tier: ["A shop tier is not A, B, C or D", "Nothing blocks the upload: we left it empty. Write A, B, C or D to keep it."],
  price: ["The trade price is above the maximum retail price", "Check ptr and mrp in these lines. The rows are still loaded."],
  price_size: ["A price is too large", "Check the price in these lines: it is above any price we can store."],
  case_size: ["Pieces per carton is not a whole number", "Write a whole number such as 24 in these lines."],
  serial_number: ["The serial number is not a product code", "Nothing to fix: we recognise your products by name and size. Add a product code column if you have one."],
  matched: ["Matched to products you already have", "Nothing to fix: the prices go to your existing products with the same name and size."],
  ambiguous: ["Two of your products have this name and size", "Write the product code in these lines, so the price goes to the right one."],
  renamed: ["A product code now has another name", "Check these lines. If the code column is only a row number, choose 'Not mapped' for sku and check the file again."],
  returns: ["A quantity is negative", "Nothing to fix if these are returns: they are kept as returns."],
  history: ["There are fewer than 13 weeks of sales", "Add older weeks if you have them. With under 6 weeks the forecast stays blocked."],
  phone: ["A phone number is not a Bangladesh mobile number", "Write 11 digits starting with 01, for example 01712345678."],
  assignment: ["A salesman assignment is wrong", "Read the line named here and correct the salesman, day or market."],
  cartons: ["Cartons must be more than zero", "Write a whole number of cartons above zero in these lines."],
  no_price: ["There is no price", "Write the price (or the amount) in these lines, or add the trade price and pieces per carton to the product."],
  code_length: ["A code is too long", "Shorten the code in these lines."],
  name_length: ["A name is too long", "Shorten the name to 120 characters or fewer."],
  unit_length: ["A unit is too long", "Use a short unit such as kg or pcs (16 characters at most)."],
  too_long: ["A text is too long", "Shorten the text in the column named here."],
};

const joinLines = (n: number[]) => (n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : String(n[0]));

/** A problem as a sentence: what it is, where it is (exact lines, column) and how to fix it. */
export function explainIssue(i: Issue): { title: string; fix: string; where: string; column: string | null } {
  const [title, fix] = TEXT[i.check] ?? [`A problem we have no plain name for (${i.check})`, "Fix the lines named here, save the file and choose it again. If it is not clear what is wrong, send this code to your administrator."];
  const ex = i.examples ?? [];
  const where = !i.rows ? "The whole file" : !ex.length ? `${i.rows} rows` : `${ex.length > 1 ? "Lines" : "Line"} ${joinLines(ex)}${i.rows > ex.length ? `, and ${i.rows - ex.length} more` : ""}`;
  return { title, fix, where, column: i.message.match(/`([^`]+)`/)?.[1] ?? null };
}

/** Good, warning and error row counts. Warning rows are capped at the valid rows, because one row can carry two warnings. */
export function summarize(r: Report): { good: number; warning: number; error: number } {
  const warning = Math.min(r.rows_valid, r.issues.filter((i) => i.severity === "warning").reduce((s, i) => s + i.rows, 0));
  return { good: r.rows_valid - warning, warning, error: r.rows_excluded };
}

/** What a finished load did, from the job's own counts: "5 rows in the file: 3 imported (1 new, 2 updated), 2 failed, 1 of them a duplicate." */
export function importResult(r: Report, job: Record<string, number> | null | undefined): string {
  const ok = job?.rows_valid ?? r.rows_valid, bad = job?.rows_excluded ?? r.rows_excluded, dup = r.rows_duplicate ?? 0;
  const detail = job?.rows_new != null ? ` (${num(job.rows_new)} new, ${num(job.rows_updated)} updated)` : "";
  return `${num(r.rows_in)} rows in the file: ${num(ok)} imported${detail}, ${num(bad)} failed${dup ? `, ${num(dup)} of them ${dup === 1 ? "a duplicate" : "duplicates"}` : ""}.`;
}

/** Red rows or a file the server cannot load. */
export const hasProblems = (r: Report) => !r.can_load || r.rows_excluded > 0 || r.issues.some((i) => i.severity === "error");

/** Save is blocked while red rows remain, unless the user chose to leave them out. A file the server cannot load is never saved. */
export const canSave = (r: Report | null, leaveOut: boolean) => !!r && r.can_load && (!hasProblems(r) || leaveOut);

/** Choose file, Check, Fix problems, Save. Without a file everything restarts, whatever an old check said. */
export function uploadSteps(s: { hasFile: boolean; checked: boolean; problems: boolean; saved: boolean }): Step[] {
  const at = !s.hasFile ? 0 : !s.checked ? 1 : s.problems ? 2 : s.saved ? 4 : 3;
  return ["Choose file", "Check", "Fix problems", "Save"].map((label, i) => ({ label, state: i < at ? "done" : i === at ? "current" : "next" }));
}

const UPDATE_STAGES = ["check", "load", "run"];

/** A data update runs check, load, then the analysis: the share of those stages finished, or null when there is nothing to show (failed, idle). */
export function updateProgress(step: string | null): number | null {
  if (step === "done") return 1;
  const i = UPDATE_STAGES.indexOf(step ?? "");
  return i < 0 ? null : i / UPDATE_STAGES.length;
}

/** A 0-to-1 share as the bar's scale and a whole percent. */
export function stageProgress(p: number): { scale: number; pct: number } {
  const scale = Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
  return { scale, pct: Math.round(scale * 100) };
}

/** First-time setup: the first step not done is the current one. Unknown (still loading) counts as not done. */
export function setupSteps(done: [profile: boolean, products: boolean, analysed: boolean]): Step[] {
  const at = done.indexOf(false);
  return ["Company profile", "Products", "Upload data and run the analysis"].map((label, i) => ({ label, state: done[i] ? "done" : i === at ? "current" : "next" }));
}

/** An API error as a sentence that says what to do. */
export function explainError(msg: string): string {
  if (!msg.trim()) return "Something went wrong. Try again.";
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "We could not reach the server. Check your internet connection and try again.";
  const status = Number(msg.match(/^Request failed \((\d+)\)/)?.[1]);
  if (status === 413) return `The file is too large. The limit is ${MAX_MB} MB: split it into smaller files and upload them one by one.`;
  if (status === 401 || status === 403) return "You are not allowed to do this. Sign in again, or ask your administrator.";
  if (status >= 500) return "Something went wrong on our side. Try again in a minute; if it keeps failing, tell your administrator.";
  if (status) return `The server did not accept this (code ${status}). Check the file and try again.`;
  return `${msg}${/[.!?]$/.test(msg) ? "" : "."} Try again; if it keeps failing, send this message to your administrator.`;
}

export function sizeLabel(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 2 ** 20 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 2 ** 20).toFixed(1)} MB`;
}

/** Problems we can see before sending: empty, too big, wrong type. `sheets` allows Excel files. */
export function fileProblem(f: { name: string; size: number }, sheets: boolean): string | null {
  if (f.size === 0) return "This file is empty. Add your rows under the header line, save it and choose it again.";
  if (f.size > MAX_MB * 2 ** 20) return `This file is ${sizeLabel(f.size)} and the limit is ${MAX_MB} MB. Split it into smaller files, for example one per month, and upload them one by one.`;
  if (/\.csv$/i.test(f.name) || (sheets && /\.xlsx?$/i.test(f.name))) return null;
  if (/\.xlsx?$/i.test(f.name)) return "This is an Excel file. Save it as 'CSV UTF-8' (File, Save as) and choose it again.";
  return sheets ? "Choose a .csv, .xlsx or .xls file." : "Choose a .csv file.";
}
