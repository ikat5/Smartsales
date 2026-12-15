"use client";
import { TAGS, type Tag } from "@/lib/tags";
import { stamp } from "@/lib/format";

/** Source badge (hard rule 1): tag, with a tooltip naming the source and the date. */
export function TagBadge({ tag, source, date }: { tag?: string | null; source?: string; date?: string | null }) {
  const t = (tag && tag in TAGS ? tag : "estimated") as Tag;
  const info = TAGS[t];
  const tip = [info.meaning, source && `Source: ${source}`, date && `As of: ${date.length > 10 ? stamp(date) : date}`]
    .filter(Boolean)
    .join("\n");
  return (
    <span
      data-tag={t}
      tabIndex={0}
      title={tip}
      aria-label={`${info.label}. ${tip}`}
      className={`group relative ml-1 inline-flex cursor-help items-center rounded px-1.5 py-0.5 align-middle text-[10px] font-medium leading-none ring-1 ring-inset ${info.cls}`}
    >
      {info.label}
      <span
        role="tooltip"
        className="pointer-events-none absolute left-1/2 top-full z-50 mt-1 hidden w-60 -translate-x-1/2 whitespace-pre-line rounded-md bg-slate-900 p-2 text-left text-[11px] font-normal leading-snug text-white shadow-lg group-hover:block group-focus:block"
      >
        {tip}
      </span>
    </span>
  );
}

/** A number with its source badge. */
export function Num({ children, tag, source, date, className = "" }: { children: React.ReactNode; tag?: string | null; source?: string; date?: string | null; className?: string }) {
  return (
    <span className={`whitespace-nowrap ${className}`}>
      {children}
      <TagBadge tag={tag} source={source} date={date} />
    </span>
  );
}
