import { expect, test, type Page } from "@playwright/test";

const RAW_MATERIALS = Array.from({ length: 115 }, (_, i) => ({
  id: i + 1,
  code: `RM-${String(i + 1).padStart(3, "0")}`,
  name: i === 0 ? "Palm Oil" : i === 104 ? "Refined Caustic Soda" : `Raw Material ${i + 1}`,
  unit: "kg",
  source_tag: "real",
}));

const PRODUCTS = Array.from({ length: 115 }, (_, i) => ({
  id: i + 1,
  sku: `SKU-${String(i + 1).padStart(3, "0")}`,
  name: i === 0 ? "Herbal Soap 100g" : i === 109 ? "Cooling Oil 170ml" : `Product ${i + 1}`,
  case_size: i === 0 ? 50 : 24,
  weight_g: i === 109 ? null : 100,
  attrs: i === 109 ? { volume: "170 ML" } : {},
  source_tag: "real",
}));

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const width of [1280, 360]) {
  test(`production entry: 100 kg in / 70 kg out shows 30 kg wastage and 100+ pickers work at ${width} px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 800 });

    const materials: { id: number; code: string | null; name: string; unit: string; source_tag: string }[] = [...RAW_MATERIALS];
    let savedDay: Record<string, unknown> | null = null;
    const puts: unknown[] = [];

    await page.route("**/api/**", (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const p = url.pathname.replace("/api", "");
      if (p === "/factory/production/options") {
        return route.fulfill({ json: { products: PRODUCTS, raw_materials: materials } });
      }
      if (p === "/factory/raw-materials" && req.method() === "POST") {
        const body = req.postDataJSON() as { name: string; code: string | null; unit: string };
        const created = { id: materials.length + 1, ...body, source_tag: "real" };
        materials.unshift(created);
        return route.fulfill({ status: 201, json: created });
      }
      if (p.startsWith("/factory/production/") && req.method() === "PUT") {
        const body = req.postDataJSON() as {
          manpower: number | null;
          note: string | null;
          inputs: { raw_material_id: number; kg: number }[];
          outputs: { product_id: number; cartons: number; kg: number | null }[];
        };
        puts.push(body);
        const day = p.split("/").pop()!;
        const inKg = body.inputs.reduce((a, b) => a + b.kg, 0);
        const outKg = body.outputs.reduce((a, b) => a + (b.kg ?? 0), 0);
        const wastageKg = inKg - outKg;
        const wastagePct = inKg > 0 ? Math.round((wastageKg / inKg) * 10000) / 100 : null;
        savedDay = {
          day,
          exists: true,
          manpower: body.manpower,
          note: body.note,
          source_tag: "real",
          inputs: body.inputs.map((x) => {
            const rm = materials.find((m) => m.id === x.raw_material_id)!;
            return { raw_material_id: rm.id, code: rm.code, name: rm.name, unit: rm.unit, kg: x.kg };
          }),
          outputs: body.outputs.map((x) => {
            const pr = PRODUCTS.find((prItem) => prItem.id === x.product_id)!;
            return {
              product_id: pr.id,
              sku: pr.sku,
              name: pr.name,
              case_size: pr.case_size,
              weight_g: pr.weight_g,
              volume: (pr.attrs as { volume?: string }).volume ?? null,
              cartons: x.cartons,
              kg: x.kg,
            };
          }),
          input_kg: inKg,
          output_kg: outKg,
          wastage_kg: wastageKg,
          wastage_pct: wastagePct,
          threshold_pct: 15,
          threshold_tag: "estimated",
          recent_days: [
            {
              day,
              manpower: body.manpower,
              note: body.note,
              source_tag: "real",
              input_kg: inKg,
              output_kg: outKg,
              wastage_kg: wastageKg,
              wastage_pct: wastagePct,
            },
          ],
        };
        return route.fulfill({ json: savedDay });
      }
      if (p === "/factory/production") {
        const day = url.searchParams.get("day") ?? "2026-12-20";
        return route.fulfill({
          json: savedDay ?? {
            day,
            exists: false,
            manpower: null,
            note: null,
            source_tag: null,
            inputs: [],
            outputs: [],
            input_kg: 0,
            output_kg: 0,
            wastage_kg: 0,
            wastage_pct: null,
            threshold_pct: 15,
            threshold_tag: "estimated",
            recent_days: [],
          },
        });
      }
      return route.fulfill({ json: [] });
    });

    await page.addInitScript(() => {
      localStorage.setItem("ss_token", "t");
      localStorage.setItem(
        "ss_me",
        JSON.stringify({
          user_id: "u-prod",
          email: "prod@test.local",
          role: "production",
          company_id: "c",
          company_slug: "c",
        }),
      );
    });

    await page.goto("/production");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Production");

    // 1. Daily production entry: 100 kg in, 70 kg out (50 kg prefilled from gram product + 20 kg manual ml product)
    await page.getByTestId("manpower-input").fill("18");
    await page.getByTestId("input-rm-search-0").fill("Refined Caustic");
    await page.getByTestId("input-rm-select-0").selectOption("105");
    await page.getByTestId("input-kg-0").fill("100");

    // Gram product: 10 cartons * 50 pcs * 100g / 1000 = 50 kg auto-prefilled
    await page.getByTestId("output-prod-search-0").fill("Herbal Soap");
    await page.getByTestId("output-prod-select-0").selectOption("1");
    await page.getByTestId("output-cartons-0").fill("10");
    await expect(page.getByTestId("output-kg-0")).toHaveValue("50");

    // Add ml product (from 100+ items): kg left empty, user enters 20 kg manually
    await page.getByTestId("add-output-line").click();
    await page.getByTestId("output-prod-search-1").fill("Cooling Oil");
    await page.getByTestId("output-prod-select-1").selectOption("110");
    await page.getByTestId("output-cartons-1").fill("8");
    await expect(page.getByTestId("output-kg-1")).toHaveValue("");
    await page.getByTestId("output-kg-1").fill("20");

    // Live wastage shows 100 in, 70 out, 30 kg wastage (30%)
    await expect(page.getByTestId("wastage-in")).toContainText("100 kg");
    await expect(page.getByTestId("wastage-out")).toContainText("70 kg");
    await expect(page.getByTestId("wastage-kg")).toContainText("30 kg");
    await expect(page.getByTestId("wastage-pct")).toContainText("30%");
    // 30% is above the 15% limit from the API: the problem pill carries the word, and the sentence names the limit
    await expect(page.getByTestId("wastage-status")).toHaveText("High wastage");
    await expect(page.getByTestId("wastage-gauge")).toContainText("above the 15% limit");

    await page.getByTestId("save-production").click();
    await expect(page.getByTestId("save-success")).toContainText("30 kg wastage");
    await expect(page.locator("[data-sonner-toast]")).toContainText("30 kg wastage");
    expect(puts.length).toBe(1);

    // 2. Switch to Raw materials tab: search 100+ items and add a new material
    await page.getByTestId("production-tabs").getByRole("radio", { name: /Raw materials/ }).click();
    await page.getByTestId("rm-search").fill("RM-105");
    await expect(page.getByTestId("rm-table")).toContainText("Refined Caustic Soda");
    await page.getByTestId("rm-name").fill("Glycerine");
    await page.getByTestId("rm-code").fill("RM-999");
    await page.getByTestId("rm-save").click();
    await expect(page.getByTestId("rm-success")).toContainText("Added \"Glycerine\"");

    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test("production entry: a failed save keeps every typed value and says what to fix", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  let fail = true;
  const puts: unknown[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace("/api", "");
    if (p === "/factory/production/options") {
      return route.fulfill({ json: { products: PRODUCTS, raw_materials: RAW_MATERIALS } });
    }
    if (p.startsWith("/factory/production/") && req.method() === "PUT") {
      puts.push(req.postDataJSON());
      if (fail) return route.fulfill({ status: 422, json: { detail: "Output weighs more than input. Check the kilograms." } });
      return route.fulfill({ json: { day: "2026-12-20", exists: true, manpower: 12, note: null, source_tag: "real", inputs: [], outputs: [], input_kg: 100, output_kg: 70, wastage_kg: 30, wastage_pct: 30, threshold_pct: 15, recent_days: [] } });
    }
    if (p === "/factory/production") {
      return route.fulfill({ json: { day: "2026-12-20", exists: false, manpower: null, note: null, source_tag: null, inputs: [], outputs: [], input_kg: 0, output_kg: 0, wastage_kg: 0, wastage_pct: null, threshold_pct: 15, threshold_tag: "estimated", recent_days: [] } });
    }
    return route.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: "p@test.local", role: "production", company_id: "c", company_slug: "c" }));
  });
  await page.goto("/production");
  await page.getByTestId("manpower-input").fill("12");
  await page.getByTestId("input-rm-select-0").selectOption("1");
  await page.getByTestId("input-kg-0").fill("100");
  await page.getByTestId("output-prod-select-0").selectOption("1");
  await page.getByTestId("output-cartons-0").fill("10");
  await page.getByTestId("output-kg-0").fill("70");

  // odd figures: output above input asks for a check, zero input shows no status, a negative is flagged and blocks save without clearing values
  await expect(page.locator('input[type="range"]')).toHaveCount(0);
  await page.getByTestId("output-kg-0").fill("120");
  await expect(page.getByTestId("wastage-status")).toHaveText("Check entries");
  await page.getByTestId("input-kg-0").fill("-5");
  await expect(page.getByTestId("input-kg-0")).toHaveAttribute("aria-invalid", "true");
  await page.getByTestId("save-production").click();
  await expect(page.getByRole("alert").filter({ hasText: "Not saved" })).toContainText("non-negative kg");
  await expect(page.getByTestId("input-kg-0")).toHaveValue("-5");
  expect(puts.length).toBe(0);
  await page.getByTestId("input-kg-0").fill("0");
  await page.getByTestId("output-kg-0").fill("0");
  await expect(page.getByTestId("wastage-status")).toHaveCount(0);
  await page.getByTestId("input-kg-0").fill("100");
  await page.getByTestId("output-kg-0").fill("70");
  await expect(page.getByTestId("wastage-status")).toHaveText("High wastage");

  await page.getByTestId("save-production").click();
  await expect(page.getByRole("alert").filter({ hasText: "Not saved" })).toContainText("Check the kilograms");
  await expect(page.getByTestId("manpower-input")).toHaveValue("12");
  await expect(page.getByTestId("input-kg-0")).toHaveValue("100");
  await expect(page.getByTestId("output-cartons-0")).toHaveValue("10");
  await expect(page.getByTestId("output-kg-0")).toHaveValue("70");
  await expect(page.getByTestId("save-success")).toHaveCount(0);

  fail = false;
  await page.getByTestId("save-production").click();
  await expect(page.getByTestId("save-success")).toContainText("30 kg wastage");
  expect(puts.length).toBe(2);
});
