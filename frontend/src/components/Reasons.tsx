"use client";
import { StatusPill } from "@/components/kit/status-pill";
import { reasonText, type Reason } from "@/lib/dayPlan";
import { translate, type Lang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";

/** Why a shop is on the list, and what it owes. */
export function Reasons({ reasons, owed, promised, lang }: { reasons: Reason[]; owed: number; promised: string | null; lang: Lang }) {
  const words = reasons.map((r) => ({ r, text: reasonText(r, lang) })).filter((x) => x.text);
  if (!words.length && owed <= 0) return null;
  return (
    <div className="space-y-1" data-testid="reasons">
      {owed > 0 && (
        <div className="text-base font-semibold tabular-nums text-ink">
          {translate(lang, "owesAmount", { amount: money(owed, lang) })}
          {promised && <span className="font-normal text-ink-2"> · {translate(lang, "paysOn", { day: digits(readableDay(promised, dhakaToday(), lang), lang) })}</span>}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {words.map(({ r, text }) => r.code.startsWith("promise")
          ? <StatusPill key={r.code} status={r.code === "promise_late" ? "problem" : "watch"} label={text!} />
          : <span key={r.code} className="rounded-full bg-subtle px-2 py-0.5 text-[13px] leading-5 text-ink-2 ring-1 ring-inset ring-hairline">{text}</span>)}
      </div>
    </div>
  );
}
