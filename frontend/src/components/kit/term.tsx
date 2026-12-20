"use client";
import { GLOSSARY } from "@/lib/glossary";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

/** A word an outsider may not know: dotted underline, its plain definition from GLOSSARY.md on tap or Enter. */
export function Term({ word, children }: { word: string; children?: React.ReactNode }) {
  const meaning = GLOSSARY[word];
  if (!meaning) return <>{children ?? word}</>;
  return (
    <Popover>
      <PopoverTrigger nativeButton={false} render={<span />} className="cursor-help rounded-sm underline decoration-slate-400 decoration-dotted decoration-1 underline-offset-4">
        {children ?? word}
      </PopoverTrigger>
      <PopoverContent className="w-64 gap-1 text-[13px] leading-snug">
        <p className="font-semibold text-slate-900">{word}</p>
        <p className="text-slate-700">{meaning}</p>
      </PopoverContent>
    </Popover>
  );
}
