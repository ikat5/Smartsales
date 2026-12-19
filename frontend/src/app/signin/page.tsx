"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, session, signIn } from "@/lib/api";
import { homeFor } from "@/lib/nav";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { inputCls } from "@/components/ui";

export default function SignInPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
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
      const r = await api<{ access_token: string }>("/auth/login", { method: "POST", json: { identifier: identifier.trim(), password } });
      router.replace(homeFor(await signIn(r.access_token)));
    } catch (x) {
      setError((x as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="hero-navy flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 py-5 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 text-white">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15"><Icon name="chart" /></span>
          <span className="text-lg font-bold tracking-tight">Sylhet SmartSales</span>
        </Link>
        <Link href="/" className="inline-flex items-center gap-1 text-sm text-blue-100 hover:text-white"><Icon name="back" className="h-4 w-4" /> Home</Link>
      </header>
      <section className="flex flex-1 items-center justify-center px-4 pb-16 pt-6">
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl shadow-blue-950/40 sm:p-8">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-600">Sign in with your email or mobile number. Each role opens its own workspace.</p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Email or mobile number</span>
              <input className={`${inputCls} py-2`} type="text" autoComplete="username" placeholder="name@company.com or 01712345678" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required autoFocus />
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
