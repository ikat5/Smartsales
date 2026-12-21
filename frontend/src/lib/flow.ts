import type { Net } from "@/lib/supply";

export type FlowNode = { id: "factory" | "depots" | "dealers" | "shops"; label: string; value: number; sub: string; href: string };

/** The four nodes of the dashboard's supply flow; counts only, so no net means zeros. */
export function flowNodes(net: Net | undefined): FlowNode[] {
  return [
    { id: "factory", label: "Factory", value: net?.factory ? 1 : 0, sub: net?.factory?.name ?? "–", href: "/company/factory" },
    { id: "depots", label: "Depots", value: net?.depots?.length ?? 0, sub: net ? "Company stock" : "–", href: "/company/factory/stock" },
    { id: "dealers", label: "Dealers", value: net?.dealers?.length ?? 0, sub: net ? "Lifting goods" : "–", href: "/company/trade/dealers" },
    { id: "shops", label: "Shops", value: net?.shops?.length ?? 0, sub: net ? "In markets" : "–", href: "/company/trade" },
  ];
}
