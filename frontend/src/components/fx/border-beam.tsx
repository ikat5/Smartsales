"use client";
import { useRef, type ReactNode } from "react";
import { usePaused } from "./use-pause";

/** A thin pink light travelling round the child's border: the dashboard's one pink element. */
export function BorderBeam({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const paused = usePaused(ref);
  return (
    <div ref={ref} className={`relative isolate ${className}`} data-paused={paused || undefined}>
      {children}
      <span aria-hidden data-testid="border-beam" className="sg-beam" />
    </div>
  );
}
