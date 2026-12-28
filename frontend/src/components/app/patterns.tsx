"use client";
// The nine patterns every screen of the salesman, dealer and shop owner apps is built from (design/screens/00-design-patterns.png).
// Colours and sizes live in app/app.css; a screen never writes them itself (src/lib/appLook.test.ts checks).
import Link from "next/link";
import { useEffect, useState } from "react";
import { photoUrl } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { digits, money, parseQty, stepQty } from "@/lib/order";
import { initials } from "@/lib/supply";
import { ringTone, type RingTone } from "@/lib/appLook";
import { Glyph, type GlyphName } from "./Glyph";

/** Back arrow, title, and one thing on the right. */
export function AppBar({ title, sub, back, right }: { title: React.ReactNode; sub?: React.ReactNode; back?: string | (() => void); right?: React.ReactNode }) {
  const { t } = useLang();
  const arrow = <Glyph name="back" size={26} />;
  return (
    <div className="flex min-h-[60px] items-center gap-1 px-2 py-2">
      {typeof back === "string" ? <Link href={back} aria-label={t("goBack")} className="ap-round" data-testid="back">{arrow}</Link>
        : back ? <button type="button" onClick={back} aria-label={t("goBack")} className="ap-round" data-testid="back">{arrow}</button> : <span className="w-3" />}
      <div className="min-w-0 flex-1"><h1 className="ap-heading truncate">{title}</h1>{sub && <div className="ap-detail truncate">{sub}</div>}</div>
      {right}
    </div>
  );
}

/** One filled main button per screen; `kind` soft, plain and bad are for the ways beside it. */
export function Btn({ children, icon, kind, big, href, onClick, disabled, loading, testId, type = "button" }: { children: React.ReactNode; icon?: GlyphName; kind?: "soft" | "sun" | "bad" | "plain"; big?: boolean; href?: string; onClick?: () => void; disabled?: boolean; loading?: boolean; testId?: string; type?: "button" | "submit" }) {
  const p = { className: "ap-btn", "data-kind": kind, "data-size": big ? "xl" : undefined, "data-testid": testId };
  const inside = <>{icon && <Glyph name={icon} />}<span className="min-w-0 truncate">{children}</span></>;
  if (href && !disabled) return <Link href={href} {...p}>{inside}</Link>;
  return <button type={type} onClick={onClick} disabled={disabled || loading} aria-busy={loading || undefined} {...p}>{inside}</button>;
}

/** The main button stays in view above the bottom menu; `alone` on a screen without the menu. */
export const Foot = ({ children, alone }: { children: React.ReactNode; alone?: boolean }) => <div className="ap-foot" style={alone ? { bottom: "env(safe-area-inset-bottom)" } : undefined} data-testid="bottom-bar">{children}</div>;

/** A real photo, or the first letter when there is none. `path` is a picture of our server that needs the sign-in. */
export function Photo({ name, path, size = 56 }: { name: string; path?: string | null; size?: number }) {
  const src = usePicture(path);
  const box = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  // eslint-disable-next-line @next/next/no-img-element -- a blob address, nothing for the image service to do
  if (src) return <img src={src} alt="" className="ap-photo" style={box} />;
  return <span aria-hidden className="ap-photo" style={box}>{[...name.trim()][0] ?? "?"}</span>;
}

/** The picture from the server, or null while it loads and when there is none. */
export function usePicture(path?: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return setSrc(null);
    let url: string | null = null, dead = false;
    photoUrl(path).then((u) => { if (dead) URL.revokeObjectURL(u); else setSrc((url = u)); }, () => undefined); // the letter stays
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [path]);
  return src;
}

/** A page with a photo on top and its content on a sheet; without a photo, a plain page with the back arrow. */
export function SheetPhoto({ path, back, children }: { path?: string | null; back: string; children: React.ReactNode }) {
  const { t } = useLang();
  const src = usePicture(path);
  const arrow = <Link href={back} aria-label={t("goBack")} className={`ap-round ${path ? "ap-float" : ""}`} data-testid="back"><Glyph name="back" size={26} /></Link>;
  if (!path) return <div><div className="px-2 pt-2">{arrow}</div><div className="ap-screen !pt-0">{children}</div></div>;
  return (
    <div>
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element -- a blob address, nothing for the image service to do */}
        {src ? <img src={src} alt="" className="ap-photo-top" /> : <div className="ap-photo-top" />}
        <div className="absolute left-3 top-3">{arrow}</div>
      </div>
      <div className="ap-sheet"><div className="ap-screen !p-0 !pb-44">{children}</div></div>
    </div>
  );
}

/** Photo, name, one short fact, one thing on the right. No box around it and no line under it. */
export function PhotoRow({ name, fact, strong, photo, lead, right, onClick, href, testId }: { name: React.ReactNode; fact?: React.ReactNode; strong?: React.ReactNode; photo?: { name: string; path?: string | null; size?: number }; lead?: React.ReactNode; right?: React.ReactNode; onClick?: () => void; href?: string; testId?: string }) {
  const inside = (
    <>
      {lead ?? (photo && <Photo {...photo} />)}
      <span className="min-w-0 flex-1"><span className="ap-name block break-words">{name}</span>{fact && <span className="ap-detail block break-words">{fact}</span>}{strong && <span className="ap-name block tabular-nums">{strong}</span>}</span>
      {right}
    </>
  );
  const cls = "flex min-h-[62px] w-full items-center gap-3.5 py-2 text-left";
  return href ? <Link href={href} className={cls} data-testid={testId}>{inside}</Link> : onClick ? <button type="button" onClick={onClick} className={cls} data-testid={testId}>{inside}</button> : <div className={cls} data-testid={testId}>{inside}</div>;
}

/** The one number people open the app for. */
export function FigureHead({ label, value, note, children }: { label: React.ReactNode; value: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode }) {
  return <div className="ap-head"><div className="mx-auto max-w-[600px]"><div className="ap-text opacity-85">{label}</div><div className="ap-figure" data-testid="figure">{value}</div>{note && <div className="ap-text">{note}</div>}{children}</div></div>;
}

/** Yellow after one missed day, red from the second. */
export function MovedTag({ days, tone }: { days: number; tone?: "wait" }) {
  const { t, lang } = useLang();
  if (days < 1) return null;
  return <span className="ap-tag" data-tone={tone ?? (days > 1 ? "bad" : "wait")} data-testid="moved"><Glyph name={days > 1 ? "waiting" : "moved"} size={14} />{days > 1 ? digits(t("movedDays", { n: days }), lang) : t("movedYesterday")}</span>;
}
export function StopDot({ n, state }: { n: number; state: "done" | "now" | "moved" | "left" }) {
  const { lang } = useLang();
  return <span className="ap-dot" data-tone={state}>{state === "done" ? <Glyph name="check" size={16} /> : digits(String(n), lang)}</span>;
}

/** Stays at the bottom while goods are added. */
export function TotalBar({ count, total, action, onClick, disabled, testId }: { count: React.ReactNode; total: string; action: string; onClick: () => void; disabled?: boolean; testId?: string }) {
  return <div className="ap-total"><div className="min-w-0"><div className="text-sm opacity-85">{count}</div><b className="ap-heading block truncate" data-testid="total">{total}</b></div><button type="button" onClick={onClick} disabled={disabled} data-testid={testId}>{action}</button></div>;
}

/** One question, one tap. */
export function Question<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className="ap-answer" data-testid={`answer-${o.value}`} onClick={() => onChange(o.value)}>{o.label}<i>{o.value === value && <Glyph name="check" size={14} />}</i></button>)}
    </div>
  );
}

const TONE: Record<RingTone, string> = { good: "var(--green-700)", wait: "var(--ring-wait)", bad: "var(--bad)" };
/** How far a person or a day has come. */
export function Ring({ done, all, tone, size = 46, children, color, track = "var(--navy-100)" }: { done: number; all: number; tone?: RingTone; size?: number; children?: React.ReactNode; color?: string; track?: string }) {
  const share = all > 0 ? Math.min(100, (100 * done) / all) : 0;
  return (
    <span className="relative inline-grid shrink-0 place-items-center font-bold" style={{ width: size, height: size }}>
      <svg viewBox="0 0 46 46" className="ap-ring absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="23" cy="23" r="21" style={{ stroke: track }} />
        <circle cx="23" cy="23" r="21" pathLength={100} className="run" strokeDasharray={`${Math.max(share, 0.5)} 100`} style={{ stroke: color ?? TONE[tone ?? ringTone(done, all)] }} />
      </svg>
      <span className="relative text-sm">{children}</span>
    </span>
  );
}
export const PersonRing = ({ name, done, all, tone }: { name: string; done: number; all: number; tone?: RingTone }) => <Ring done={done} all={all} tone={tone}>{initials(name)}</Ring>;

/** Yellow block, the problem in one line, two ways out. At most one on a screen. */
export function AnswerNeeded({ name, problem, first, second, busy, path }: { path?: string | null; name: string; problem: string; first: { label: string; onClick: () => void }; second?: { label: string; onClick: () => void }; busy?: boolean }) {
  return (
    <section className="ap-need" data-testid="answer-needed">
      <PhotoRow name={name} fact={problem} photo={{ name, path }} />
      <div className="ap-need-go"><button type="button" onClick={first.onClick} disabled={busy} data-testid="need-first">{first.label}</button>{second && <button type="button" onClick={second.onClick} disabled={busy} data-testid="need-second">{second.label}</button>}</div>
    </section>
  );
}

/** Work without internet: it is safe, and what happens next. Never a window that blocks work. */
export function SyncLine({ waiting, refused, onFix }: { waiting: number; refused: number; onFix?: () => void }) {
  const { t, lang } = useLang();
  if (refused) return <button type="button" className="ap-sync" data-tone="bad" onClick={onFix} data-testid="sync-line"><Glyph name="alert" />{digits(t("syncRefused", { n: refused }), lang)}</button>;
  return <div className="ap-sync" data-tone={waiting ? "wait" : "good"} role="status" data-testid="sync-line"><Glyph name={waiting ? "mobile" : "cloudOk"} />{waiting ? digits(t("syncWaits", { n: waiting }), lang) : t("syncAll")}</div>;
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="ap-switch" onClick={() => onChange(!on)}><i /></button>;
}

/** A plus until something is chosen, then − number +. `first`: the pieces the first tap puts in. The number can be typed, Bangla digits too. */
export function Stepper({ product, qty, onChange, dark, first = 1 }: { product: string; qty: number; onChange: (n: number) => void; dark?: boolean; first?: number }) {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false); // typed empty: the field must not vanish under the finger
  if (!qty && !open) return <button type="button" className="ap-add" aria-label={t("qtyMore", { product })} data-testid="qty-more" onClick={() => onChange(first)}><Glyph name="plus" /></button>;
  return (
    <span className="ap-step" data-dark={dark || undefined}>
      <button type="button" aria-label={t("qtyLess", { product })} data-testid="qty-less" onClick={() => onChange(stepQty(qty, -1))}><Glyph name="minus" size={20} /></button>
      <input type="text" inputMode="numeric" autoComplete="off" aria-label={`${product}: ${t("pieces")}`} data-testid="qty" value={qty ? digits(String(qty), lang) : ""} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onChange={(e) => onChange(parseQty(e.target.value))} />
      <button type="button" aria-label={t("qtyMore", { product })} data-testid="qty-more" onClick={() => onChange(stepQty(qty, 1))}><Glyph name="plus" size={20} /></button>
    </span>
  );
}

export function Segments<T extends string>({ label, value, onChange, options, testId }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; testId?: string }) {
  return <div role="radiogroup" aria-label={label} className="ap-segments" data-testid={testId}>{options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}

/** The big number pad of "Take money". */
export function Keypad({ onKey }: { onKey: (k: string) => void }) {
  const { t, lang } = useLang();
  return <div className="ap-keys">{["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "<"].map((k) => <button key={k} type="button" onClick={() => onKey(k)} aria-label={k === "<" ? t("keyErase") : undefined} data-testid={`key-${k === "<" ? "erase" : k}`}>{k === "<" ? <Glyph name="erase" size={28} /> : digits(k, lang)}</button>)}</div>;
}

export { money };
