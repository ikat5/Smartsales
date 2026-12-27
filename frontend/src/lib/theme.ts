import * as React from "react";

export type ThemeChoice = "dark" | "light" | "system";
export type Theme = "dark" | "light";
export const THEME_KEY = "salesgate-theme";
export const THEME_EVENT = "salesgate-theme";

// Self-contained on purpose: BOOT_SCRIPT inlines it with toString(). No imports, no outer names inside.
export function resolveTheme(stored: string | null, path: string, systemDark: boolean): Theme {
  if (stored === "dark" || stored === "light") return stored;
  if (stored === "system") return systemDark ? "dark" : "light";
  return /^\/(sr|dealer|shop|join)(\/|$)/.test(path) ? "light" : "dark";
}

export const BOOT_SCRIPT = `(function(){try{var r=${resolveTheme.toString()};var t=r(localStorage.getItem(${JSON.stringify(THEME_KEY)}),location.pathname,matchMedia("(prefers-color-scheme: dark)").matches);var d=document.documentElement;d.classList.toggle("dark",t==="dark");d.style.colorScheme=t;var a=/^\\/(sr|dealer|shop)(\\/|$)/.exec(location.pathname);if(a)d.dataset.app=a[1]}catch(e){}})()`;

function readStored(): string | null {
  try {
    return window.localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function systemIsDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Sets the class and color-scheme on <html> and tells listeners. Browser only. */
export function applyTheme(t: Theme): void {
  const d = document.documentElement;
  d.classList.toggle("dark", t === "dark");
  d.style.colorScheme = t;
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Stores the choice and applies the resolved theme for the current path. Browser only. */
export function setThemeChoice(c: ThemeChoice): void {
  try {
    window.localStorage.setItem(THEME_KEY, c);
  } catch {
    // ignore storage errors in private browsing
  }
  applyTheme(resolveTheme(c, window.location.pathname, systemIsDark()));
}

/** Re-applies the theme for `path` when the user has made no choice (route defaults). Browser only. */
export function syncThemeForPath(path: string): void {
  applyTheme(resolveTheme(readStored(), path, systemIsDark()));
}

/** "dark" or "light" from the <html> class; "dark" on the server. */
export function currentTheme(): Theme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function subscribe(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** React hook: the resolved theme, re-rendering on THEME_EVENT (useSyncExternalStore; server snapshot "dark"). */
export function useTheme(): Theme {
  return React.useSyncExternalStore<Theme>(subscribe, currentTheme, () => "dark");
}

/** True for INPUT, TEXTAREA, SELECT or a contentEditable element. Takes a plain object so it is testable. */
export function isTypingTarget(el: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** Ctrl+Shift+L or Meta+Shift+L, not while typing. */
export function isThemeShortcut(e: {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  target: { tagName?: string; isContentEditable?: boolean } | null;
}): boolean {
  return e.shiftKey && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l" && !isTypingTarget(e.target);
}

/** Centre of the button and the radius that covers the farthest viewport corner. */
export function wipeOrigin(
  rect: { left: number; top: number; width: number; height: number },
  vw: number,
  vh: number,
): { x: number; y: number; r: number } {
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  return { x, y, r: Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)) };
}
