export function DotGrid() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10"
      style={{
        backgroundImage: "radial-gradient(circle, var(--sg-grid) 1px, transparent 1.5px)", // slop-ok: the masked dot grid (spec section 10)
        backgroundSize: "24px 24px",
        maskImage: "radial-gradient(ellipse 90% 70% at 50% 0%, #000 45%, transparent 100%)", // slop-ok: the masked dot grid (spec section 10)
      }}
    />
  );
}
