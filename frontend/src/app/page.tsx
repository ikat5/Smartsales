"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { session } from "@/lib/api";
import { homeFor } from "@/lib/nav";
import { GateMark, Wordmark } from "@/components/kit/gate-mark";
import { HomeHero } from "@/components/HomeHero";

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
      <main>
      <HomeHero />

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
            <div className="flex items-center gap-2 text-white"><GateMark className="h-6 w-6 shrink-0" /><Wordmark /></div>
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
