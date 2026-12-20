// Planned visit time and tolerance (C6). Mirrors the server's rules; the server has the final say.
export type VisitTimeSettings = { planned_visit_min: number; visit_tolerance_min: number };

const MAX = 480;

/** The form's two texts as a request body, or the message that tells the manager what to fix. */
export function parseVisitSettings(planned: string, tolerance: string): { ok: true; value: VisitTimeSettings } | { ok: false; error: string } {
  const p = planned.trim() === "" ? NaN : Number(planned);
  const t = tolerance.trim() === "" ? NaN : Number(tolerance);
  if (!Number.isFinite(p) || p <= 0 || p > MAX) return { ok: false, error: `Planned visit time must be a number of minutes above 0 and up to ${MAX}.` };
  if (!Number.isFinite(t) || t < 0 || t > MAX) return { ok: false, error: `Tolerance must be a number of minutes, 0 to ${MAX}.` };
  return { ok: true, value: { planned_visit_min: p, visit_tolerance_min: t } };
}

/** What gets an alert: shorter than the first number or longer than the second (the limits themselves are fine). */
export function alertLimits(s: VisitTimeSettings): { shortBelow: number; longAbove: number } {
  return { shortBelow: Math.max(0, s.planned_visit_min - s.visit_tolerance_min), longAbove: s.planned_visit_min + s.visit_tolerance_min };
}
