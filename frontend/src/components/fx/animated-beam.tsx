"use client";
import { useEffect, useState, type RefObject } from "react";

/** A hairline between two elements with a small packet travelling along it (port of Magic UI's Animated Beam on our tokens). */
export function AnimatedBeam({ container, from, to, vertical, delay }: { container: RefObject<HTMLElement | null>; from: RefObject<HTMLElement | null>; to: RefObject<HTMLElement | null>; vertical?: boolean; delay?: number }) {
  const [geo, setGeo] = useState<{ d: string } | null>(null);
  useEffect(() => {
    const c = container.current;
    if (!c) return;
    const measure = () => {
      const f = from.current, t = to.current;
      if (!f || !t) return;
      const cb = c.getBoundingClientRect(), fb = f.getBoundingClientRect(), tb = t.getBoundingClientRect();
      const x = (r: DOMRect) => r.left - cb.left, y = (r: DOMRect) => r.top - cb.top;
      const d = vertical
        ? `M ${x(fb) + fb.width / 2} ${y(fb) + fb.height} L ${x(tb) + tb.width / 2} ${y(tb)}`
        : `M ${x(fb) + fb.width} ${y(fb) + fb.height / 2} L ${x(tb)} ${y(tb) + tb.height / 2}`;
      setGeo({ d });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(c);
    return () => ro.disconnect();
  }, [container, from, to, vertical]);
  if (!geo) return null;
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" fill="none">
      <path d={geo.d} stroke="var(--sg-hairline-strong)" strokeWidth={1} />
      <path d={geo.d} stroke="var(--sg-ink)" strokeWidth={1.5} strokeLinecap="round" pathLength={100} strokeDasharray="6 94" className="sg-packet" style={{ animationDelay: `${delay ?? 0}s` }} />
    </svg>
  );
}
