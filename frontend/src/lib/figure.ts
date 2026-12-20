export type Unit = "bdt" | "kg" | "count" | "pct";

export type FigureFormat = {
  prefix?: string;
  suffix?: string;
  format: Omit<Intl.NumberFormatOptions, "notation">;
};

const ZERO = { maximumFractionDigits: 0, minimumFractionDigits: 0 } as const;
const ONE = { maximumFractionDigits: 1, minimumFractionDigits: 1 } as const;

const UNIT_FORMAT: Record<Unit, FigureFormat> = {
  bdt: { prefix: "৳", format: ZERO },
  kg: { suffix: " kg", format: ZERO },
  count: { format: ZERO },
  pct: { suffix: "%", format: ONE },
};

export function figureFormat(unit: Unit): FigureFormat {
  return UNIT_FORMAT[unit];
}

export function figureText(value: number | null, unit: Unit, lang: "en" | "bn"): string {
  if (value == null || Number.isNaN(value)) return "–";
  const { prefix = "", suffix = "", format } = UNIT_FORMAT[unit];
  const locale = lang === "bn" ? "bn-BD" : "en-IN";
  return `${prefix}${new Intl.NumberFormat(locale, format).format(value)}${suffix}`;
}
