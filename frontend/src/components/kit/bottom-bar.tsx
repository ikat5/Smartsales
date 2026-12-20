"use client";
import { motion } from "motion/react";
import Link from "next/link";
import { Icon, type IconName } from "@/components/Icon";
import type { Lang } from "@/lib/i18n";
import { SPRING_PILL } from "@/lib/motion";

// Chrome for the SR and dealer pages (thumb zone): a tab bar at the bottom, and above it the one main action of the screen.

export type Tab = { href: string; label: string; icon: IconName };

/** Icon over word, 56 px plus the home-bar safe area. The current tab has a top rule as well as a colour. */
export function TabBar({ tabs, active, label }: { tabs: Tab[]; active?: string; label: string }) {
  return (
    <nav aria-label={label} className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-surface pb-[env(safe-area-inset-bottom)] print:hidden">
      <div className="mx-auto flex max-w-lg">
        {tabs.map((tb) => {
          const on = tb.href === active;
          return (
            <Link key={tb.href} href={tb.href} aria-current={on ? "page" : undefined}
              className={`relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 border-t-2 py-1 text-base leading-5 active:bg-subtle ${on ? "border-ink font-semibold text-ink" : "border-transparent text-ink-2"}`}>
              {on && (
                <motion.span
                  layoutId="tabbar-pill"
                  transition={SPRING_PILL}
                  className="absolute inset-x-3 top-1 bottom-1 rounded-2xl bg-subtle"
                />
              )}
              <span className="relative z-[1] flex flex-col items-center justify-center gap-0.5">
                <Icon name={tb.icon} className="h-6 w-6" />
                {tb.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * The main action of a screen, fixed in the thumb zone. By default it sits on the tab bar; `cover` puts it over
 * the tab bar for a one-task screen (an order, the location gate). Children: a total and a button, or one button.
 */
export function BottomBar({ children, cover = false }: { children: React.ReactNode; cover?: boolean }) {
  return (
    <>
      <div aria-hidden className="h-24" />
      <div data-testid="bottom-bar" className={`fixed inset-x-0 z-50 border-t border-hairline bg-surface shadow-raised print:hidden ${cover ? "bottom-0 pb-[env(safe-area-inset-bottom)]" : "bottom-[calc(3.5rem+env(safe-area-inset-bottom))] lg:bottom-0 lg:left-60"}`}>
        <div className="mx-auto flex max-w-2xl flex-wrap items-center gap-3 px-4 py-3">{children}</div>
      </div>
    </>
  );
}

/** Bangla / English switch with 48 px targets. Same markup the specs use: a radio group, buttons that read বাং and EN. */
export function LangSwitch({ value, onChange, label }: { value: Lang; onChange: (l: Lang) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} data-testid="language" className="inline-flex gap-0.5 rounded-full bg-subtle p-0.5">
      {([["bn", "বাং"], ["en", "EN"]] as const).map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`min-h-12 min-w-12 rounded-full px-3 text-base ${value === v ? "bg-surface font-semibold text-ink shadow-card" : "text-ink-2 active:bg-subtle"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Stretches the one Button or LinkButton inside it to the free width of the bar. */
export const BarAction = ({ children }: { children: React.ReactNode }) => <div className="min-w-0 flex-1 [&>*]:w-full">{children}</div>;
