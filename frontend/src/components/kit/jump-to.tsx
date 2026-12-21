"use client";
import { Dialog } from "@base-ui/react/dialog";
import { Command as Cmdk } from "cmdk";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Icon, type IconName } from "@/components/Icon";
import { buildCommands, matchCommands, shouldOpenPalette, type Command } from "@/lib/commands";
import { SPRING_PILL } from "@/lib/motion";
import type { JumpTarget } from "@/lib/nav";
import { setThemeChoice, useTheme } from "@/lib/theme";

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" />
  </svg>
);

const ICON: Record<string, IconName> = { theme: "eye", "data-update": "plus", alerts: "bell", "sign-out": "logout" };
const KBD = "rounded-md px-1.5 font-mono text-[12px] text-ink-3 ring-1 ring-hairline";

/** The ⌘K command palette: a search pill that opens a dialog of pages and actions. `matchCommands` filters, so cmdk only draws the list. */
export function JumpTo({ targets, actions }: { targets: JumpTarget[]; actions: { dataUpdate: boolean; onSignOut: () => void } }) {
  const router = useRouter();
  const { dataUpdate } = actions;
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState("");
  const [hint, setHint] = useState("Ctrl K");
  const button = useRef<HTMLButtonElement>(null);
  const found = useMemo(() => matchCommands(buildCommands(targets, theme, { dataUpdate }), query), [targets, theme, dataUpdate, query]);
  const groups = [...new Set(found.map((c) => c.group))];

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setHint("⌘K");
    const on = (e: KeyboardEvent) => {
      if (!shouldOpenPalette({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, target: e.target as HTMLElement | null })) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);

  const change = (next: boolean) => { setOpen(next); setQuery(""); };
  const run = (c: Command) => {
    change(false);
    if (c.kind === "page") router.push(c.href);
    else if (c.id === "theme") setThemeChoice(theme === "dark" ? "light" : "dark");
    else if (c.id === "data-update") router.push("/company/weekly");
    else if (c.id === "alerts") router.push("/company/alerts");
    else actions.onSignOut();
  };

  return (
    <>
      <button ref={button} type="button" onClick={() => change(true)} aria-haspopup="dialog" aria-expanded={open} aria-keyshortcuts="Control+K Meta+K" data-testid="jump-to" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-sm text-ink-3 ring-1 ring-inset ring-hairline md:w-[260px] md:justify-start md:gap-2 md:px-3">
        <SearchIcon /><span className="max-md:sr-only">Search or jump to…</span>
        <kbd className="ml-auto font-mono text-[12px] text-ink-3 max-md:hidden" aria-hidden>{hint}</kbd>
      </button>
      <Dialog.Root open={open} onOpenChange={change}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-[color:var(--sg-canvas)]/60 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-[color:var(--sg-canvas)]/70" />
          <Dialog.Popup finalFocus={button} className="fixed left-1/2 top-[14vh] z-50 w-[min(640px,calc(100vw-24px))] -translate-x-1/2 overflow-hidden rounded-2xl border border-hairline bg-raised text-ink shadow-[var(--shadow-overlay)] outline-hidden transition-[transform,opacity] duration-[180ms] ease-(--ease-out) data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0">
            <Dialog.Title className="sr-only">Command palette</Dialog.Title>
            <Cmdk label="Command palette" shouldFilter={false} loop value={sel} onValueChange={setSel}>
              <div className="flex h-[52px] items-center gap-3 border-b border-hairline px-4 text-ink-3">
                <SearchIcon />
                <Cmdk.Input aria-label="Search pages or type a command" value={query} onValueChange={setQuery} placeholder="Search pages or type a command…" className="h-full w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-3" />
              </div>
              <Cmdk.List className="max-h-[min(420px,60vh)] overflow-y-auto p-2">
                <Cmdk.Empty className="px-4 py-6 text-center text-[15px] text-ink-3">Nothing matches “{query.trim()}”.</Cmdk.Empty>
                {groups.map((g) => (
                  <Cmdk.Group key={g} heading={g} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3">
                    {found.filter((c) => c.group === g).map((c) => (
                      <Cmdk.Item key={c.id} value={c.id} onSelect={() => run(c)} className="relative flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-[15px] text-ink-2 data-[selected=true]:text-ink">
                        {sel === c.id && <motion.span layoutId="cmdk-pill" transition={SPRING_PILL} className="absolute inset-0 rounded-xl bg-subtle" />}
                        <Icon name={c.kind === "page" ? "arrow" : ICON[c.id]} className="relative z-[1] h-4 w-4 shrink-0" />
                        <span className="relative z-[1]">{c.label}</span>
                        {c.kind === "action" && c.hint && <kbd className={`relative z-[1] ml-auto ${KBD}`}>{c.hint}</kbd>}
                      </Cmdk.Item>
                    ))}
                  </Cmdk.Group>
                ))}
              </Cmdk.List>
            </Cmdk>
            <div className="flex gap-4 border-t border-hairline px-4 py-2 text-[12px] text-ink-3 max-sm:hidden">
              <span><kbd className="font-mono">↑↓</kbd> to move</span><span><kbd className="font-mono">↵</kbd> to open</span><span><kbd className="font-mono">esc</kbd> to close</span>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
