const digits = (s: string) => s.replace(/\D/g, "").replace(/^880/, "0"); // +8801712... and 01712... are the same number

/** Says whether a row holds `q` in one of its texts, in any letter case, or in its mobile number. An empty `q` fits every row. */
export function matcher(q: string): (texts: (string | null)[], phone: string | null) => boolean {
  const t = q.trim().normalize("NFC").toLowerCase();
  const number = /^\+?[\d\s-]+$/.test(t) ? digits(t) : "";
  return (texts, phone) => !t || texts.some((v) => v?.normalize("NFC").toLowerCase().includes(t)) || (number !== "" && digits(phone ?? "").includes(number));
}

export function searchSalesmen<T extends { ext_id: string; name: string | null; phone: string | null }>(men: T[], q: string): T[] {
  const fits = matcher(q);
  return men.filter((m) => fits([m.ext_id, m.name], m.phone));
}

export type ShopRow = { kind: "shop" | "request"; id: number; name: string; owner_name: string | null; phone: string | null; market: string | null; dealer: string | null; source_tag: string; login: string | null };
/** Shops whose name, owner, mobile, login, market or dealer has the text in it. */
export function searchShops(rows: ShopRow[], q: string): ShopRow[] {
  const fits = matcher(q);
  return rows.filter((s) => fits([s.name, s.owner_name, s.login, s.market, s.dealer], s.phone));
}
