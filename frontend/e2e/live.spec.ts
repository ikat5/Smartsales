import { expect, test, type Page } from "@playwright/test";

// Every feature of an analysed company gives real output. Read-only: it adds, changes and deletes nothing, so it can
// run against the deployed site:
//   E2E_BASE_URL=https://smartsales-web.onrender.com E2E_EMAIL=... E2E_PASSWORD=... npx playwright test live
// Without E2E_BASE_URL it runs against localhost. The company must already have analysis results (e.g. G-Squad).
const CO = { email: process.env.E2E_EMAIL ?? "", password: process.env.E2E_PASSWORD ?? "" };
const ENGINES = ["forecast", "hotspots", "distribution", "targets", "routes", "inventory"];

test.describe.configure({ mode: "serial" });
test.skip(!CO.email || !CO.password, "set E2E_EMAIL and E2E_PASSWORD (a company login that has results)");
test.setTimeout(180_000); // a free Render service sleeps; the first request wakes it

function watch(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return errors;
}
async function signIn(page: Page) {
  await page.goto("/signin");
  await page.getByLabel("Email").fill(CO.email);
  await page.getByLabel("Password", { exact: true }).fill(CO.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/company", { timeout: 90_000 });
  await ready(page);
}
const ready = (page: Page) => page.waitForSelector("[data-ready='1']", { timeout: 90_000 });
async function open(page: Page, f: string) {
  await page.goto(`/company/${f}`);
  await ready(page);
  await expect(page.getByTestId("empty"), `${f} has results`).toHaveCount(0);
}
async function noOverflow(page: Page, what: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, `${what} horizontal overflow`).toBeLessThanOrEqual(1);
}

test("homepage and sign-in", async ({ page }) => {
  const errors = watch(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Sylhet Division", { timeout: 90_000 });
  await page.getByTestId("header-signin").click();
  await page.waitForURL("**/signin");
  await page.getByLabel("Email").fill(CO.email);
  await page.getByLabel("Password", { exact: true }).fill("wrong-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("form [role=alert]")).toContainText(/wrong email or password/i, { timeout: 60_000 });
  expect(errors.filter((e) => !/status of 401/.test(e))).toEqual([]);
});

test("dashboard: every analysis has results", async ({ page }) => {
  const errors = watch(page);
  await signIn(page);
  await expect(page.getByTestId("boxes").locator("a")).toHaveCount(9);
  for (const b of ENGINES) await expect(page.getByTestId(`box-${b}`), b).toContainText("Results ready");
  await expect(page.getByTestId("weekly-button")).toBeVisible();
  expect(errors, errors.join("\n")).toEqual([]);
});

for (const [name, viewport] of [["desktop", { width: 1366, height: 900 }], ["mobile", { width: 390, height: 844 }]] as const) {
  test(`every page opens with output (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors = watch(page);
    await signIn(page);
    for (const f of [...ENGINES, "upload", "setup", "about", "weekly"]) {
      await open(page, f);
      if (ENGINES.includes(f)) {
        await expect(page.getByTestId("summary"), `${f} summary`).toBeVisible();
        expect(await page.locator("[data-tag]").count(), `${f} source badges`).toBeGreaterThan(0);
      }
      await noOverflow(page, f);
    }
    expect(errors, errors.join("\n")).toEqual([]);
  });
}

test("the product chosen on one page is used on every page", async ({ page }) => {
  const errors = watch(page);
  await signIn(page);
  await open(page, "forecast");
  const pick = page.getByTestId("product");
  const value = (await pick.locator("option").nth(2).getAttribute("value"))!;
  await pick.selectOption(value);
  for (const f of ["hotspots", "distribution", "targets", "routes"]) {
    await open(page, f);
    await expect(page.getByTestId("product"), f).toHaveValue(value);
  }
  await open(page, "distribution");
  await expect(page.getByTestId("product-part")).toBeVisible({ timeout: 30_000 });
  await open(page, "forecast");
  await page.getByTestId("product").selectOption("0");   // leave the browser on "All products"
  expect(errors, errors.join("\n")).toEqual([]);
});

test("hotspots: map layers, colours and products", async ({ page }) => {
  const errors = watch(page);
  await signIn(page);
  await open(page, "hotspots");
  for (const layer of ["Union / ward", "Upazila", "Small hexagons"]) {
    await page.getByTestId("layer").getByRole("radio", { name: layer }).click();
    for (const mode of ["Potential", "Hot / cold spots", "Opportunities"]) await page.getByTestId("mode").getByRole("radio", { name: mode }).click();
  }
  const product = page.getByTestId("product");
  for (const o of (await product.locator("option").all()).slice(0, 3)) await product.selectOption((await o.getAttribute("value"))!);
  await page.waitForTimeout(3000);
  await expect(page.getByText("Application error")).toHaveCount(0);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("distribution what-if, targets export, monsoon routes", async ({ page }) => {
  const errors = watch(page);
  await signIn(page);
  await open(page, "distribution");
  const req = page.waitForResponse((r) => r.url().includes("/distribution/what-if") && r.status() === 200, { timeout: 60_000 });
  await page.getByTestId("volume").fill("20000");
  await req;
  await expect(page.getByText("What-if monthly cost")).toBeVisible();
  await expect(page.getByTestId("places")).toContainText("Factory (");
  await page.getByTestId("places").locator("tbody tr").first().click();
  await expect(page.getByText("Cost line")).toBeVisible();

  await open(page, "targets");
  await expect(page.getByText("How to read the shop targets")).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export").click()]);
  expect(dl.suggestedFilename()).toBe("sfa_export.csv");

  await open(page, "routes");
  const plan = page.getByTestId("week-plan");
  await expect(plan.locator("tbody tr")).not.toHaveCount(0);
  await plan.locator("tbody tr").nth(1).click();
  await expect(page.getByTestId("day")).toHaveValue("2");
  await page.getByTestId("network").getByRole("radio", { name: "Monsoon" }).click();
  await expect(page.getByText(/haor roads are cut/)).toBeVisible({ timeout: 60_000 });
  expect(errors, errors.join("\n")).toEqual([]);
});

test("stock: every tab, the reasons and the order list", async ({ page }) => {
  const errors = watch(page);
  await signIn(page);
  await open(page, "inventory");
  await expect(page.getByTestId("summary")).toContainText("out of stock");
  await page.getByTestId("inv-risk").getByTestId("why-row").first().click();
  await expect(page.getByTestId("why").first()).toContainText("Delivery takes about");
  for (const [tab, id] of [["Too much", "inv-over"], ["Add / drop products", "inv-range"], ["By shop", "inv-shops"], ["All lines", "inv-all"]]) {
    await page.getByTestId("inv-tabs").getByRole("radio", { name: tab }).click();
    await expect(page.getByTestId(id).getByTestId("why-row").first(), tab).toBeVisible({ timeout: 30_000 });
  }
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("inv-export").click()]);
  expect(dl.suggestedFilename()).toBe("shop_stock_plan.csv");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("data update page shows when the next upload opens", async ({ page }) => {
  const errors = watch(page);
  await signIn(page);
  await open(page, "weekly");
  await expect(page.getByTestId("window-closed").or(page.getByTestId("window-open"))).toBeVisible();
  await expect(page.getByTestId("weekly-kind").locator("option")).toHaveCount(6);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("API answers for every analysis", async ({ request }) => {
  const login = await request.post("/api/auth/login", { data: CO, timeout: 90_000 });
  expect(login.status()).toBe(200);
  const h = { Authorization: `Bearer ${(await login.json()).access_token}` };
  const products = await (await request.get("/api/products", { headers: h })).json();
  expect(products.length).toBeGreaterThan(0);
  const pid = products[0].id;
  for (const p of ["forecast", "forecast/metrics", `hotspots?product_id=${pid}`, "distribution", `distribution?product_id=${pid}`,
    "targets", `targets?product_id=${pid}`, "routes", "inventory", "inventory/stockout-risk", "inventory/overstock", "inventory/assortment"]) {
    const r = await request.get(`/api/engines/${p}`, { headers: h, timeout: 90_000 });
    expect(r.status(), p).toBe(200);
    expect(JSON.stringify(await r.json()).length, p).toBeGreaterThan(50);
  }
  const csv = await request.get("/api/engines/targets/export.csv", { headers: h });
  expect((await csv.text()).split("\n").length).toBeGreaterThan(10);
});
