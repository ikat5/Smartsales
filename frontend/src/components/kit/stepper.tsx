"use client";
import { motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { SPRING_PILL } from "@/lib/motion";

export type Step = { label: string; state: "done" | "current" | "next" };

/** A real sequence the user follows (upload, first-time setup). Not for decoration. The current step sits on a pill that slides when the step moves on. */
export function Stepper({ steps, label = "Steps" }: { steps: Step[]; label?: string }) {
  return (
    <ol aria-label={label} className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === "current" ? "step" : undefined} className="flex items-center gap-2">
          <span className="relative flex items-center gap-2 py-1 pl-1 pr-3">
            {s.state === "current" && <motion.span layoutId="stepper-pill" transition={SPRING_PILL} className="absolute inset-0 rounded-full bg-subtle ring-1 ring-inset ring-hairline" />}
            <span
              className={`relative grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums ${
                s.state === "done" ? "text-good-700" : s.state === "current" ? "bg-ink text-surface" : "bg-surface text-ink-2 ring-1 ring-inset ring-hairline-strong"
              }`}
            >
              {s.state === "done" ? <Icon name="check" className="h-4 w-4" /> : i + 1}
            </span>
            <span className={`relative ${s.state === "next" ? "text-ink-2" : "font-medium text-ink"}`}>
              {s.label}
              <span className="sr-only">{s.state === "done" ? " (done)" : s.state === "current" ? " (current step)" : ""}</span>
            </span>
          </span>
          {i < steps.length - 1 && <span aria-hidden className="h-px w-6 bg-hairline-strong" />}
        </li>
      ))}
    </ol>
  );
}
