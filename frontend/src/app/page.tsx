"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { session } from "@/lib/api";
import { homeFor } from "@/lib/nav";
import { Icon, type IconName } from "@/components/Icon";
import { IsoCube, IsoScene, type SceneName } from "@/components/Iso";

// The journey arc: what happens to a company's data, left to right. The last stage is what the user gets.
const JOURNEY: { scene: SceneName; chip: string; title: string; lift: number }[] = [
  { scene: "upload", chip: "Step 1", title: "Your sales data", lift: 76 },
  { scene: "forecast", chip: "Step 2", title: "8-week forecast", lift: 28 },
  { scene: "hotspots", chip: "Step 3", title: "Hotspots", lift: 0 },
  { scene: "distribution", chip: "Step 4", title: "Cheapest delivery", lift: 28 },
  { scene: "routes", chip: "Every week", title: "Targets & routes", lift: 76 },
];

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "chart", title: "Demand forecast", text: "Units and value for the next 8 weeks for every product and area, with a likely range and the main reasons." },
  { icon: "fire", title: "Hotspots", text: "Where each product should sell best, down to union and ward, and the places where you are missing sales." },
  { icon: "truck", title: "Distribution network", text: "Which few places get a warehouse, rent or build, and the cheapest way from the factory to every upazila." },
  { icon: "users", title: "Targets and salesmen", text: "A fair monthly target for every shop, how many salesmen you need, and balanced territories." },
  { icon: "route", title: "Weekly routes", text: "Each salesman's week: which areas on which day, in the best order, in normal season and monsoon." },
  { icon: "box", title: "Shop stock and range", text: "How much each shop should keep, what will run out and when, and which products to add or drop." },
];

const FACTS = [
  { v: 3, s: "", l: "CSV files to start" },
  { v: 6, s: "", l: "analyses from one click" },
  { v: 8, s: " weeks", l: "forecast, with a likely range" },
  { v: 4, s: "", l: "districts, down to every ward" },
  { v: 7, s: " days", l: "between plan updates" },
];

const STEPS = [
  { n: "1", title: "Upload three files", text: "Products, shops and weekly sales as CSV. Each file is checked and you see a quality report before anything is saved." },
  { n: "2", title: "Run the analysis", text: "One click runs all six analyses on your own data, usually in one to four minutes." },
  { n: "3", title: "Act, then update", text: "Use the plans in the field. Every 7 days send the new sales, stock and shops; every result refreshes." },
];

const TRUST: { icon: IconName; title: string; text: string }[] = [
  { icon: "info", title: "A source on every number", text: "Each figure carries a badge: real, estimated, quote needed. Tap it to see where it comes from." },
  { icon: "building", title: "Private per company", text: "Data is separated by company. Admins manage accounts, not your analysis." },
  { icon: "check", title: "Plain words first", text: "Every page opens with an 'In short' answer, then the detail and the method." },
  { icon: "route", title: "Built for Sylhet roads", text: "Road distances, haor areas and monsoon flooding are part of every plan." },
  { icon: "upload", title: "Learns every week", text: "Each update with real sales makes the next forecast more accurate." },
  { icon: "database", title: "Open-licence methods", text: "LightGBM forecasts, HiGHS and OR-Tools optimisers, public maps and census data." },
];

// Data and methods the app is really built on (see the About the data page): shown as a moving strip.
const BUILT_ON = ["OpenStreetMap roads", "BBS Census 2022", "HDX boundaries", "Meta population density", "Uber H3 cells", "LightGBM", "HiGHS optimiser", "Google OR-Tools", "Bangladesh holidays & festivals", "Monsoon and haor flooding"];

/** Elements with data-reveal rise into place in 3D when they scroll into view. */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>("[data-reveal]");
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.15 });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

/** Card follows the pointer in 3D. */
const tilt = {
  onMouseMove: (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - 0.5) * 14}deg`);
    e.currentTarget.style.setProperty("--rx", `${-((e.clientY - r.top) / r.height - 0.5) * 14}deg`);
  },
  onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
    e.currentTarget.style.setProperty("--rx", "0deg");
    e.currentTarget.style.setProperty("--ry", "0deg");
  },
};

/** Counts up from 0 once it is on screen. */
function Count({ to, suffix }: { to: number; suffix: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(to);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setV(0);
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => { const k = Math.min(1, (t - t0) / 1200); setV(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, [to]);
  return <span ref={ref}>{v}{suffix}</span>;
}

/** Small app screens, drawn in HTML/SVG, shown tilted in 3D. */
function Screen({ title, flip = false, children }: { title: string; flip?: boolean; children: React.ReactNode }) {
  return (
    <div className={`screen-3d ${flip ? "flip" : ""} rounded-2xl bg-white p-2 shadow-[0_40px_80px_-30px_rgba(30,41,120,0.45)] ring-1 ring-indigo-100`} aria-hidden>
      <div className="flex items-center gap-1.5 px-2 pb-2 pt-1"><span className="h-2.5 w-2.5 rounded-full bg-rose-300" /><span className="h-2.5 w-2.5 rounded-full bg-amber-300" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-300" /><span className="ml-2 text-[11px] font-medium text-slate-500">{title}</span></div>
      <div className="rounded-xl bg-[#f5f7ff] p-4">{children}</div>
    </div>
  );
}

function ForecastScreen() {
  const past = [42, 48, 45, 52, 58, 55, 61, 66];
  const next = [70, 74, 79, 76];
  return (
    <Screen title="Demand forecast · Powder 100 g">
      <div className="mb-3 flex gap-2"><span className="rounded-md bg-white px-2 py-1 text-[10px] font-medium shadow-sm">Next 8 weeks: <b className="text-indigo-700">+18%</b></span><span className="rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-700">Eid uplift included</span></div>
      <div className="flex h-36 items-end gap-1.5">
        {past.map((h, i) => <div key={i} className="flex-1 rounded-t bg-indigo-200" style={{ height: `${h}%` }} />)}
        {next.map((h, i) => <div key={`n${i}`} className="relative flex-1 rounded-t bg-gradient-to-t from-indigo-600 to-sky-400" style={{ height: `${h}%` }}><div className="absolute -top-2 left-0 right-0 h-3 rounded bg-sky-200/70" /></div>)}
      </div>
      <div className="mt-2 flex justify-between text-[9px] text-slate-400"><span>past sales</span><span>forecast with likely range</span></div>
    </Screen>
  );
}

function HotspotScreen() {
  const heat = [1, 2, 1, 0, 2, 3, 2, 1, 1, 3, 4, 2, 0, 2, 3, 1, 1, 1, 2, 0];
  const col = ["bg-amber-50", "bg-amber-200", "bg-orange-300", "bg-orange-500", "bg-rose-600"];
  return (
    <Screen title="Hotspots · Sylhet Division" flip>
      <div className="grid grid-cols-5 gap-1.5">
        {heat.map((h, i) => <div key={i} className={`h-9 rounded-md ${col[h]} ${h === 4 ? "ring-2 ring-rose-700 ring-offset-1" : ""}`} />)}
      </div>
      <div className="mt-3 rounded-lg bg-white p-2 text-[10px] shadow-sm"><b>Best place:</b> Zindabazar ward · high student population, no shop selling it yet</div>
    </Screen>
  );
}

function RouteScreen() {
  const stops: [number, number][] = [[20, 110], [60, 70], [110, 92], [150, 40], [200, 66], [240, 24]];
  const d = `M${stops.map((p) => p.join(",")).join(" L")}`;
  return (
    <Screen title="Route planner · Salesman A-01, day 2">
      <svg viewBox="0 0 260 130" className="h-36 w-full">
        <path d={d} fill="none" stroke="#cbd5e1" strokeWidth="3" strokeDasharray="5 5" transform="translate(0,8)" />
        <path d={d} fill="none" stroke="#4f46e5" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        {stops.map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r={i === 0 ? 7 : 5.5} fill={i === 0 ? "#111827" : "#4f46e5"} stroke="#fff" strokeWidth="2" /><text x={x + 9} y={y + 4} fontSize="9" fill="#475569">{i === 0 ? "base" : i}</text></g>)}
      </svg>
      <div className="mt-1 flex gap-2 text-[10px]"><span className="rounded-md bg-white px-2 py-1 shadow-sm"><b>38 km</b> instead of 52</span><span className="rounded-md bg-white px-2 py-1 shadow-sm">14 shops in 7.5 h</span></div>
    </Screen>
  );
}

const SHOWCASE: { k: string; title: [string, string]; text: string; points: string[]; screen: React.ReactNode }[] = [
  { k: "f", title: ["Know what will sell, ", "week by week"], text: "A forecast for every product in every area, with the likely range and the reasons: festivals, weather, school terms and your own trend.", points: ["Pick one product and every page follows it", "Accuracy checked on past weeks", "Gets better with each update"], screen: <ForecastScreen /> },
  { k: "h", title: ["Find the places ", "you are missing"], text: "Potential from population, age, income, students and weather, checked against your sales, so you see where to open next.", points: ["Down to union and ward", "Top hotspots and top opportunities", "Best pack mix for each place"], screen: <HotspotScreen /> },
  { k: "r", title: ["Send salesmen on the ", "shortest day"], text: "Fair territories, a target for every shop and each day's best visit order on real Sylhet roads, monsoon included.", points: ["Shop size A, B, C explained in plain words", "Before-and-after kilometres and cost", "Export targets to your SFA"], screen: <RouteScreen /> },
];

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

export default function Home() {
  const [home, setHome] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  useReveal();
  useEffect(() => {
    const me = session.me();
    if (session.token() && me) setHome(homeFor(me));
    const on = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const go = home ?? "/signin";
  const goLabel = home ? "Open my workspace" : "Sign in";

  return (
    <div className="bg-white text-slate-800">
      <header className={`sticky top-0 z-40 bg-white/95 backdrop-blur transition-shadow ${scrolled ? "shadow-[0_8px_30px_-12px_rgba(30,41,120,0.25)]" : ""}`}>
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-700 text-white shadow-md shadow-teal-700/30"><Icon name="chart" /></span>
            <span className="leading-tight"><span className="block text-lg font-bold tracking-tight text-teal-800">Sylhet SmartSales</span><span className="hidden text-[11px] text-slate-500 sm:block">sales planning for Sylhet Division</span></span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Home">
            {[["#journey", "How it works"], ["#features", "What it does"], ["#trust", "Why trust it"]].map(([h, l]) => (
              <a key={h} href={h} className="rounded-md px-3 py-2 text-[15px] font-semibold text-slate-800 hover:text-teal-700">{l}</a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <a href="#features" className="hidden rounded-md bg-teal-900 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 sm:inline-block">See the analyses</a>
            <Link href={go} className="shrink-0 rounded-md bg-yellow-400 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-yellow-300" data-testid="header-signin">{goLabel}</Link>
          </div>
        </div>
      </header>

      <section id="journey" className="home-hero relative scroll-mt-20 overflow-hidden px-4 pb-10 pt-14 text-center sm:px-6 sm:pt-20">
        <div className="arc-line" />
        <h1 className="relative mx-auto max-w-4xl text-4xl leading-tight tracking-tight text-teal-900 sm:text-6xl" data-reveal>
          Plan every sale in <b className="block font-extrabold text-teal-950">Sylhet Division</b>
        </h1>
        <p className="relative mx-auto mt-5 max-w-2xl text-lg text-slate-600" data-reveal style={delay(120)}>
          Upload your shops, products and sales. Get the forecast, the best places for every product, the cheapest way to deliver, fair targets and weekly routes, each explained in plain words.
        </p>
        <div className="relative mt-8 flex flex-wrap justify-center gap-3" data-reveal style={delay(220)}>
          <Link href={go} className="rounded-lg bg-yellow-400 px-6 py-3 text-base font-semibold text-slate-900 shadow-lg shadow-yellow-500/30 transition hover:-translate-y-0.5 hover:bg-yellow-300">{home ? "Open my workspace" : "Sign in to your workspace"}</Link>
          <a href="#features" className="rounded-lg bg-white px-6 py-3 text-base font-semibold text-teal-900 shadow-sm ring-1 ring-indigo-100 transition hover:-translate-y-0.5 hover:shadow-md">See what it does</a>
        </div>

        <ol className="relative mx-auto mt-14 grid max-w-7xl grid-cols-2 gap-x-2 gap-y-8 sm:grid-cols-3 lg:grid-cols-5" aria-label="From your data to a weekly plan">
          {JOURNEY.map((j, i) => {
            const hot = i === JOURNEY.length - 1;
            return (
              <li key={j.scene} className="flex flex-col items-center lg:[margin-top:var(--lift)]" style={{ "--lift": `${j.lift}px`, "--d": `${300 + i * 120}ms` } as React.CSSProperties} data-reveal>
                <span className={`rounded-full px-4 py-1.5 text-sm font-semibold shadow-sm ${hot ? "bg-blue-600 text-white shadow-blue-500/40" : "bg-white text-slate-700 ring-1 ring-indigo-50"}`}>{j.chip}</span>
                <span className={`mt-2 text-[15px] ${hot ? "font-bold text-teal-900" : "font-medium text-slate-700"}`}>{j.title}</span>
                <span className="mt-1 h-7 w-px bg-indigo-300" /><span className={`-mt-0.5 h-2 w-2 rounded-full ${hot ? "bg-blue-600" : "bg-indigo-300"}`} />
                <div className="tilt mt-1 w-full max-w-[220px]" {...tilt}>
                  <div className="float" style={{ "--f": `${i * -1.1}s` } as React.CSSProperties}><IsoScene scene={j.scene} hot={hot} className="w-full drop-shadow-[0_18px_22px_rgba(79,70,229,0.18)]" /></div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="relative z-10 -mt-2 px-4 sm:px-6">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 rounded-3xl bg-teal-950 px-6 py-10 text-white shadow-2xl shadow-indigo-900/30 sm:grid-cols-3 lg:grid-cols-5" data-reveal>
          {FACTS.map((f) => (
            <div key={f.l} className="text-center">
              <div className="text-4xl font-extrabold tracking-tight"><Count to={f.v} suffix={f.s} /></div>
              <div className="mt-1 text-sm text-blue-100/80">{f.l}</div>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="scroll-mt-20 px-4 py-24 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl tracking-tight text-teal-900 sm:text-5xl" data-reveal>One place for every <b className="font-extrabold">sales decision</b></h2>
          <p className="mx-auto mt-4 max-w-2xl text-center text-slate-600" data-reveal>Six analyses work together: the forecast feeds hotspots, distribution, targets and shop stock; targets feed the weekly routes.</p>
          <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, i) => (
              <div key={f.title} data-reveal style={delay((i % 3) * 110)}>
                <div className="tilt group h-full rounded-2xl border border-indigo-100 bg-gradient-to-b from-white to-[#f7f8ff] p-6 shadow-sm hover:shadow-[0_30px_60px_-25px_rgba(30,41,120,0.35)]" {...tilt}>
                  <span className="tilt-pop grid h-14 w-14 place-items-center rounded-2xl bg-teal-700 text-white shadow-lg shadow-teal-700/30"><Icon name={f.icon} className="h-7 w-7" /></span>
                  <h3 className="mt-5 text-lg font-bold text-slate-900">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="home-hero overflow-hidden px-4 py-24 sm:px-6">
        <div className="mx-auto max-w-6xl space-y-24">
          {SHOWCASE.map((s, i) => (
            <div key={s.k} className="grid items-center gap-12 lg:grid-cols-2" data-reveal>
              <div className={i % 2 ? "lg:order-2" : ""}>
                <h3 className="text-3xl tracking-tight text-teal-900 sm:text-4xl">{s.title[0]}<b className="font-extrabold">{s.title[1]}</b></h3>
                <p className="mt-4 text-slate-600">{s.text}</p>
                <ul className="mt-5 space-y-2">
                  {s.points.map((p) => <li key={p} className="flex items-center gap-2 text-sm font-medium text-slate-800"><span className="grid h-5 w-5 place-items-center rounded-full bg-indigo-100 text-indigo-700"><Icon name="check" className="h-3.5 w-3.5" /></span>{p}</li>)}
                </ul>
                <Link href={go} className="mt-6 inline-flex items-center gap-1 font-semibold text-indigo-700 hover:text-indigo-900">Open it in your workspace <span aria-hidden>→</span></Link>
              </div>
              <div className={i % 2 ? "lg:order-1" : ""}>{s.screen}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-indigo-50 bg-white py-10" aria-label="Built on">
        <p className="mb-6 text-center text-sm font-semibold uppercase tracking-[0.2em] text-slate-500">Built on open data and proven methods</p>
        <div className="overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]">
          <div className="marquee">
            {[...BUILT_ON, ...BUILT_ON].map((b, i) => <span key={i} className="mx-2 whitespace-nowrap rounded-full bg-[#f5f7ff] px-5 py-2.5 text-sm font-semibold text-teal-900 ring-1 ring-indigo-100" aria-hidden={i >= BUILT_ON.length}>{b}</span>)}
          </div>
        </div>
      </section>

      <section id="how" className="scroll-mt-20 px-4 py-24 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl tracking-tight text-teal-900 sm:text-5xl" data-reveal>From three files to a <b className="font-extrabold">weekly plan</b></h2>
          <div className="relative mt-14 grid gap-6 md:grid-cols-3">
            <div className="absolute left-[16%] right-[16%] top-10 hidden h-0.5 bg-teal-200 md:block" aria-hidden />
            {STEPS.map((s, i) => (
              <div key={s.n} className="relative text-center" data-reveal style={delay(i * 150)}>
                <span className="relative mx-auto grid h-20 w-20 place-items-center rounded-full bg-white text-3xl font-extrabold text-indigo-700 shadow-lg shadow-indigo-500/20 ring-4 ring-indigo-50">{s.n}</span>
                <h3 className="mt-5 text-lg font-bold text-slate-900">{s.title}</h3>
                <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-slate-600">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="trust" className="scroll-mt-20 bg-[#f5f7ff] px-4 py-24 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl tracking-tight text-teal-900 sm:text-5xl" data-reveal>Built to be <b className="font-extrabold">checked, not just believed</b></h2>
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {TRUST.map((t, i) => (
              <div key={t.title} className="flex gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-indigo-50" data-reveal style={delay((i % 3) * 100)}>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><Icon name={t.icon} className="h-5 w-5" /></span>
                <div><h3 className="font-bold text-slate-900">{t.title}</h3><p className="mt-1 text-sm leading-relaxed text-slate-600">{t.text}</p></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="hero-navy relative overflow-hidden px-4 py-20 text-center text-white sm:px-6">
        <IsoCube c="#6366f1" className="float absolute left-[8%] top-10 hidden h-20 w-20 opacity-80 sm:block" />
        <IsoCube c="#38bdf8" className="float absolute bottom-10 left-[22%] hidden h-12 w-12 opacity-70 sm:block" />
        <IsoCube c="#facc15" className="float absolute right-[10%] top-14 hidden h-16 w-16 opacity-80 sm:block" />
        <IsoCube c="#93c5fd" className="float absolute bottom-8 right-[24%] hidden h-10 w-10 opacity-70 sm:block" />
        <h2 className="relative text-3xl tracking-tight sm:text-5xl" data-reveal>Ready to plan <span className="font-bold text-yellow-300">next week</span>?</h2>
        <p className="relative mx-auto mt-4 max-w-xl text-blue-100/90" data-reveal>Sign in with the account your administrator gave you. New company? Ask your administrator to create a workspace.</p>
        <Link href={go} className="relative mt-8 inline-block rounded-lg bg-yellow-400 px-7 py-3.5 font-semibold text-slate-900 shadow-lg shadow-yellow-500/30 transition hover:-translate-y-0.5 hover:bg-yellow-300">{goLabel}</Link>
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
