"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { flowNodes } from "@/lib/flow";
import type { Net } from "@/lib/supply";
import { useApi } from "@/lib/useApi";
import { AnimatedBeam } from "./fx/animated-beam";
import { usePaused } from "./fx/use-pause";
import { Figure } from "./kit/figure";
import { Skeleton } from "./kit/skeleton";
import { ErrorBox } from "./ui";

/** The Salesgate: factory, depots, dealers and shops with live counts, joined by beams with packets travelling along them. */
export function SupplyFlow({ className = "" }: { className?: string }) {
  const { data, error, reload } = useApi<Net>("/trade/supply-map");
  const box = useRef<HTMLElement>(null);
  const refs = [useRef<HTMLAnchorElement>(null), useRef<HTMLAnchorElement>(null), useRef<HTMLAnchorElement>(null), useRef<HTMLAnchorElement>(null)];
  const paused = usePaused(box);
  const [vertical, setVertical] = useState(false);
  useEffect(() => {
    const m = matchMedia("(max-width: 639px)");
    const set = () => setVertical(m.matches);
    set();
    m.addEventListener("change", set);
    return () => m.removeEventListener("change", set);
  }, []);
  const nodes = flowNodes(data);
  const [, d, n, s] = nodes.map((x) => x.value);
  return (
    <section ref={box} data-paused={paused || undefined} data-testid="supply-flow" aria-label={`Supply flow: 1 factory, ${d} depots, ${n} dealers, ${s} shops`} className={`relative min-w-0 rounded-2xl border border-hairline bg-surface p-5 shadow-card ${className}`}>
      <h2 className="font-display text-[17px] font-bold text-ink">Supply flow</h2>
      {error ? <div className="mt-3"><ErrorBox error={`Could not load the supply flow. ${error}`} onRetry={reload} /></div>
        : !data ? <Skeleton className="mt-3 min-h-28 rounded-xl" />
        : (
          <div className="relative mt-4 flex flex-col gap-8 sm:flex-row sm:justify-between sm:gap-4">
            {nodes.map((x, i) => (
              <Link key={x.id} ref={refs[i]} href={x.href} data-testid={`flow-${x.id}`} className="relative z-10 min-w-0 rounded-xl border border-hairline bg-raised px-3 py-2.5 hover:border-hairline-strong sm:flex-1">
                <Figure value={x.value} unit="count" className="text-lg font-semibold text-ink" />
                <div className="text-sm font-medium text-ink">{x.label}</div>
                <div className="truncate text-[13px] text-ink-3">{x.sub}</div>
              </Link>
            ))}
          </div>
        )}
      {data && [0, 1, 2].map((i) => <AnimatedBeam key={i} container={box} from={refs[i]} to={refs[i + 1]} vertical={vertical} delay={i * 0.8} />)}
    </section>
  );
}
