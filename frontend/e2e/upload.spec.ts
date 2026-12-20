import { expect, test, type Page, type Route } from "@playwright/test";

// The upload, weekly update and setup pages with the API faked in the browser (the real flow needs the analysis engine and reference data).
const COMPANY = { id: "c", slug: "c", name: "Test company", source_tag: "real", has_sales: false, profile: {} };
const TEMPLATES = {
  required_files: ["products", "shops", "sales"],
  templates: { products: { required: ["sku", "name"], optional: ["mrp"], key: ["sku"] }, shops: { required: ["shop_id"], optional: [], key: ["shop_id"] }, sales: { required: ["week_start", "shop_id", "sku", "qty"], optional: [], key: [] } },
  rules: {},
};
const report = (o = {}) => ({ kind: "sales", rows_in: 10, rows_valid: 8, rows_excluded: 2, can_load: true, forecast_blocked: null, issues: [{ check: "number", severity: "error", rows: 2, examples: [4, 9], message: "`qty` is not a number." }], stats: {}, ...o });
const csv = (name = "sales.csv", text = "week_start,shop_id,sku,qty\n2026-12-14,S1,A,x\n") => ({ name, mimeType: "text/csv", buffer: Buffer.from(text) });

type Hits = { confirm: number; uploads: number };
async function open(page: Page, path: string, answer: (url: URL, r: Route) => unknown = () => undefined): Promise<Hits> {
  const hits = { confirm: 0, uploads: 0 };
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    const p = url.pathname.replace("/api", "");
    if (p.endsWith("/confirm")) hits.confirm++;
    if (p === "/uploads" && r.request().method() === "POST") hits.uploads++;
    const out = answer(url, r);
    if (out === "fail") return r.fulfill({ status: 500, json: {} });
    const json = out ?? (p === "/company" ? COMPANY : p === "/alerts" ? { unread: 0, items: [] } : p === "/uploads/templates" ? TEMPLATES : p.startsWith("/jobs/") ? { id: "j", kind: "load", status: "succeeded", result: null, error: null } : []);
    return r.fulfill({ json });
  });
  await page.addInitScript((me) => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify(me));
  }, { user_id: "u", email: "m@test.local", role: "company_user", company_id: "c", company_slug: "c" });
  await page.goto(path);
  return hits;
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const step = (page: Page, label: string) => page.getByRole("list", { name: "Upload steps" }).getByRole("listitem").filter({ hasText: label });

test("upload: Save stays off while rows have errors, names the line and column, and saves once", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  let uploaded = false;
  const hits = await open(page, "/company/upload", (url, r) => {
    if (url.pathname === "/api/uploads" && r.request().method() === "POST") return { upload_id: "u1", status: "checked", report: report() };
    if (url.pathname === "/api/uploads/u1/confirm") return { job_id: "j1" };
    if (url.pathname === "/api/uploads" && uploaded) return [{ id: "u1", kind: "products", filename: "sales.csv", rows: 8, status: "loaded", created_at: "2026-12-20T03:00:00Z" }];
  });
  await expect(step(page, "Choose file")).toHaveAttribute("aria-current", "step");
  await page.locator("input[type=file]").setInputFiles(csv());
  await expect(step(page, "Check")).toHaveAttribute("aria-current", "step");
  await expect(page.getByTestId("quality-report")).toHaveCount(0); // choosing a file does not check or save
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(step(page, "Fix problems")).toHaveAttribute("aria-current", "step");
  const rep = page.getByTestId("quality-report");
  await expect(rep).toContainText("Lines 4 and 9");
  await expect(rep).toContainText("column qty");
  await expect(rep).toContainText("Fix before saving");
  await expect(page.getByTestId("confirm-upload")).toBeDisabled();
  await page.getByRole("checkbox").check();
  await expect(step(page, "Save")).toHaveAttribute("aria-current", "step");
  uploaded = true;
  await page.getByTestId("confirm-upload").dblclick(); // a double tap must not save twice
  await expect(page.getByTestId("job-status").first()).toContainText("Done.");
  await expect(page.getByText("8 rows of products saved")).toBeVisible(); // the toast
  expect(hits.confirm).toBe(1);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("upload: a file the server cannot load can never be saved, and a bad file is stopped before it is sent", async ({ page }) => {
  const hits = await open(page, "/company/upload", (url, r) => {
    if (url.pathname === "/api/uploads" && r.request().method() === "POST") {
      return { upload_id: "u2", status: "rejected", report: report({ rows_valid: 0, rows_excluded: 0, can_load: false, issues: [{ check: "columns", severity: "error", rows: 0, examples: [], message: "Missing required columns: sku." }] }) };
    }
  });
  await page.locator("input[type=file]").setInputFiles(csv("empty.csv", ""));
  await expect(page.getByRole("alert").filter({ hasText: "This file is empty" })).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await expect(page.getByRole("alert").filter({ hasText: "Choose a .csv" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check file" })).toBeDisabled();
  await page.locator("input[type=file]").setInputFiles(csv());
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByTestId("quality-report")).toContainText("The whole file");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByTestId("confirm-upload")).toBeDisabled();
  expect(hits.uploads).toBe(1);
});

test("upload: a failed check says what to do, and a dropped file is only selected", async ({ page }) => {
  await open(page, "/company/upload", (url, r) => (url.pathname === "/api/uploads" && r.request().method() === "POST" ? "fail" : undefined));
  await page.getByTestId("templates").waitFor();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["a,b\n1,2\n"], "dropped.csv", { type: "text/csv" }));
    document.querySelector("label[class*=border-dashed]")!.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.getByText("dropped.csv")).toBeVisible();
  await expect(page.getByTestId("quality-report")).toHaveCount(0);
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Something went wrong on our side" })).toBeVisible();
});

test("weekly update: stepper, plain problems and Save only after the user leaves bad rows out", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const window = { interval_days: 7, last_update_at: null, next_update_at: null, open: true, seconds_left: 0 };
  await open(page, "/company/weekly", (url, r) => {
    if (url.pathname === "/api/company/sales-history") return { first_week: "2026-01-05", last_week: "2026-12-14", weeks: 50, rows: 1000, next_week: "2026-12-21", ready_from: null, window };
    if (url.pathname === "/api/uploads" && r.request().method() === "POST") return { upload_id: "w1", filename: "w.csv", report: report({ stats: { first_week: "2026-12-21", last_week: "2026-12-21", new_weeks: 1, updated_weeks: 0, history_weeks: 51 } }) };
  });
  await expect(page.getByRole("button", { name: "Download the sales template" })).toBeVisible();
  await page.getByTestId("weekly-file").setInputFiles(csv("w.csv"));
  await page.getByTestId("weekly-check").click();
  await expect(page.getByTestId("weekly-report")).toContainText("1 new");
  await expect(page.getByTestId("weekly-add")).toBeDisabled();
  await expect(page.getByTestId("weekly-report")).toContainText("Lines 4 and 9");
  await page.getByRole("checkbox").check();
  await expect(page.getByTestId("weekly-add")).toBeEnabled();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("setup: the first-time stepper shows while the setup is incomplete, units sit inside the number fields", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, "/company/setup", (url) => (url.pathname === "/api/engines" ? {} : undefined));
  const steps = page.getByRole("list", { name: "First-time setup" });
  await expect(steps.getByRole("listitem").first()).toHaveAttribute("aria-current", "step");
  await expect(page.getByLabel("Capex budget")).toBeVisible();
  await expect(page.getByText("BDT").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Rerun on the Upload data page/ })).toHaveAttribute("href", "/company/upload"); // it used to point at /upload, which does not exist
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
