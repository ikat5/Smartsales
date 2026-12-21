"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { session } from "@/lib/api";
import { homeFor } from "@/lib/nav";
import { GateMark, Wordmark } from "@/components/kit/gate-mark";
import { HomeHero } from "@/components/HomeHero";
import { Icon, type IconName } from "@/components/Icon";
import { LinkButton } from "@/components/ui";
import { TagBadge } from "@/components/Tag";

// Screens of the Kohinoor demo company (simulated numbers), captured by DEMO_SHOTS=1 in e2e/theme.spec.ts.
const SCREENS = [
  { name: "dashboard", alt: "The Salesgate dashboard of the demo company: sales velocity, supply flow and live activity", title: "Today, at a glance", text: "Sales velocity, supply flow and live activity sit on one screen. Anything that needs you today is named first." },
  { name: "dealer", alt: "The dealer order board with placed, delivered and cancelled columns", title: "Dealers deliver with a tap", text: "Orders move across a board from placed to delivered, with a timeline for each one. Delivery and cash collected are saved in one step." },
  { name: "field", alt: "The live map of salesmen with check-ins and routes inside the market fence", title: "Every salesman, on the map", text: "Geofenced check-ins show who is in their market now. Routes and breaches are listed in words, next to the map." },
];

const ANALYSES: { title: string; text: string; icon: IconName }[] = [
  { title: "Demand forecast", text: "Units and value for the next 8 weeks for every product and area, with a likely range and the main reasons.", icon: "chart" },
  { title: "Hotspots", text: "Where each product should sell best, down to union and ward, and the places where you are missing sales.", icon: "fire" },
  { title: "Distribution network", text: "Which few places get a warehouse, rent or build, and the cheapest way from the factory to every upazila.", icon: "truck" },
  { title: "Targets and salesmen", text: "A fair monthly target for every shop, how many salesmen you need, and balanced territories.", icon: "users" },
  { title: "Weekly routes", text: "Each salesman's week: which areas on which day, in the best order, in normal season and monsoon.", icon: "route" },
  { title: "Shop stock and range", text: "How much each shop should keep, what will run out and when, and which products to add or drop.", icon: "box" },
];

const TRUST = [
  { title: "A source on every number", text: "Each figure carries a badge. Tap it to see where it comes from.", tag: "real" },
  { title: "Estimates say so", text: "Forecasts and targets are marked as estimates, with a likely range.", tag: "estimated" },
  { title: "Demo data is labelled", text: "Numbers in the demo company are simulated, and every screen says so.", tag: "simulated" },
];

// Data and methods the app is really built on (the About the data page lists them with licences, after sign in).
const BUILT_ON = ["OpenStreetMap roads", "BBS Census 2022", "HDX boundaries", "Meta population density", "Uber H3 cells", "LightGBM", "HiGHS optimiser", "Google OR-Tools", "Bangladesh holidays and festivals", "Monsoon and haor flooding"];

const H2 = "text-balance font-display text-[36px] leading-[44px] font-bold tracking-[-0.02em] text-ink";

export default function Home() {
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => {
    const me = session.me();
    if (session.token() && me) setHome(homeFor(me));
  }, []);
  const go = home ?? "/signin";

  return (
    <div className="bg-canvas text-ink-2">
      <main>
      <HomeHero />

      <section id="how" className="scroll-mt-16 px-4 py-24 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className={`${H2} max-w-3xl`}>One place, from the factory floor to the market stall</h2>
          <div className="mt-16 space-y-20">
            {SCREENS.map((s, i) => (
              <div key={s.name} className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
                <div className={i % 2 ? "lg:order-2" : ""}>
                  <h3 className="font-display text-[22px] font-bold leading-7 tracking-[-0.01em] text-ink">{s.title}</h3>
                  <p className="mt-3 text-pretty text-ink-2">{s.text}</p>
                </div>
                <figure className="rounded-2xl border border-hairline bg-surface p-2 shadow-[var(--shadow-raised)]">
                  <Image src={`/demo/${s.name}-light.jpg`} alt={s.alt} width={1440} height={900} unoptimized className="h-auto w-full rounded-xl dark:hidden" />
                  <Image src={`/demo/${s.name}-dark.jpg`} alt={s.alt} width={1440} height={900} unoptimized className="hidden h-auto w-full rounded-xl dark:block" />
                  <figcaption className="px-2 pb-1 pt-2 text-[13px] text-ink-3">Demo data. Simulated numbers, not real sales.</figcaption>
                </figure>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-16 px-4 py-24 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className={H2}>Six analyses, one click</h2>
          <p className="mt-4 max-w-2xl text-pretty text-ink-2">The forecast feeds hotspots, distribution, targets and shop stock; targets feed the weekly routes.</p>
          <div className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ANALYSES.map((a, i) => (
              <div key={a.title} className={`rounded-2xl border border-hairline bg-surface p-6 ${i === 0 ? "lg:col-span-2" : ""}`}>
                <span className="text-ink-3"><Icon name={a.icon} className="h-5 w-5" /></span>
                <h3 className="mt-4 font-display text-[18px] font-bold text-ink">{a.title}</h3>
                <p className="mt-2 text-ink-2">{a.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="trust" className="scroll-mt-16 px-4 py-24 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className={H2}>Built to be checked, not just believed</h2>
          <ul className="mt-12 divide-y divide-hairline border-y border-hairline">
            {TRUST.map((t) => (
              <li key={t.title} className="flex items-center justify-between gap-6 py-5">
                <div><h3 className="font-semibold text-ink">{t.title}</h3><p className="mt-1 text-ink-2">{t.text}</p></div>
                <TagBadge tag={t.tag} />
              </li>
            ))}
          </ul>
          <p className="mt-10 max-w-3xl text-pretty text-ink-2"><b className="text-ink">Built on open data and proven methods:</b> {BUILT_ON.join(", ")}. {home === "/company" ? <><Link href="/company/about" className="font-semibold text-ink underline">About the data</Link> lists every source with its licence.</> : "After you sign in, About the data lists every source with its licence."}</p>
        </div>
      </section>

      <section className="border-y border-hairline bg-surface px-4 py-20 text-center sm:px-6">
        <h2 className={`${H2} mx-auto`}>Ready to open the <em className="font-serif font-normal italic">gate</em>?</h2>
        <p className="mx-auto mt-4 max-w-xl text-pretty text-ink-2">Sign in with the account your administrator gave you. New company? Ask your administrator to create a workspace.</p>
        <div className="mt-8 flex justify-center"><LinkButton href={go} kind="secondary" size="lg">{home ? "Open my workspace" : "Sign in"}</LinkButton></div>
      </section>
      </main>

      <footer className="border-t border-hairline bg-canvas px-4 py-12 text-sm text-ink-2 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-10 sm:grid-cols-3">
          <div>
            <div className="flex items-center gap-2 text-ink"><GateMark className="h-6 w-6 shrink-0" /><Wordmark /></div>
            <p className="mt-3 max-w-xs text-ink-3">Sales planning and field work for Sylhet Division.</p>
            <p className="mt-6 text-ink-3">© <span className="font-mono">{new Date().getFullYear()}</span> Salesgate</p>
          </div>
          <div>
            <div className="mb-2 font-semibold text-ink">Product</div>
            {[["#how", "How it works"], ["#features", "Features"], ["#trust", "Trust"]].map(([h, l]) => <a key={h} className="block py-2 hover:text-ink" href={h}>{l}</a>)}
            <Link className="block py-2 hover:text-ink" href="/signin">Sign in</Link>
          </div>
          <div>
            <div className="mb-2 font-semibold text-ink">Data</div>
            <Link className="block py-2 hover:text-ink" href={home ? "/company/about" : "/signin"}>About the data</Link>
            <p className="py-2 text-ink-3">Maps © OpenStreetMap contributors</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
