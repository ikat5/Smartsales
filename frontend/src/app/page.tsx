"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { session } from "@/lib/api";
import { homeFor } from "@/lib/nav";
import { Icon } from "@/components/Icon";
import { IsoScene, type SceneName } from "@/components/Iso";

// The journey: what happens to a company's data, left to right. `lift` is the scene's height in the arc, in px at full size.
const JOURNEY: { scene: SceneName; title: string; lift: number }[] = [
  { scene: "upload", title: "Your sales data", lift: 76 },
  { scene: "forecast", title: "8-week forecast", lift: 28 },
  { scene: "hotspots", title: "Hotspots", lift: 0 },
  { scene: "distribution", title: "Cheapest delivery", lift: 28 },
  { scene: "routes", title: "Targets & routes", lift: 76 },
];

const FACTS = [
  { v: 3, s: "", l: "CSV files to start" },
  { v: 6, s: "", l: "analyses from one click" },
  { v: 8, s: " weeks", l: "forecast, with a likely range" },
  { v: 4, s: "", l: "districts, down to every ward" },
  { v: 7, s: " days", l: "between plan updates" },
];

// Screens of the Kohinoor demo company (simulated numbers), captured from this app. Sizes are the files' real pixels.
const SCREENS = [
  { src: "/demo/production-wastage.webp", w: 1000, h: 680, path: "Factory, production reports", title: "See where raw material is lost", text: "Wastage for every production day on one chart, with the alert threshold drawn on it. Days above the threshold are named in words, not only coloured.", alt: "Daily wastage chart of the demo company with the 15 percent alert threshold, and a table that names each high-wastage day" },
  { src: "/demo/production-materials.webp", w: 1000, h: 630, path: "Factory, raw material use", title: "See which materials you use most", text: "Daily consumption by raw material, with the total for each one. Every figure carries a source badge, so you can tell a simulated number from a real one.", alt: "Daily raw material consumption of the demo company as stacked bars, with a total for each material" },
];

const ANALYSES = [
  { title: "Demand forecast", text: "Units and value for the next 8 weeks for every product and area, with a likely range and the main reasons." },
  { title: "Hotspots", text: "Where each product should sell best, down to union and ward, and the places where you are missing sales." },
  { title: "Distribution network", text: "Which few places get a warehouse, rent or build, and the cheapest way from the factory to every upazila." },
  { title: "Targets and salesmen", text: "A fair monthly target for every shop, how many salesmen you need, and balanced territories." },
  { title: "Weekly routes", text: "Each salesman's week: which areas on which day, in the best order, in normal season and monsoon." },
  { title: "Shop stock and range", text: "How much each shop should keep, what will run out and when, and which products to add or drop." },
];

const STEPS = [
  { title: "Upload three files", text: "Products, shops and weekly sales as CSV. Each file is checked and you see a quality report before anything is saved." },
  { title: "Run the analysis", text: "One click runs all six analyses on your own data, usually in one to four minutes." },
  { title: "Act, then update", text: "Use the plans in the field. Every 7 days send the new sales, stock and shops; every result refreshes." },
];

const TRUST = [
  { title: "A source on every number", text: "Each figure carries a badge: real, estimated, quote needed. Tap it to see where it comes from." },
  { title: "Private per company", text: "Data is separated by company. Admins manage accounts, not your analysis." },
  { title: "Plain words first", text: "Every page opens with an 'In short' answer, then the detail and the method." },
];

// Data and methods the app is really built on (the About the data page lists them with licences, after sign in).
const BUILT_ON = ["OpenStreetMap roads", "BBS Census 2022", "HDX boundaries", "Meta population density", "Uber H3 cells", "LightGBM", "HiGHS optimiser", "Google OR-Tools", "Bangladesh holidays and festivals", "Monsoon and haor flooding"];

const H2 = "text-balance text-3xl font-normal tracking-tight text-brand-900 sm:text-5xl";
const CTA = "inline-flex items-center justify-center rounded-lg bg-marigold-400 font-semibold text-slate-900 transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] hover:bg-marigold-300";

export default function Home() {
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => {
    const me = session.me();
    if (session.token() && me) setHome(homeFor(me));
  }, []);
  const go = home ?? "/signin";
  const goLabel = home ? "Open my workspace" : "Sign in";

  return (
    <div className="bg-white text-slate-800">
      <header className="sticky top-0 z-40 border-b border-line bg-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex min-h-11 shrink-0 items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-700 text-white"><Icon name="chart" /></span>
            <span className="leading-tight"><span className="block whitespace-nowrap text-lg font-bold tracking-tight text-brand-800">Sylhet SmartSales</span><span className="hidden text-xs text-slate-600 lg:block">sales planning for Sylhet Division</span></span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Home">
            {[["#journey", "How it works"], ["#features", "What it does"], ["#trust", "Why trust it"]].map(([h, l]) => (
              <a key={h} href={h} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-[15px] font-semibold text-slate-800 hover:text-brand-700">{l}</a>
            ))}
          </nav>
          <Link href={go} className={`${CTA} min-h-11 shrink-0 px-5 text-[15px]`} data-testid="header-signin">{goLabel}</Link>
        </div>
      </header>

      <main>
      <section id="journey" className="flex min-h-[calc(100svh-4rem-1px)] scroll-mt-16 flex-col justify-center bg-brand-50 px-4 py-10 text-center sm:px-6">
        <h1 className="mx-auto max-w-4xl text-balance text-4xl font-normal leading-[1.1] tracking-tight text-brand-900 sm:text-6xl lg:text-7xl">
          Plan every sale in <b className="block font-extrabold text-brand-950">Sylhet Division</b>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-pretty text-base text-slate-700 sm:text-lg">
          Upload your shops, products and sales. Get the forecast, the best places for every product, the cheapest way to deliver, fair targets and weekly routes, each explained in plain words.
        </p>
        <div className="mt-7 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-center">
          <Link href={go} className={`${CTA} min-h-12 px-6 text-base`}>{home ? "Open my workspace" : "Sign in to your workspace"}</Link>
          <a href="#features" className="inline-flex min-h-12 items-center justify-center rounded-lg px-4 text-base font-semibold text-brand-800 hover:underline">See what it does</a>
        </div>

        <ol className="mx-auto mt-10 grid w-full max-w-6xl grid-cols-5 items-start" aria-label="From your data to a weekly plan">
          {JOURNEY.map((j, i) => {
            const next = JOURNEY[i + 1];
            const dy = next ? next.lift - j.lift : 0; // positive: the next scene sits lower
            return (
              <li key={j.scene} className="flex min-w-0 flex-col items-center px-0.5 [--k:0.25] sm:[--k:0.5] lg:[--k:1]" style={{ marginTop: `calc(${j.lift}px * var(--k))` }}>
                <span className={`mb-2 flex min-h-8 items-end justify-center text-xs leading-4 sm:min-h-6 sm:text-sm lg:text-[15px] ${next ? "font-medium text-slate-700" : "font-bold text-brand-900"}`}>{j.title}</span>
                <div className="journey-scene relative w-full">
                  {next && (
                    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="journey-path pointer-events-none absolute left-1/2 z-0 w-full" style={{ "--i": i, top: dy > 0 ? "43%" : `calc(43% - ${-dy}px * var(--k))`, height: `calc(${Math.abs(dy)}px * var(--k))` } as React.CSSProperties}>
                      <path d={dy > 0 ? "M0,0 C50,0 50,100 100,100" : "M0,100 C50,100 50,0 100,0"} fill="none" stroke="#5f8af2" strokeWidth="2" strokeDasharray="6 6" vectorEffect="non-scaling-stroke" />
                    </svg>
                  )}
                  <IsoScene scene={j.scene} hot={!next} className="relative z-10 mx-auto w-full max-w-[220px]" />
                </div>
                {!next && <span className="mt-1 text-xs font-medium text-slate-700">every week</span>}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="border-b border-line px-4 py-10 sm:px-6" aria-label="At a glance">
        <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
          {FACTS.map((f, i) => (
            <li key={f.l} data-testid="fact" className={`text-center ${i === FACTS.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}>
              <div className="text-4xl font-bold tracking-tight text-brand-900 tabular-nums">{f.v}{f.s}</div>
              <div className="mt-1 text-sm text-slate-700">{f.l}</div>
            </li>
          ))}
        </ul>
      </section>

      <section className="px-4 py-20 sm:px-6 sm:py-28">
        <div className="mx-auto max-w-6xl">
          <h2 className={`${H2} max-w-3xl`}>One workspace, from the plan to the factory floor</h2>
          <p className="mt-4 max-w-2xl text-pretty text-slate-700">Production, stock, dealers and salesmen sit next to the plan. These screens come from a demo company with simulated numbers.</p>
          <div className="mt-16 space-y-20 sm:space-y-28">
            {SCREENS.map((s, i) => (
              <div key={s.src} className={`grid items-center gap-8 lg:gap-14 ${i % 2 ? "lg:grid-cols-[1.7fr_1fr]" : "lg:grid-cols-[1fr_1.7fr]"}`}>
                <div className={i % 2 ? "lg:order-2" : ""}>
                  <h3 className="text-balance text-2xl font-bold tracking-tight text-brand-900 sm:text-3xl">{s.title}</h3>
                  <p className="mt-3 text-pretty text-slate-700">{s.text}</p>
                  <Link href={go} className="mt-5 inline-flex min-h-11 items-center font-semibold text-brand-700 hover:underline">Open it in your workspace</Link>
                </div>
                <figure className={`overflow-hidden rounded-xl border border-line bg-white shadow-raised ${i % 2 ? "lg:order-1" : ""}`}>
                  <div className="flex items-center justify-between gap-2 border-b border-line bg-brand-50 px-4 py-2 text-xs text-slate-700">
                    <span>{s.path}</span>
                    <span className="rounded-full bg-watch-50 px-2.5 py-0.5 font-semibold text-watch-700">Demo data</span>
                  </div>
                  <Image src={s.src} alt={s.alt} width={s.w} height={s.h} unoptimized sizes="(min-width: 1024px) 700px, 100vw" className="h-auto w-full" />
                  <figcaption className="border-t border-line px-4 py-2 text-xs text-slate-700">Demo company, simulated numbers. Not real sales.</figcaption>
                </figure>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-16 bg-brand-50 px-4 py-20 sm:px-6 sm:py-28">
        <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 className={H2}>Six analyses, one click</h2>
            <p className="mt-4 text-pretty text-slate-700">The forecast feeds hotspots, distribution, targets and shop stock; targets feed the weekly routes.</p>
            <ol id="how" className="mt-10 scroll-mt-20 space-y-6" aria-label="How to start">
              {STEPS.map((s, i) => (
                <li key={s.title} className="grid grid-cols-[2rem_1fr] gap-3">
                  <span className="text-xl font-bold text-brand-700 tabular-nums">{i + 1}</span>
                  <div><h3 className="font-bold text-slate-900">{s.title}</h3><p className="mt-1 text-slate-700">{s.text}</p></div>
                </li>
              ))}
            </ol>
          </div>
          <dl className="divide-y divide-line self-start rounded-xl bg-white px-5 shadow-card">
            {ANALYSES.map((a) => (
              <div key={a.title} className="py-4"><dt className="font-bold text-slate-900">{a.title}</dt><dd className="mt-1 text-slate-700">{a.text}</dd></div>
            ))}
          </dl>
        </div>
      </section>

      <section id="trust" className="scroll-mt-16 px-4 py-20 sm:px-6 sm:py-28">
        <div className="mx-auto max-w-6xl">
          <h2 className={H2}>Built to be checked, not just believed</h2>
          <div className="mt-12 grid gap-8 md:grid-cols-3">
            {TRUST.map((t) => (
              <div key={t.title} className="border-t-2 border-brand-700 pt-4"><h3 className="font-bold text-slate-900">{t.title}</h3><p className="mt-2 text-slate-700">{t.text}</p></div>
            ))}
          </div>
          <p className="mt-12 max-w-3xl text-pretty text-slate-700"><b className="text-slate-900">Built on open data and proven methods:</b> {BUILT_ON.join(", ")}. {home === "/company" ? <><Link href="/company/about" className="font-semibold text-brand-700 underline">About the data</Link> lists every source with its licence.</> : "After you sign in, About the data lists every source with its licence."}</p>
        </div>
      </section>

      <section className="bg-brand-950 px-4 py-20 text-center text-white sm:px-6">
        <h2 className="text-balance text-3xl font-normal tracking-tight sm:text-5xl">Ready to plan <b className="font-bold text-marigold-300">next week</b>?</h2>
        <p className="mx-auto mt-4 max-w-xl text-pretty text-brand-100">Sign in with the account your administrator gave you. New company? Ask your administrator to create a workspace.</p>
        <Link href={go} className={`${CTA} mt-8 min-h-12 px-7 text-base`}>{goLabel}</Link>
      </section>
      </main>

      <footer className="bg-brand-950 px-4 pb-10 text-sm text-brand-100 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 border-t border-white/15 pt-8 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-white"><span className="grid h-8 w-8 place-items-center rounded-lg bg-white/15"><Icon name="chart" className="h-4 w-4" /></span><b>Sylhet SmartSales</b></div>
            <p className="mt-3 max-w-sm">Sales planning for Sylhet Division. Maps © OpenStreetMap contributors.</p>
          </div>
          <div className="flex gap-10">
            <div><div className="mb-2 font-semibold text-white">Product</div><a className="block py-2 hover:text-white" href="#features">What it does</a><a className="block py-2 hover:text-white" href="#how">How it works</a></div>
            <div><div className="mb-2 font-semibold text-white">Account</div><Link className="block py-2 hover:text-white" href="/signin">Sign in</Link><a className="block py-2 hover:text-white" href="#trust">Data and privacy</a></div>
          </div>
        </div>
      </footer>
    </div>
  );
}
