"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { session } from "@/lib/api";
import { homeFor } from "@/lib/nav";
import { GateMark, Wordmark } from "@/components/kit/gate-mark";
import { LinkButton } from "@/components/ui";
import { ThemeToggle } from "@/components/ThemeToggle";
import { DotGrid } from "@/components/fx/dot-grid";
import { Ruler } from "@/components/fx/ruler";
import { HexMesh } from "@/components/fx/hex-mesh";
import { Magnetic } from "@/components/fx/magnetic";

const FACTS = [
  { v: "3", l: "CSV files to start" },
  { v: "6", l: "analyses from one click" },
  { v: "8 weeks", l: "forecast, with a likely range" },
];
const LINKS = [["#how", "How it works"], ["#features", "Features"], ["#trust", "Trust"]];
// Illustrations of product events, not data claims.
const CARDS = [
  { cls: "left-[12%] top-[38%]", initials: "RA", title: "Rahim checked in", sub: "Zindabazar · 09:41" },
  { cls: "left-[62%] top-[22%]", initials: "OD", title: "Order delivered", sub: "24 cartons · ৳18,640" },
];
const ALT = "The Salesgate SR app: today's market, check-in and shops";

export function HomeHero() {
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => {
    const me = session.me();
    if (session.token() && me) setHome(homeFor(me));
  }, []);

  return (
    <section className="relative isolate overflow-hidden bg-canvas">
      <DotGrid />
      <Ruler />
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex h-16 items-center justify-between gap-4">
          <Link href="/" className="flex min-h-11 shrink-0 items-center gap-2.5 text-ink">
            <GateMark className="h-7 w-7 shrink-0" />
            <Wordmark className="block whitespace-nowrap" />
          </Link>
          <nav className="hidden items-center gap-1 sm:flex" aria-label="Home">
            {LINKS.map(([h, l]) => (
              <a key={h} href={h} className="inline-flex min-h-11 items-center rounded-full px-3 text-[15px] font-medium text-ink-2 hover:text-ink">{l}</a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href={home ?? "/signin"} data-testid="header-signin" className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 text-sm font-semibold text-canvas sm:min-h-10">{home ? "Open workspace" : "Sign in"}</Link>
          </div>
        </div>

        <div className="pt-12 text-center sm:pt-16">
          <span className="inline-flex items-center gap-2 rounded-full bg-subtle px-3 py-1 text-[13px] text-ink-2 ring-1 ring-hairline">
            <span className="rounded-full bg-ink px-2 text-[12px] font-semibold text-canvas">New</span>Geofenced SR check-ins
          </span>
          <h1 className="mt-6 text-balance text-center font-display text-[38px] font-extrabold leading-[42px] tracking-[-0.03em] text-ink sm:text-[60px] sm:leading-[64px]">
            Move every carton before <br />the <em className="pr-[0.12em] font-serif font-normal italic">market</em> opens.
          </h1>
          <p className="mx-auto mt-4 max-w-[56ch] text-center text-[17px] text-ink-2">
            Salesgate runs production, stock, dealers and field sales for FMCG companies in Sylhet Division, and shows what needs attention today.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Magnetic><LinkButton href={home ?? "/signin"} size="lg">Open Salesgate</LinkButton></Magnetic>
            <LinkButton href="#how" kind="secondary" size="lg">See how it works</LinkButton>
          </div>
        </div>

        <div className="relative mx-auto mt-14 h-[560px] max-w-5xl overflow-hidden">
          <HexMesh />
          <div className="absolute left-1/2 top-0 w-[300px] -translate-x-1/2 rounded-[44px] border border-hairline-strong bg-surface p-2 shadow-[var(--shadow-overlay)]">
            <Image src="/demo/sr-light.jpg" alt={ALT} width={390} height={844} priority className="rounded-[36px] dark:hidden" />
            <Image src="/demo/sr-dark.jpg" alt={ALT} width={390} height={844} priority className="hidden rounded-[36px] dark:block" />
          </div>
          {CARDS.map((c) => (
            <div key={c.title} className={`absolute hidden items-center gap-3 rounded-2xl border border-hairline bg-raised px-4 py-3 shadow-[var(--shadow-raised)] md:flex ${c.cls}`}>
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-subtle text-[12px] font-semibold text-ink">{c.initials}</span>
              <span>
                <span className="block text-[14px] font-semibold text-ink">{c.title}</span>
                <span className="block font-mono text-[12px] text-ink-3">{c.sub}</span>
              </span>
            </div>
          ))}
        </div>

        <ul className="grid gap-3 pb-16 sm:grid-cols-3" aria-label="At a glance">
          {FACTS.map((f) => (
            <li key={f.l} data-testid="fact" className="rounded-2xl border border-hairline bg-surface p-5">
              <div className="font-mono text-[40px] leading-[44px] text-ink">{f.v}</div>
              <div className="text-ink-2">{f.l}</div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
