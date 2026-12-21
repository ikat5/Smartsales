import { describe, expect, it } from "vitest";
import { flowNodes } from "./flow";
import type { Net } from "./supply";

const net = { factory: { name: "Gazipur plant" }, depots: [1, 2], dealers: [1, 2, 3, 4, 5], shops: Array.from({ length: 40 }) } as unknown as Net;

describe("flowNodes", () => {
  it("gives four empty nodes without a net", () => {
    const n = flowNodes(undefined);
    expect(n).toHaveLength(4);
    expect(n.map((x) => x.value)).toEqual([0, 0, 0, 0]);
    expect(n.every((x) => x.sub === "–")).toBe(true);
  });
  it("counts the net and links each node", () => {
    const n = flowNodes(net);
    expect(n.map((x) => x.value)).toEqual([1, 2, 5, 40]);
    expect(n[0].sub).toBe("Gazipur plant");
    expect(n.map((x) => x.href)).toEqual(["/company/factory", "/company/factory/stock", "/company/trade/dealers", "/company/trade"]);
  });
});
