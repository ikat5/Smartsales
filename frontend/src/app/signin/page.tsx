"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, session, signIn } from "@/lib/api";
import { homeFor } from "@/lib/nav";
import { classifyLogin, EMPTY_PASSWORD, HINT, loginError, type LoginField } from "@/lib/login";
import Link from "next/link";
import { instrument } from "@/app/fonts";
import { Icon } from "@/components/Icon";
import { ThemeToggle } from "@/components/ThemeToggle";
import { DotGrid } from "@/components/fx/dot-grid";
import { Ruler } from "@/components/fx/ruler";
import { GateMark, Wordmark } from "@/components/kit/gate-mark";
import { Button, Field, inputCls } from "@/components/ui";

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
    <main className={`relative isolate min-h-dvh overflow-x-clip bg-canvas ${instrument.variable}`}>
      <DotGrid />
      <Ruler />
      <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-lg text-ink">
          <GateMark className="h-7 w-7 shrink-0" />
          <Wordmark />
        </Link>
        <ThemeToggle size="lg" />
      </header>
      <section className="mx-auto max-w-[440px] px-4 pb-16 pt-16 text-center sm:pt-24">
        <h1 className="font-display text-[38px] leading-[42px] font-extrabold tracking-[-0.03em] text-ink sm:text-[60px] sm:leading-[64px]">
          Open the <em className="font-serif font-normal italic tracking-[-0.01em]">gate</em>.
        </h1>
        <p className="mt-3 text-[16px] leading-6 text-ink-2">Sign in to plan, sell and deliver across Sylhet Division.</p>
        <div className="mt-8 rounded-2xl border border-hairline bg-raised p-6 text-left shadow-[var(--shadow-raised)]">
          <form method="post" onSubmit={submit} noValidate className="space-y-4">
            <div>
              <Field label="Email or mobile number">
                <input
                  id="login-id" ref={idRef} name="username" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required
                  value={identifier} onChange={(e) => { setIdentifier(e.target.value); if (error) setError(null); }}
                  aria-invalid={idErr ? true : undefined} aria-describedby={idErr ? "login-id-err" : "login-id-hint"}
                  className={`${inputCls} h-12 text-base ${idErr ? BAD : ""}`}
                />
              </Field>
              {idErr ? <FieldError id="login-id-err">{idErr}</FieldError> : <p id="login-id-hint" className="mt-1.5 text-sm text-pretty text-ink-2">{HINT}</p>}
            </div>
            <div>
              <label htmlFor="login-pw" className="mb-1 block text-sm font-medium text-ink-2">Password</label>
              <div className="relative">
                <input
                  id="login-pw" ref={pwRef} name="password" type={show ? "text" : "password"} autoComplete="current-password" required
                  value={password} onChange={(e) => { setPassword(e.target.value); if (pwErr) setError(null); }}
                  aria-invalid={pwErr ? true : undefined} aria-describedby={pwErr ? "login-pw-err" : undefined}
                  className={`${inputCls} h-12 pr-12 text-base ${pwErr ? BAD : ""}`}
                />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-lg text-ink-2 transition-colors duration-150 hover:text-ink focus-visible:-outline-offset-2">
                  {show ? <EyeOff /> : <Icon name="eye" className="h-5 w-5" />}
                </button>
              </div>
              {pwErr && <FieldError id="login-pw-err">{pwErr}</FieldError>}
            </div>
            <div className="[&>button]:w-full">
              <Button type="submit" size="lg" loading={busy}>
                {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current/40 border-t-current motion-reduce:hidden" aria-hidden="true" />}
                {busy ? "Signing in…" : "Sign in"}
              </Button>
            </div>
          </form>
          <p className="mt-4 text-center text-sm text-pretty text-ink-2">
            Shop owner? <Link href="/join" className="inline-flex min-h-11 items-center text-ink underline underline-offset-4">Join as a shop / দোকান নিবন্ধন</Link>
          </p>
          <p className="text-center text-sm text-pretty text-ink-2">Forgot your password or need an account? Ask your administrator.</p>
        </div>
        <p className="mt-6 text-center">
          <Link href="/" className="inline-flex min-h-11 items-center text-sm text-ink-2 underline underline-offset-4 transition-colors duration-150 hover:text-ink">
            Back to home
          </Link>
        </p>
      </section>
    </main>
  );
}
