// Pure helpers for SR x product monthly targets (A7).

export function toMonthInput(raw: string): string {
  return raw.slice(0, 7);
}

/** First and last ISO date (YYYY-MM-DD) of a YYYY-MM month. */
export function monthBounds(ym: string): { from: string; to: string } {
  const [y, m] = ym.slice(0, 7).split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(lastDay).padStart(2, "0")}` };
}
