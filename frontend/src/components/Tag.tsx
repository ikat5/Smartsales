"use client";
import { TAGS, type Tag } from "@/lib/tags";
import { stamp } from "@/lib/format";
import { Popover, PopoverContent, PopoverTrigger } from "./kit/popover";

/** Source badge (hard rule 1, NFR-09): the tag; a tap, Enter or Space opens what it means, the source and the date. */
export function TagBadge({ tag, source, date }: { tag?: string | null; source?: string; date?: string | null }) {
  const t = (tag && tag in TAGS ? tag : "estimated") as Tag;
  const info = TAGS[t];
  const tip = [info.meaning, source && `Source: ${source}`, date && `As of: ${date.length > 10 ? stamp(date) : date}`]
    .filter(Boolean)
    .join("\n");
  return (
    <Popover>
      <PopoverTrigger
        nativeButton={false}
        render={<span />}
        data-tag={t}
        aria-label={`${info.label}. ${tip}`}
        className={`ml-1 inline-flex min-h-5 cursor-help items-center rounded px-1.5 py-0.5 align-middle text-xs font-medium leading-none ring-1 ring-inset ${info.cls}`}
      >
        {info.label}
      </PopoverTrigger>
      <PopoverContent className="w-64 gap-1 whitespace-pre-line text-[13px] leading-snug text-slate-700">
        <p className="font-semibold text-slate-900">{info.label}</p>
        {tip}
      </PopoverContent>
    </Popover>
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
