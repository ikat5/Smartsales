"use client";
import { motion, useReducedMotion, useSpring } from "motion/react";
import { useEffect, useRef, useState } from "react";

const RANGE = 80; // px from the centre where the pull starts
const PULL = 6; // px, the most it moves

export function Magnetic({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [fine, setFine] = useState(false);
  const x = useSpring(0, { stiffness: 300, damping: 20 });
  const y = useSpring(0, { stiffness: 300, damping: 20 });

  useEffect(() => setFine(window.matchMedia("(hover: hover) and (pointer: fine)").matches), []);
  useEffect(() => {
    if (!fine || reduced) return;
    const move = (e: PointerEvent) => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy);
      const near = d <= RANGE + Math.max(r.width, r.height) / 2;
      x.set(near ? (dx / d) * Math.min(PULL, d) || 0 : 0);
      y.set(near ? (dy / d) * Math.min(PULL, d) || 0 : 0);
    };
    const leave = () => { x.set(0); y.set(0); };
    window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [fine, reduced, x, y]);

  if (!fine || reduced) return <div className="inline-block">{children}</div>;
  return <motion.div ref={ref} className="inline-block" style={{ x, y }}>{children}</motion.div>;
}
