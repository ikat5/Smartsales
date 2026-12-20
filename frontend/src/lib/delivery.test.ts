import { describe, expect, it } from "vitest";
import {
  buildDeliveryPayload,
  initDeliveryDraft,
  orderStatusKey,
  parseAmount,
  parseNonNegInt,
  previewStatus,
  reasonLabelKey,
  secondaryTotal,
  validateDeliveryDraft,
  type DealerOrder,
} from "./delivery";
import { bn, en } from "./i18n";

const REASONS = ["damaged", "no_demand", "shop_closed", "other"] as const;

const ORDER: DealerOrder = {
  id: 11,
  order_no: "271010-11",
  order_day: "2027-10-10",
  delivery_day: "2027-10-11",
  status: "placed",
  dealer_id: 5,
  salesman_id: 2,
  salesman_name: "Hasan",
  shop_id: 3,
  shop_name: "Rahim Store",
  shop_owner: "Rahim",
  shop_phone: "+8801711111111",
  route_id: 4,
  route_name: "Route A",
  market_name: "Colony Bazar",
  ordered_qty: 14,
  delivered_qty: 0,
  ordered_total_value: 205,
  delivered_total_value: 0,
  collected_amount: null,
  delivery: null,
  lines: [
    { product_id: 1, sku: "SKU1", product_name: "Biscuit", qty: 10, unit_price: 10.5, delivered_qty: null },
    { product_id: 2, sku: "SKU2", product_name: "Chips", qty: 4, unit_price: 25, delivered_qty: null },
  ],
  returns: [],
  source_tag: "real",
};

describe("initDeliveryDraft", () => {
  it("defaults delivered_qty to ordered qty and returned_qty to 0", () => {
    const draft = initDeliveryDraft(ORDER);
    expect(draft.collected_amount).toBe("");
    expect(draft.lines[1]).toEqual({ product_id: 1, delivered_qty: 10, returned_qty: 0, return_reason: "", return_note: "" });
    expect(draft.lines[2]).toEqual({ product_id: 2, delivered_qty: 4, returned_qty: 0, return_reason: "", return_note: "" });
  });
});

describe("parseNonNegInt and parseAmount", () => {
  it.each([
    ["0", 0],
    ["8", 8],
    [" 12 ", 12],
    ["", 0],
    ["-5", 0],
    ["2.5", 0],
    ["abc", 0],
    ["999999", 100000],
  ])("parseNonNegInt(%j) -> %i", (raw, want) => {
    expect(parseNonNegInt(raw)).toBe(want);
  });

  it("parses blank, zero, positive decimals and rejects negative or junk amounts", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("   ")).toBeNull();
    expect(parseAmount("0")).toBe(0);
    expect(parseAmount("184.50")).toBe(184.5);
    expect(parseAmount("-1")).toBe("invalid");
    expect(parseAmount("abc")).toBe("invalid");
  });
});

describe("validateDeliveryDraft", () => {
  it("accepts a full delivery and a valid partial delivery with return reason", () => {
    const full = initDeliveryDraft(ORDER);
    expect(validateDeliveryDraft(ORDER, full, REASONS)).toEqual([]);

    const partial = initDeliveryDraft(ORDER);
    partial.lines[1] = { ...partial.lines[1], delivered_qty: 8, returned_qty: 2, return_reason: "no_demand", return_note: "slow" };
    partial.collected_amount = "184";
    expect(validateDeliveryDraft(ORDER, partial, REASONS)).toEqual([]);
  });

  it("catches delivered + returned > ordered", () => {
    const d = initDeliveryDraft(ORDER);
    d.lines[1] = { ...d.lines[1], delivered_qty: 9, returned_qty: 2, return_reason: "damaged" };
    expect(validateDeliveryDraft(ORDER, d, REASONS)).toEqual([
      { kind: "exceeds_ordered", product_name: "Biscuit", delivered: 9, returned: 2, ordered: 10 },
    ]);
  });

  it("catches negative quantities", () => {
    const d = initDeliveryDraft(ORDER);
    d.lines[1] = { ...d.lines[1], delivered_qty: -1, returned_qty: 0 };
    expect(validateDeliveryDraft(ORDER, d, REASONS)).toEqual([{ kind: "negative_qty", product_name: "Biscuit" }]);
  });

  it("requires a configured return reason whenever returned_qty > 0", () => {
    const d = initDeliveryDraft(ORDER);
    d.lines[1] = { ...d.lines[1], delivered_qty: 8, returned_qty: 2, return_reason: "" };
    expect(validateDeliveryDraft(ORDER, d, REASONS)).toEqual([{ kind: "missing_reason", product_name: "Biscuit" }]);

    d.lines[1].return_reason = "not_allowed";
    expect(validateDeliveryDraft(ORDER, d, REASONS)).toEqual([
      { kind: "invalid_reason", product_name: "Biscuit", reason: "not_allowed" },
    ]);
  });

  it("flags an invalid collected amount", () => {
    const d = initDeliveryDraft(ORDER);
    d.collected_amount = "-50";
    expect(validateDeliveryDraft(ORDER, d, REASONS)).toEqual([{ kind: "invalid_amount" }]);
  });

  it("falls back to ordered qty when a line is missing from draft", () => {
    const d = initDeliveryDraft(ORDER);
    delete d.lines[2];
    expect(validateDeliveryDraft(ORDER, d, REASONS)).toEqual([]);
  });
});

describe("previewStatus, secondaryTotal and buildDeliveryPayload", () => {
  it("previews delivered vs part_delivered and computes secondary sales value", () => {
    const full = initDeliveryDraft(ORDER);
    expect(previewStatus(ORDER, full)).toBe("delivered");
    expect(secondaryTotal(ORDER, full)).toEqual({ deliveredQty: 14, returnedQty: 0, deliveredValue: 205 });

    const partial = initDeliveryDraft(ORDER);
    partial.lines[1] = { ...partial.lines[1], delivered_qty: 8, returned_qty: 2, return_reason: "no_demand", return_note: "  slow  " };
    partial.collected_amount = "184";
    expect(previewStatus(ORDER, partial)).toBe("part_delivered");
    expect(secondaryTotal(ORDER, partial)).toEqual({ deliveredQty: 12, returnedQty: 2, deliveredValue: 184 });

    expect(buildDeliveryPayload(ORDER, partial)).toEqual({
      collected_amount: 184,
      lines: [
        { product_id: 1, delivered_qty: 8, returned_qty: 2, return_reason: "no_demand", return_note: "slow" },
        { product_id: 2, delivered_qty: 4, returned_qty: 0, return_reason: null, return_note: null },
      ],
    });
  });

  it("sends null collected_amount when blank or invalid and handles missing draft lines", () => {
    const d = initDeliveryDraft(ORDER);
    delete d.lines[2];
    expect(previewStatus(ORDER, d)).toBe("delivered");
    expect(secondaryTotal(ORDER, d)).toEqual({ deliveredQty: 14, returnedQty: 0, deliveredValue: 205 });
    expect(buildDeliveryPayload(ORDER, d)).toEqual({
      collected_amount: null,
      lines: [
        { product_id: 1, delivered_qty: 10, returned_qty: 0, return_reason: null, return_note: null },
        { product_id: 2, delivered_qty: 4, returned_qty: 0, return_reason: null, return_note: null },
      ],
    });
    d.collected_amount = "bad";
    expect(buildDeliveryPayload(ORDER, d).collected_amount).toBeNull();
  });
});

describe("labels", () => {
  it("maps return reasons and order statuses to translated i18n keys", () => {
    expect(reasonLabelKey("no_demand")).toBe("reasonNoDemand");
    expect(reasonLabelKey("unknown_reason")).toBeNull();
    for (const status of ["placed", "delivered", "part_delivered", "cancelled"] as const) {
      const k = orderStatusKey(status);
      expect(en[k]).toBeTruthy();
      expect(bn[k]).toBeTruthy();
    }
  });
});
