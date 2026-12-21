import { matchJumps, type JumpTarget } from "./nav";
import { isTypingTarget, type Theme } from "./theme";

export type Command =
  | { kind: "page"; id: string; label: string; group: string; href: string; keywords: string }
  | { kind: "action"; id: "theme" | "data-update" | "alerts" | "sign-out"; label: string; group: "Actions"; hint?: string; keywords: string };

// The actions own these two pages, so listing them again as pages would show each twice.
const ACTION_PAGES = new Set(["/company/weekly", "/company/alerts"]);

/** Actions first, then one page command per jump target. */
export function buildCommands(targets: JumpTarget[], theme: Theme, opts: { dataUpdate: boolean }): Command[] {
  const actions: Command[] = [
    { kind: "action", id: "theme", label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme", group: "Actions", hint: "⌘⇧L", keywords: "theme dark light mode colour" },
    ...(opts.dataUpdate ? [{ kind: "action", id: "data-update", label: "Data update", group: "Actions", keywords: "upload weekly sales data" } as const] : []),
    { kind: "action", id: "alerts", label: "Alerts", group: "Actions", keywords: "notifications bell" },
    { kind: "action", id: "sign-out", label: "Sign out", group: "Actions", keywords: "log out logout exit" },
  ];
  const pages = targets.filter((t) => !ACTION_PAGES.has(t.href)).map((t): Command => ({ kind: "page", id: t.href, ...t }));
  return [...actions, ...pages];
}

/** Every word of the query must start a word of the action's label or keywords; pages use `matchJumps`. Actions come first. */
export function matchCommands(cmds: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const actions = cmds.filter((c) => c.kind === "action").filter((c) => {
    const have = `${c.label} ${c.keywords}`.toLowerCase().split(/[^a-z0-9]+/);
    return words.every((w) => have.some((h) => h.startsWith(w)));
  });
  const pages = cmds.filter((c) => c.kind === "page");
  const hits = new Set(matchJumps(pages as JumpTarget[], query).map((t) => t.href));
  return [...actions, ...pages.filter((p) => hits.has((p as JumpTarget).href))];
}

/** Ctrl+K or ⌘K, not while typing in a field. */
export function shouldOpenPalette(e: { key: string; ctrlKey: boolean; metaKey: boolean; target: { tagName?: string; isContentEditable?: boolean } | null }): boolean {
  return (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !isTypingTarget(e.target);
}
