"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, homeFor, session, signIn } from "@/lib/api";
import { Icon, type IconName } from "@/components/Icon";
import { inputCls } from "@/components/ui";

const FEATURES: { icon: IconName; text: string }[] = [
  { icon: "chart", text: "Demand forecast for the next 8 weeks, with a likely range" },
  { icon: "fire", text: "Where each product sells best, down to union and ward" },
  { icon: "truck", text: "Where to keep warehouses and the cheapest way to each upazila" },
  { icon: "users", text: "Shop targets, salesman headcount and territories" },
  { icon: "route", text: "Weekly route plans: which areas each salesman visits, day by day" },
];

export default function SignIn() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const me = session.me();
    if (session.token() && me) router.replace(homeFor(me));
  }, [router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ access_token: string }>("/auth/login", { method: "POST", json: { email: email.trim(), password } });
      router.replace(homeFor(await signIn(r.access_token)));
    } catch (x) {
      setError((x as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden hero-navy p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15"><Icon name="chart" className="h-6 w-6" /></span>
          <span className="text-lg font-semibold">Sylhet SmartSales</span>
        </div>
        <div className="max-w-lg">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">Plan where, what and how much to sell across <span className="text-gradient font-bold">Sylhet Division</span>.</h1>
          <p className="mt-4 text-blue-100/90">Upload your shops, products and sales as CSV files. The app does the rest and explains every result in plain words.</p>
          <ul className="mt-8 space-y-3">
            {FEATURES.map((f) => (
              <li key={f.text} className="flex items-center gap-3 text-[15px]">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/15"><Icon name={f.icon} className="h-4.5 w-4.5" /></span>
                {f.text}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-blue-100/80">Each company sees only its own data.</p>
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10" aria-hidden />
        <div className="pointer-events-none absolute -bottom-32 right-24 h-72 w-72 rounded-full bg-emerald-300/20" aria-hidden />
      </section>

      <section className="flex items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-teal-700 text-white"><Icon name="chart" /></span>
            <span className="text-lg font-semibold text-slate-900">Sylhet SmartSales</span>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-600">Administrators go to the admin console; company users go to their company dashboard.</p>
          <form onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Email</span>
              <input className={`${inputCls} py-2`} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Password</span>
              <span className="relative block">
                <input className={`${inputCls} py-2 pr-10`} type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" onClick={() => setShow(!show)} className="absolute inset-y-0 right-0 grid w-10 place-items-center text-slate-500 hover:text-slate-800" aria-label={show ? "Hide password" : "Show password"}>
                  <Icon name="eye" className="h-4.5 w-4.5" />
                </button>
              </span>
            </label>
            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</p>}
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 disabled:opacity-60">
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <p className="mt-4 text-center text-xs text-slate-500">Forgot your password or need an account? Ask your administrator.</p>
        </div>
      </section>
    </main>
  );
}
