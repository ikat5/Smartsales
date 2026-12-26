"use client";
import { motion } from "motion/react";
import { useId, useRef } from "react";
import { SPRING_PILL } from "@/lib/motion";

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  testId,
  label,
}: {
  value: T | undefined;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  testId?: string;
  label?: string;
}) {
  const id = useId();
  const none = !options.some((o) => o.value === value); // nothing chosen yet: Tab must still reach the first one
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (options.length === 0) return;
    e.preventDefault();
    const next = (idx + (e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      className="inline-flex max-w-full flex-wrap rounded-[22px] bg-subtle p-1"
      role="radiogroup"
      aria-label={label}
      data-testid={testId}
    >
      {options.map((o, i) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active || (none && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`relative min-h-9 rounded-full px-3 text-sm transition-colors duration-150 ${
              active ? "font-medium text-ink" : "text-ink-2 hover:text-ink"
            }`}
          >
            {active && (
              <motion.span
                layoutId={id}
                transition={SPRING_PILL}
                className="absolute inset-0 rounded-full bg-surface shadow-card"
              />
            )}
            <span className="relative z-[1]">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
