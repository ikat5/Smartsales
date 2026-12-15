"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { homeFor, session } from "@/lib/api";
import { Icon, type IconName } from "@/components/Icon";

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "chart", title: "Demand forecast", text: "Units and value for the next 8 weeks for every product and area, with a likely range and the main reasons." },
  { icon: "fire", title: "Hotspots", text: "Where each product should sell best, down to union and ward, and the places where you are missing sales." },
  { icon: "truck", title: "Distribution network", text: "Which few places get a warehouse, rent or build, and the cheapest way from the factory to every upazila." },
  { icon: "users", title: "Targets and salesmen", text: "A fair monthly target for every shop, how many salesmen and supervisors you need, and balanced territories." },
  { icon: "route", title: "Weekly routes", text: "Each salesman's plan for the week: which areas on which day, in the best order, in normal season and monsoon." },
  { icon: "box", title: "Shop stock and range", text: "How much each shop should keep, what will run out and when, what is too much, and which products to add or drop." },
];

const TRUST: { icon: IconName; title: string; text: string }[] = [
  { icon: "info", title: "A source on every number", text: "Each figure carries a badge: real, estimated, quote needed. Tap it to see where it comes from." },
  { icon: "building", title: "Private per company", text: "Data is separated by company. Admins manage accounts, not your analysis." },
  { icon: "check", title: "Plain words first", text: "Every page opens with an 'In short' answer, then the detail and the method." },
  { icon: "route", title: "Built for Sylhet roads", text: "Road distances, haor areas and monsoon flooding are part of every plan." },
  { icon: "upload", title: "Learns every week", text: "Add one week of sales every 7 days; forecasts, targets and routes update by themselves." },
  { icon: "database", title: "Open-licence methods", text: "LightGBM forecasts, HiGHS and OR-Tools optimisers, public maps and census data." },
];

const STEPS = [
  { n: "1", title: "Upload three files", text: "Products, shops and weekly sales as CSV. Each file is checked and you see a quality report before anything is saved." },
  { n: "2", title: "Run the analysis", text: "One click runs all six analyses on your own data, usually in one to four minutes." },
  { n: "3", title: "Act, then add next week", text: "Use the plans in the field. After 7 days add that week's sales and every result is refreshed." },
];

const FACTS = [
  { v: "3", l: "CSV files to start" },
  { v: "6", l: "analyses from one click" },
  { v: "8 weeks", l: "forecast, with a likely range" },
  { v: "7 days", l: "between plan updates" },
];

/** The app's own dashboard in miniature, drawn in HTML (not a picture). */
function Preview() {
  const box = (title: string, tone: string) => (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <div className={`mb-2 h-6 w-6 rounded-lg ${tone}`} />
      <div className="text-[11px] font-semibold text-slate-800">{title}</div>
      <div className="mt-1.5 h-1.5 w-4/5 rounded bg-slate-100" />
      <div className="mt-1 h-1.5 w-3/5 rounded bg-slate-100" />
      <div className="mt-2 inline-block rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700">Results ready</div>
    </div>
  );
  return (
    <div className="mx-auto max-w-4xl rounded-2xl bg-white/10 p-2 ring-1 ring-white/20 backdrop-blur" aria-hidden>
      <div className="rounded-xl bg-[#f4f6fb] p-4 text-left">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2"><span className="h-5 w-5 rounded-md bg-teal-700" /><span className="text-xs font-bold text-teal-800">Your company</span></div>
          <span className="rounded-md bg-yellow-400 px-2 py-1 text-[10px] font-semibold text-slate-900">+ Weekly sales</span>
        </div>
        <div className="hero-navy mb-3 rounded-xl p-3 text-[11px] text-white">All results are up to date. The plan for next week is ready.</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {box("Demand forecast", "bg-teal-100")}
          {box("Hotspots", "bg-rose-100")}
          {box("Distribution", "bg-amber-100")}
          {box("Weekly routes", "bg-violet-100")}
        </div>
      </div>
    </div>
  );
}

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
      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-700 text-white"><Icon name="chart" /></span>
            <span className="leading-tight"><span className="block text-lg font-bold tracking-tight text-teal-800">Sylhet SmartSales</span><span className="hidden text-[11px] text-slate-500 sm:block">sales planning for Sylhet Division</span></span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Home">
            {[["#features", "What it does"], ["#how", "How it works"], ["#trust", "Why trust it"]].map(([h, l]) => (
              <a key={h} href={h} className="rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:text-teal-700">{l}</a>
            ))}
          </nav>
          <Link href={go} className="shrink-0 rounded-md bg-yellow-400 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-yellow-300" data-testid="header-signin">{goLabel}</Link>
        </div>
      </header>

      <section className="hero-navy px-4 pb-16 pt-16 text-center text-white sm:px-6 sm:pt-24">
        <p className="text-sm font-medium uppercase tracking-[0.2em] text-blue-200">For cosmetics and personal-care companies</p>
        <h1 className="mx-auto mt-4 max-w-4xl text-4xl font-normal leading-tight tracking-tight sm:text-6xl">
          Plan where, what and how much to sell across <span className="text-gradient font-bold">Sylhet Division</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-blue-100/90">
          Upload your shops, products and sales. Get an 8-week forecast, the best places for every product, the cheapest way to deliver, fair targets and weekly routes, each explained in plain words.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href={go} className="rounded-lg bg-white px-6 py-3 text-base font-semibold text-teal-900 shadow-lg shadow-blue-950/30 ring-2 ring-cyan-300/70 hover:bg-blue-50">{home ? "Open my workspace" : "Sign in to your workspace"}</Link>
          <a href="#features" className="rounded-lg px-6 py-3 text-base font-medium text-white ring-1 ring-white/40 hover:bg-white/10">See what it does</a>
        </div>
        <div className="mt-14"><Preview /></div>
      </section>

      <section className="border-b border-slate-100 bg-white">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-10 sm:px-6 lg:grid-cols-4">
          {FACTS.map((f) => (
            <div key={f.l} className="text-center">
              <div className="text-4xl font-extrabold tracking-tight text-teal-700">{f.v}</div>
              <div className="mt-1 text-sm text-slate-600">{f.l}</div>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="scroll-mt-20 bg-[#f4f6fb] px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl font-normal tracking-tight text-teal-900 sm:text-4xl">One place for every <b className="font-extrabold text-teal-700">sales planning</b> decision</h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">Six analyses work together: the forecast feeds hotspots, distribution, targets and shop stock; targets feed the weekly routes.</p>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-lg">
                <span className="grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br from-teal-600 to-violet-500 text-white shadow-md shadow-blue-900/20"><Icon name={f.icon} className="h-6 w-6" /></span>
                <h3 className="mt-4 text-lg font-bold text-slate-900">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="scroll-mt-20 bg-white px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl font-normal tracking-tight text-teal-900 sm:text-4xl">From three files to a <b className="font-extrabold text-teal-700">weekly plan</b></h2>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.n} className="rounded-2xl border border-slate-200 p-6">
                <span className="bg-gradient-to-r from-teal-700 to-violet-600 bg-clip-text text-5xl font-extrabold text-transparent">{s.n}</span>
                <h3 className="mt-2 text-lg font-bold text-slate-900">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="trust" className="scroll-mt-20 bg-[#f4f6fb] px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl font-normal tracking-tight text-teal-900 sm:text-4xl">Built to be <b className="font-extrabold text-teal-700">checked, not just believed</b></h2>
          <div className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {TRUST.map((t) => (
              <div key={t.title} className="flex gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-teal-700 shadow-sm ring-1 ring-slate-200"><Icon name={t.icon} className="h-5 w-5" /></span>
                <div><h3 className="font-bold text-slate-900">{t.title}</h3><p className="mt-1 text-sm leading-relaxed text-slate-600">{t.text}</p></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="hero-navy px-4 py-16 text-center text-white sm:px-6">
        <h2 className="text-3xl font-normal tracking-tight sm:text-4xl">Ready to plan <span className="text-gradient font-bold">next week</span>?</h2>
        <p className="mx-auto mt-3 max-w-xl text-blue-100/90">Sign in with the account your administrator gave you. New company? Ask your administrator to create a workspace.</p>
        <Link href={go} className="mt-8 inline-block rounded-lg bg-yellow-400 px-6 py-3 font-semibold text-slate-900 hover:bg-yellow-300">{goLabel}</Link>
      </section>

      <footer className="bg-[#020a3f] px-4 py-10 text-sm text-blue-100/80 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-white"><span className="grid h-8 w-8 place-items-center rounded-lg bg-white/15"><Icon name="chart" className="h-4 w-4" /></span><b>Sylhet SmartSales</b></div>
            <p className="mt-3 max-w-sm text-xs">Sales planning for Sylhet Division. Maps © OpenStreetMap contributors.</p>
          </div>
          <div className="flex gap-10">
            <div><div className="mb-2 font-semibold text-white">Product</div><a className="block hover:text-white" href="#features">What it does</a><a className="block hover:text-white" href="#how">How it works</a></div>
            <div><div className="mb-2 font-semibold text-white">Account</div><Link className="block hover:text-white" href="/signin">Sign in</Link><a className="block hover:text-white" href="#trust">Data and privacy</a></div>
          </div>
        </div>
      </footer>
    </div>
  );
}
