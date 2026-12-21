"use client";
import { Dialog } from "@base-ui/react/dialog";
import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { matchJumps, type JumpTarget } from "@/lib/nav";

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" />
  </svg>
);

/** A visible "Jump to" button and Ctrl K or ⌘K: type a word, open the page. The matching is `matchJumps`, so cmdk only draws the list. */
export function JumpTo({ targets }: { targets: JumpTarget[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hint, setHint] = useState("Ctrl K");
  const button = useRef<HTMLButtonElement>(null);
  const found = useMemo(() => matchJumps(targets, query), [targets, query]);
  const groups = [...new Set(found.map((t) => t.group))];

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setHint("⌘K");
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => {
          if (o) setQuery("");
          return !o;
        });
      }
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);

  const change = (next: boolean) => { setOpen(next); setQuery(""); };
  const go = (href: string) => { change(false); router.push(href); };

  return (
    <>
      <button ref={button} type="button" onClick={() => change(true)} aria-haspopup="dialog" aria-expanded={open} aria-keyshortcuts="Control+K Meta+K" data-testid="jump-to" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-sm text-ink-3 ring-1 ring-inset ring-hairline md:w-[260px] md:justify-start md:gap-2 md:px-3">
        <SearchIcon /><span className="max-md:sr-only">Search or jump to…</span>
        <kbd className="ml-auto font-mono text-[12px] text-ink-3 max-md:hidden" aria-hidden>{hint}</kbd>
      </button>
      <Dialog.Root open={open} onOpenChange={change}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-[color:var(--sg-canvas)]/60 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-[color:var(--sg-canvas)]/70" />
          <Dialog.Popup finalFocus={button} className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-1.5rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-2xl border border-hairline bg-raised text-ink shadow-[var(--shadow-overlay)] outline-hidden transition-[transform,opacity] duration-200 ease-(--ease-out) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <Dialog.Title className="sr-only">Jump to a page</Dialog.Title>
            <Command label="Jump to a page" shouldFilter={false} loop>
              <Command.Input aria-label="Jump to a page" value={query} onValueChange={setQuery} placeholder="Type a page, like cash or forecast" className="h-14 w-full border-b border-hairline bg-transparent px-4 text-base text-ink outline-none placeholder:text-ink-3" />
              <Command.List className="max-h-[min(60vh,22rem)] overflow-y-auto p-2">
                <Command.Empty className="px-4 py-6 text-center text-[15px] text-ink-2">Nothing matches “{query.trim()}”. Try a page name, like cash, forecast or field.</Command.Empty>
                {groups.map((g) => (
                  <Command.Group key={g} heading={g} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3">
                    {found.filter((t) => t.group === g).map((t) => (
                      <Command.Item key={t.href} value={t.href} onSelect={() => go(t.href)} className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-[15px] text-ink data-[selected=true]:bg-subtle data-[selected=true]:text-ink">{t.label}</Command.Item>
                    ))}
                  </Command.Group>
                ))}
              </Command.List>
            </Command>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
