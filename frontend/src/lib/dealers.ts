import { matcher } from "./search";

export type Market = { id: number; name: string };
export type Dealer = { id: number; code: string; name: string; area: string | null; phone: string | null; address: string | null; markets: Market[]; logins: string[]; source_tag: string; active?: boolean; lon?: number | null; lat?: number | null; credit_limit?: number | null };
export type DealerForm = { code: string; name: string; area: string; phone: string; address: string };

export const emptyDealer: DealerForm = { code: "", name: "", area: "", phone: "", address: "" };
export const formOf = (d: Dealer): DealerForm => ({ code: d.code, name: d.name, area: d.area ?? "", phone: d.phone ?? "", address: d.address ?? "" });

/** The area of a dealer is its markets; the typed area stands in until markets are linked. */
export const areaOf = (d: Dealer) => d.markets.map((m) => m.name).join(", ") || d.area || "–";

/** Dealers whose code, name, area, market, address or mobile contains `q`, in any letter case. */
export function searchDealers(dealers: Dealer[], q: string): Dealer[] {
  const fits = matcher(q);
  return dealers.filter((d) => fits([d.code, d.name, d.area, d.address, ...d.markets.map((m) => m.name)], d.phone));
}
