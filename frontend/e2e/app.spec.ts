import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Full journey through both roles. Needs an admin login in env (E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD) and the
// background worker running (`python -m app.jobs`). It makes a throwaway company and deletes it at the end.
const ADMIN = { email: process.env.E2E_ADMIN_EMAIL ?? "", password: process.env.E2E_ADMIN_PASSWORD ?? "" };
const FIX = path.join(__dirname, "fixtures");
const TAG = Date.now().toString(36);
const CO = { name: `E2E Test ${TAG}`, slug: `e2e-${TAG}`, email: `owner-${TAG}@e2e.local` };
const FEATURES = ["forecast", "hotspots", "distribution", "targets", "routes", "inventory", "upload", "setup", "about"];
let coPassword = "";
let coId = "";

test.describe.configure({ mode: "serial" });
test.skip(!ADMIN.email || !ADMIN.password, "set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD");

function watch(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // A 404 from an analysis endpoint means "no results yet" and is shown as an empty state, so it is expected.
  page.on("console", (m) => { if (m.type() === "error" && !/status of 404/.test(m.text())) errors.push(m.text()); });
  return errors;
}
async function signIn(page: Page, email: string, password: string) {
  await page.goto("/signin");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
const ready = (page: Page) => page.waitForSelector("[data-ready='1']", { timeout: 30_000 });
async function noOverflow(page: Page, what: string) {
  const [over, culprits] = await page.evaluate(() => [
    document.documentElement.scrollWidth - window.innerWidth,
    [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest(".overflow-x-auto, .overflow-hidden"))
      .slice(-4).map((e) => `${e.tagName}.${String(e.className).slice(0, 60)} "${(e.textContent ?? "").slice(0, 40)}"`).join(" | "),
  ] as const);
  expect(over, `${what} horizontal overflow: ${culprits}`).toBeLessThanOrEqual(1);
}

test("sign-in page rejects a wrong password", async ({ page }) => {
  await signIn(page, ADMIN.email, "wrong-password-123");
  await expect(page.locator("form [role=alert]")).toContainText(/wrong email or password/i, { timeout: 15_000 }); // first login after a restart can be slow
  await expect(page).toHaveURL(/\/signin$/);
});

test("homepage has a sign-in button in the header", async ({ page }) => {
  const errors = watch(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Sylhet Division");
  await page.getByTestId("header-signin").click();
  await page.waitForURL("**/signin");
  await expect(page.getByLabel("Email")).toBeVisible();
  await noOverflow(page, "sign-in");
  expect(errors).toEqual([]);
});

test("admin lands on /admin and creates a company", async ({ page }) => {
  const errors = watch(page);
  await signIn(page, ADMIN.email, ADMIN.password);
  await page.waitForURL("**/admin");
  await ready(page);
  await expect(page.getByText("Admin console")).toBeVisible();
  await expect(page.getByText(/demo/i)).toHaveCount(0);          // the simulated demo company is hidden
  await page.getByTestId("open-create").click();
  const f = page.getByTestId("create-company");
  await f.getByLabel("Company name").fill(CO.name);
  await f.getByLabel("Short id").fill(CO.slug);
  await f.getByLabel("First user's email").fill(CO.email);
  await f.getByTestId("create-company-submit").click();
  await expect(page.getByTestId("credentials")).toBeVisible();
  coPassword = (await page.getByTestId("cred-password").textContent())!.trim();
  expect(coPassword.length).toBeGreaterThanOrEqual(10);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const row = page.getByTestId("companies").getByRole("link", { name: CO.name });
  await expect(row).toBeVisible();
  coId = (await row.getAttribute("href"))!.split("/").pop()!;
  await page.goto("/company");                                    // admins cannot open the company area
  await page.waitForURL("**/admin");
  expect(errors).toEqual([]);
});

test("company user: empty dashboard, then uploads three files", async ({ page }) => {
  test.setTimeout(600_000);                                       // three load jobs; the database can be slow
  const errors = watch(page);
  await signIn(page, CO.email, coPassword);
  await page.waitForURL("**/company");
  await ready(page);
  await expect(page.getByTestId("boxes").locator("a")).toHaveCount(5);                       // without sales: no distribution, targets, stock or routes
  await expect(page.getByTestId("next-step")).toContainText("Upload your products, shops and sales");
  await page.goto("/admin");                                      // company users cannot open the admin area
  await page.waitForURL("**/company");
  await page.getByTestId("box-forecast").click();
  await expect(page.getByTestId("empty")).toContainText("No forecast yet");
  await page.getByTestId("back").click();
  await page.getByTestId("box-upload").click();
  await ready(page);
  for (const kind of ["products", "shops", "sales"]) {
    await expect(page.locator("select").first()).toHaveValue(kind);   // the page moves to the next file by itself
    await page.locator("input[type=file]").setInputFiles(path.join(FIX, `${kind}.csv`));
    await page.getByRole("button", { name: "Check file" }).click();
    await expect(page.getByTestId("quality-report")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("confirm-upload").click();
    await expect(page.getByTestId("job-status").first()).toContainText("Done.", { timeout: 180_000 });
  }
  await expect(page.getByTestId("upload-progress")).toContainText("All three are in", { timeout: 30_000 });  // the upload list refreshes after the job ends
  expect(errors).toEqual([]);
});

test("company user runs the analysis from the dashboard", async ({ page }) => {
  test.setTimeout(900_000);
  await signIn(page, CO.email, coPassword);
  await page.waitForURL("**/company");
  await ready(page);
  await page.getByTestId("run-all").click();
  await expect(page.getByTestId("job-status")).not.toContainText("Waiting for the background worker", { timeout: 60_000 });
  await expect(page.getByTestId("next-step")).toContainText("All results are up to date", { timeout: 840_000 });
  for (const b of ["forecast", "hotspots", "distribution", "targets", "routes", "inventory"])
    await expect(page.getByTestId(`box-${b}`)).toContainText("Results ready");
});

for (const [name, viewport] of [["desktop", { width: 1366, height: 900 }], ["mobile", { width: 390, height: 844 }]] as const) {
  test(`every box opens with results (${name})`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(viewport);
    const errors = watch(page);
    await signIn(page, CO.email, coPassword);
    await page.waitForURL("**/company");
    await ready(page);
    for (const f of FEATURES) {
      await page.getByTestId(`box-${f}`).click();
      await page.waitForURL(`**/company/${f}`);
      await ready(page);
      await expect(page.getByTestId("empty")).toHaveCount(0);
      if (["forecast", "hotspots", "distribution", "targets", "routes", "inventory"].includes(f)) {
        await expect(page.getByTestId("summary"), `${f} summary`).toBeVisible();
        expect(await page.locator("[data-tag]").count(), `${f} badges`).toBeGreaterThan(0);
        await expect(page.locator("[data-tag='simulated']")).toHaveCount(0);
      }
      await page.waitForTimeout(500);
      await noOverflow(page, f);
      await page.getByTestId("back").click();
      await page.waitForURL("**/company");
    }
    expect(errors, errors.join("\n")).toEqual([]);
  });
}

test("hotspots: switching map layers and colours never crashes", async ({ page }) => {
  const errors = watch(page);
  await signIn(page, CO.email, coPassword);
  await page.waitForURL("**/company");
  await page.goto("/company/hotspots");
  await ready(page);
  for (const layer of ["Union / ward", "Upazila", "Small hexagons", "Upazila", "Small hexagons"]) {
    await page.getByTestId("layer").getByRole("radio", { name: layer }).click();
    for (const mode of ["Potential", "Hot / cold spots", "Opportunities"]) await page.getByTestId("mode").getByRole("radio", { name: mode }).click();
  }
  const product = page.getByTestId("product");
  for (const o of (await product.locator("option").all()).slice(1, 4)) await product.selectOption((await o.getAttribute("value"))!);
  await page.waitForTimeout(3000);
  await expect(page.getByText("Application error")).toHaveCount(0);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("feature actions: what-if, new shop, SFA export, monsoon routes", async ({ page }) => {
  await signIn(page, CO.email, coPassword);
  await page.waitForURL("**/company");
  await page.goto("/company/distribution");
  await ready(page);
  const req = page.waitForResponse((r) => r.url().includes("/distribution/what-if") && r.status() === 200);
  await page.getByTestId("volume").fill("20000");
  await req;
  await expect(page.getByText("What-if monthly cost")).toBeVisible();
  await expect(page.getByTestId("places").locator("tbody tr").first()).toBeVisible();
  await expect(page.getByTestId("places")).toContainText("Factory (");
  await page.getByTestId("places").locator("tbody tr").first().click();
  await expect(page.getByText("Cost line")).toBeVisible();
  await page.goto("/company/targets");
  await ready(page);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export").click()]);
  expect(dl.suggestedFilename()).toBe("sfa_export.csv");
  await page.goto("/company/routes");
  await ready(page);
  await expect(page.getByTestId("route-cards")).toContainText("saved");
  const plan = page.getByTestId("week-plan");
  await expect(plan.locator("tbody tr")).not.toHaveCount(0);
  expect((await plan.locator("tbody tr").first().locator("td").nth(1).textContent())!.trim().length).toBeGreaterThan(2);  // area names
  await plan.locator("tbody tr").nth(1).click();
  await expect(page.getByTestId("day")).toHaveValue("2");
  await page.getByTestId("network").getByRole("radio", { name: "Monsoon" }).click();
  await expect(page.getByText(/haor roads are cut/)).toBeVisible({ timeout: 20_000 });
});

test("stock: upload a stock count, recalculate, and read why", async ({ page }) => {
  test.setTimeout(600_000);
  const errors = watch(page);
  await signIn(page, CO.email, coPassword);
  await page.waitForURL("**/company");
  await page.goto("/company/inventory");
  await ready(page);
  await expect(page.getByTestId("summary")).toContainText("No shop stock counts yet");
  await page.goto("/company/upload");
  await ready(page);
  await page.locator("select").first().selectOption("stock");
  await page.locator("input[type=file]").setInputFiles(path.join(FIX, "stock.csv"));
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByTestId("quality-report")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("confirm-upload").click();
  await expect(page.getByTestId("job-status").first()).toContainText("Done.", { timeout: 180_000 });
  await page.goto("/company/inventory");
  await ready(page);
  await page.getByTestId("inv-recalc").click();
  await expect(page.getByTestId("inv-recalc-status")).toHaveText("Updated.", { timeout: 300_000 });
  await expect(page.getByTestId("summary")).toContainText("out of stock");
  await expect(page.getByTestId("inv-risk").getByTestId("why-row").first()).toBeVisible();
  await page.getByTestId("inv-risk").getByTestId("why-row").first().click();
  await expect(page.getByTestId("why").first()).toContainText("Delivery takes about");
  for (const [tab, id] of [["Too much", "inv-over"], ["Add / drop products", "inv-range"], ["By shop", "inv-shops"], ["All lines", "inv-all"]]) {
    await page.getByTestId("inv-tabs").getByRole("radio", { name: tab }).click();
    await expect(page.getByTestId(id).getByTestId("why-row").first()).toBeVisible({ timeout: 20_000 });
  }
  await page.getByTestId("inv-all").getByRole("button").first().click();
  await expect(page.getByTestId("inv-shop")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("inv-export").click()]);
  expect(dl.suggestedFilename()).toBe("shop_stock_plan.csv");
  await noOverflow(page, "inventory");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("weekly update: one more week is added to the history and everything is updated", async ({ page }) => {
  test.setTimeout(900_000);
  const errors = watch(page);
  // the upload window is closed for 7 days after the first files: the admin opens it now
  const t = (await (await page.request.post("/api/auth/login", { data: ADMIN })).json()).access_token;
  const open = await page.request.put(`/api/admin/companies/${coId}/update-window`, { headers: { Authorization: `Bearer ${t}` }, data: { interval_days: 7, reopen: true } });
  expect(open.status()).toBe(200);
  await signIn(page, CO.email, coPassword);
  await page.waitForURL("**/company");
  await ready(page);
  await page.getByTestId("weekly-button").click();
  await page.waitForURL("**/company/weekly");
  await ready(page);
  await expect(page.getByTestId("summary")).toContainText("70 weeks");
  await page.getByTestId("weekly-file").setInputFiles(path.join(FIX, "weekly_sales_next_week.csv"));
  await page.getByTestId("weekly-check").click();
  await expect(page.getByTestId("weekly-report")).toContainText("1 new");
  await expect(page.getByTestId("weekly-report")).toContainText("71 weeks");
  await page.getByTestId("weekly-add").click();
  await expect(page.getByTestId("weekly-status")).toContainText("Done.", { timeout: 840_000 });
  await expect(page.getByTestId("summary")).toContainText("71 weeks");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("admin sees the company analysed, manages users, then deletes it", async ({ page }) => {
  const errors = watch(page);
  await signIn(page, ADMIN.email, ADMIN.password);
  await page.waitForURL("**/admin");
  await ready(page);
  await page.getByTestId("companies").getByRole("link", { name: CO.name }).click();
  await ready(page);
  await expect(page.getByText("Analysed", { exact: true }).first()).toBeVisible();
  const add = page.getByTestId("add-user");
  await add.getByLabel("New user's email").fill(`second-${TAG}@e2e.local`);
  await add.getByRole("button", { name: "Add user" }).click();
  await expect(page.getByTestId("credentials")).toBeVisible();
  const pw2 = (await page.getByTestId("cred-password").textContent())!.trim();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("users")).toContainText(`second-${TAG}@e2e.local`);
  // the new user can sign in and sees only this company
  const p2 = await page.context().browser()!.newPage();
  await signIn(p2, `second-${TAG}@e2e.local`, pw2);
  await p2.waitForURL("**/company");
  await expect(p2.getByRole("heading", { level: 1 })).toContainText(CO.name);
  await p2.close();
  const second = page.getByTestId("users").locator("li", { hasText: `second-${TAG}@e2e.local` });
  await second.getByRole("button", { name: "Reset password" }).click();
  await page.getByTestId("confirm-action").click();               // the AlertDialog asks first
  await expect(page.getByTestId("credentials")).toBeVisible();
  const pw3 = (await page.getByTestId("cred-password").textContent())!.trim();
  expect(pw3).not.toBe(pw2);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await second.getByRole("button", { name: "Remove" }).click();
  await page.getByTestId("confirm-action").click();
  await expect(page.getByTestId("users")).not.toContainText(`second-${TAG}@e2e.local`);
  const gone = await page.request.post("/api/auth/login", { data: { email: `second-${TAG}@e2e.local`, password: pw3 } });
  expect(gone.status()).toBe(401);
  await page.getByTestId("delete-company").click();
  await expect(page.getByTestId("confirm-action")).toBeDisabled();  // locked until the exact name is typed
  await page.getByLabel(`Type ${CO.name} to confirm`).fill(CO.name);
  await page.getByTestId("confirm-action").click();
  await page.waitForURL(/\/admin$/);
  await ready(page);
  await expect(page.getByText(CO.name)).toHaveCount(0);
  coId = "";
  expect(errors, errors.join("\n")).toEqual([]);
});

test.afterAll(async ({ request }) => {
  if (!coId) return;  // a failed run leaves the throwaway company: remove it
  const t = (await (await request.post("/api/auth/login", { data: ADMIN })).json()).access_token;
  await request.delete(`/api/admin/companies/${coId}`, { headers: { Authorization: `Bearer ${t}` } });
});
