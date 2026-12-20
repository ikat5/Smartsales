"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, session, signIn } from "@/lib/api";
import { homeFor } from "@/lib/nav";
import { classifyLogin, EMPTY_PASSWORD, HINT, loginError, type LoginField } from "@/lib/login";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";

// 16 px text and 48 px height at every width: iOS does not zoom on focus and a thumb hits it.
const INPUT = "w-full min-w-0 h-12 rounded-lg border bg-white px-3 text-base text-slate-900 shadow-xs focus:outline-none focus:ring-2";
const OK = "border-slate-300 focus:border-brand-600 focus:ring-brand-600/25";
const BAD = "border-problem-700 focus:border-problem-700 focus:ring-problem-700/25";

const EyeOff = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10.7 5.1A9.6 9.6 0 0 1 12 5c6 0 9.5 7 9.5 7a15 15 0 0 1-2.6 3.4M6.6 6.6A15 15 0 0 0 2.5 12s3.5 7 9.5 7a9.4 9.4 0 0 0 4.4-1.1" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />
  </svg>
);

function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-sm text-problem-700">
      <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export default function SignInPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: LoginField; message: string } | null>(null);
  const idRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const me = session.me();
    if (session.token() && me) router.replace(homeFor(me));
  }, [router]);

  function fail(e: { field: LoginField; message: string }) {
    setError(e);
    (e.field === "identifier" ? idRef : pwRef).current?.focus();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const who = classifyLogin(identifier);
    if (!who.ok) return fail({ field: "identifier", message: who.message });
    if (!password) return fail({ field: "password", message: EMPTY_PASSWORD });
    setBusy(true);
    try {
      const r = await api<{ access_token: string }>("/auth/login", { method: "POST", json: { identifier: who.value, password } });
      router.replace(homeFor(await signIn(r.access_token)));
    } catch (x) {
      setBusy(false);
      if (x instanceof ApiError && x.status === 401) setPassword("");
      fail(loginError(x instanceof ApiError ? x.status : null));
    }
  }

  const idErr = error?.field === "identifier" ? error.message : null;
  const pwErr = error?.field === "password" ? error.message : null;

  return (
    <main className="hero-navy flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-lg text-white focus-visible:outline-white">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-brand-800"><Icon name="chart" /></span>
          <span className="text-lg font-bold tracking-tight">Sylhet SmartSales</span>
        </Link>
        <Link href="/" className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-blue-100 transition-colors duration-150 hover:text-white focus-visible:outline-white"><Icon name="back" className="h-4 w-4" /> Home</Link>
      </header>
      <section className="flex flex-1 items-center justify-center px-4 pb-16 pt-6">
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-overlay sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h1>
          <p className="mt-1 text-sm text-pretty text-slate-600">Each role opens its own workspace.</p>
          <form method="post" onSubmit={submit} noValidate className="mt-6 space-y-4">
            <div>
              <label htmlFor="login-id" className="mb-1 block text-sm font-medium text-slate-700">Email or mobile number</label>
              <input
                id="login-id" ref={idRef} name="username" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required
                value={identifier} onChange={(e) => { setIdentifier(e.target.value); if (error) setError(null); }}
                aria-invalid={idErr ? true : undefined} aria-describedby={idErr ? "login-id-err" : "login-id-hint"}
                className={`${INPUT} ${idErr ? BAD : OK}`}
              />
              {idErr ? <FieldError id="login-id-err">{idErr}</FieldError> : <p id="login-id-hint" className="mt-1.5 text-sm text-pretty text-slate-600">{HINT}</p>}
            </div>
            <div>
              <label htmlFor="login-pw" className="mb-1 block text-sm font-medium text-slate-700">Password</label>
              <div className="relative">
                <input
                  id="login-pw" ref={pwRef} name="password" type={show ? "text" : "password"} autoComplete="current-password" required
                  value={password} onChange={(e) => { setPassword(e.target.value); if (pwErr) setError(null); }}
                  aria-invalid={pwErr ? true : undefined} aria-describedby={pwErr ? "login-pw-err" : undefined}
                  className={`${INPUT} pr-12 ${pwErr ? BAD : OK}`}
                />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-lg text-slate-600 transition-colors duration-150 hover:text-slate-900 focus-visible:-outline-offset-2">
                  {show ? <EyeOff /> : <Icon name="eye" className="h-5 w-5" />}
                </button>
              </div>
              {pwErr && <FieldError id="login-pw-err">{pwErr}</FieldError>}
            </div>
            <div className="[&>button]:w-full">
              <Button type="submit" size="lg" loading={busy}>
                {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white motion-reduce:hidden" aria-hidden="true" />}
                {busy ? "Signing in…" : "Sign in"}
              </Button>
            </div>
          </form>
          <p className="mt-4 text-center text-sm text-pretty text-slate-600">Forgot your password or need an account? Ask your administrator.</p>
        </div>
      </section>
    </main>
  );
}
