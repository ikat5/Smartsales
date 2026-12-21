"use client";
import { motion, useReducedMotion } from "motion/react";

export type BeamItem = { id: string; title: string; sub?: string; detail?: string; done: boolean };

/** Vertical timeline: a hairline with a dot per event; the line up to the last done event draws once on mount (static port of Aceternity's Tracing Beam, no scroll link). */
export function TracingBeam({ items, testId }: { items: BeamItem[]; testId?: string }) {
  const reduce = useReducedMotion();
  return (
    <ol className="relative" data-testid={testId}>
      {items.map((it, i) => (
        <li key={it.id} className="relative pb-4 pl-6 last:pb-0" data-testid="timeline-event" data-done={it.done ? "1" : "0"}>
          <span aria-hidden className={`absolute left-0 top-[7px] h-2.5 w-2.5 rounded-full ${it.done ? "bg-ink" : "bg-surface ring-2 ring-hairline-strong"}`} />
          {i < items.length - 1 && (
            <span aria-hidden className="absolute -bottom-[3px] left-[4.5px] top-[17px] w-px bg-hairline-strong">
              {items[i + 1].done && (
                <motion.span
                  className="absolute inset-0 origin-top bg-ink"
                  initial={reduce ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.45, ease: [0.23, 1, 0.32, 1] }}
                />
              )}
            </span>
          )}
          <div className="text-sm font-medium text-ink">{it.title}</div>
          <div className="text-[13px] text-ink-2">{it.sub}</div>
          {it.detail && <div className="text-[13px] text-ink-3">{it.detail}</div>}
        </li>
      ))}
    </ol>
  );
}
