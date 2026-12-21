/** 80 x 24 trend line that draws once on mount. Fewer than 2 values renders nothing. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), span = Math.max(...values) - lo || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 80},${22 - ((v - lo) / span) * 20}`).join(" ");
  return (
    <svg width={80} height={24} viewBox="0 0 80 24" role="img" aria-label={label} className="shrink-0 text-ink-2">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.25} vectorEffect="non-scaling-stroke" pathLength={1} style={{ strokeDasharray: 1, strokeDashoffset: 1, animation: "sg-draw 600ms var(--ease-out) forwards" }} />
    </svg>
  );
}
