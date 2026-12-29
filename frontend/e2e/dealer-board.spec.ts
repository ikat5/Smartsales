import { expect, test, type Page } from "@playwright/test";

// SG-18: dealer order board, table and timeline drawer. The API is faked in the browser: no login, no database.
const base = {
  order_day: "2027-03-01", delivery_day: "2027-03-02", dealer_id: 1, salesman_id: 1, salesman_name: "Sumon", shop_owner: "Rahim", shop_phone: null,
  route_id: 1, route_name: "R1", market_name: "Colony", ordered_qty: 10, delivered_qty: 0, ordered_total_value: 105, delivered_total_value: 0,
  collected_amount: null, delivery: null, returns: [], source_tag: "simulated",
  lines: [{ product_id: 1, product_name: "Biscuit", sku: "B", qty: 10, unit_price: 10.5, delivered_qty: null }],
};
const placed = { ...base, id: 1, order_no: "270301-1", status: "placed", shop_name: "Rahim Store" };
const delivered = {
  ...base, id: 2, order_no: "270301-2", status: "delivered", shop_name: "Karim Store", delivered_qty: 10, delivered_total_value: 105, collected_amount: 105,
  delivery: { order_id: 2, delivered_at: "2027-03-02T10:00:00Z", collected_amount: 105, entered_by: "Rahman", source_tag: "simulated" },
  lines: [{ ...base.lines[0], delivered_qty: 10 }],
};
const cancelled = { ...base, id: 3, order_no: "270301-3", status: "cancelled", shop_name: "Jamal Store" };
const afterSave = { ...placed, status: "cancelled", cancelled_total_value: 105, pending_total_value: 0 };

async function open(page: Page, orders: () => unknown[], onCancel?: (body: unknown) => void) {
  await page.route("**/api/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith("/trade/dealer/board")) return r.fulfill({ json: { tracked: false, cover_days: 14, products: [] } });
    if (url.pathname.endsWith("/trade/dealer/orders")) return r.fulfill({ json: { orders: orders(), return_reasons: [] } });
    if (url.pathname.endsWith("/orders/1/cancel")) { onCancel?.(r.request().postDataJSON()); return r.fulfill({ json: afterSave }); }
    if (url.pathname.endsWith("/trade/inbox")) return r.fulfill({ json: { day: "2027-03-02", count: 1, total: 105, markets: [{ id: 1, name: "Colony", routes: [{ id: 1, name: "R1", orders: [{ id: 1, order_no: "270301-1", status: "placed", delivery_day: "2027-03-02", shop: "Rahim Store", owner_name: "Rahim", phone: null, market: "Colony", route: "R1", lines: [{ product: "Biscuit", qty: 10, unit_price: 10.5, total: 105 }], total: 105 }] }] }] } });
    if (url.pathname.endsWith("/trade/dealers/1")) return r.fulfill({ json: { id: 1, code: "D1", name: "Rahman", area: null, phone: null, address: null, markets: [], logins: [], source_tag: "real" } });
    return r.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    localStorage.setItem("ss_token", "t");
    localStorage.setItem("ss_me", JSON.stringify({ user_id: "u", email: null, role: "dealer", company_id: "c", company_slug: "c", dealer_id: 1 }));
  });
  await page.goto("/dealer/orders");
}

test("board, table, timeline drawer, cancel with a reason and print", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let saved: unknown = null;
  await open(page, () => (saved ? [afterSave, delivered, cancelled] : [placed, delivered, cancelled]), (body) => { saved = body; });

  await expect(page.getByTestId("order-board")).toBeVisible();
  await expect(page.getByTestId("board-col-placed").getByTestId("order")).toHaveCount(1);
  await expect(page.getByTestId("board-col-delivered").getByTestId("order")).toHaveCount(1);
  await expect(page.getByTestId("board-col-cancelled").getByTestId("order")).toHaveCount(1);

  await page.getByTestId("order-view").getByRole("radio").nth(1).click();
  await expect(page.getByTestId("order-table").getByTestId("order")).toHaveCount(3);
  await page.getByTestId("order-view").getByRole("radio").nth(0).click();

  await page.getByTestId("board-col-placed").getByTestId("order").click();
  await expect(page.getByTestId("order-timeline").getByTestId("timeline-event")).toHaveCount(2);
  await expect(page.getByTestId("delivery-form-1")).toHaveCount(0); // only the salesman writes a delivery
  await page.getByText("অর্ডার বাতিল", { exact: false }).first().click();
  await page.getByTestId("cancel-reason").fill("Shop asked");
  await page.getByTestId("cancel-save").click();
  await expect.poll(() => saved).toEqual({ reason: "Shop asked" });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("board-col-cancelled").getByTestId("order")).toHaveCount(2);
  await expect(page.getByTestId("board-col-placed").getByTestId("order")).toHaveCount(0);

  await expect(page.getByTestId("print-all")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByTestId("print-order").first()).toBeVisible();
});
