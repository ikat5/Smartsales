import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BOOT_SCRIPT,
  THEME_EVENT,
  THEME_KEY,
  applyTheme,
  currentTheme,
  isThemeShortcut,
  isTypingTarget,
  resolveTheme,
  setThemeChoice,
  syncThemeForPath,
  wipeOrigin,
} from "./theme";

afterEach(() => vi.unstubAllGlobals());

describe("resolveTheme", () => {
  it("stored dark or light wins on any path", () => {
    for (const path of ["/company", "/", "/sr", "/sr/shops", "/dealer", "/dealer/cash"]) {
      expect(resolveTheme("dark", path, false)).toBe("dark");
      expect(resolveTheme("light", path, true)).toBe("light");
    }
  });

  it("system follows systemDark both ways", () => {
    expect(resolveTheme("system", "/company", true)).toBe("dark");
    expect(resolveTheme("system", "/company", false)).toBe("light");
    expect(resolveTheme("system", "/sr", true)).toBe("dark");
    expect(resolveTheme("system", "/sr", false)).toBe("light");
  });

  it("null gives dark for management/marketing/admin/production and light for the phone pages", () => {
    for (const path of ["/company", "/", "/signin", "/admin", "/production", "/srx", "/dealers-list", "/shops"]) {
      expect(resolveTheme(null, path, false), path).toBe("dark");
      expect(resolveTheme(null, path, true), path).toBe("dark");
    }
    for (const path of ["/sr", "/sr/shops", "/dealer", "/dealer/cash", "/shop", "/shop/buy", "/join"]) {
      expect(resolveTheme(null, path, false), path).toBe("light");
      expect(resolveTheme(null, path, true), path).toBe("light");
    }
  });

  it("treats a junk stored value as null", () => {
    expect(resolveTheme("neon", "/company", false)).toBe("dark");
    expect(resolveTheme("", "/sr", true)).toBe("light");
    expect(resolveTheme("auto", "/dealer/cash", true)).toBe("light");
  });
});

describe("BOOT_SCRIPT", () => {
  function runBoot(stored: string | null, pathname: string, systemDark: boolean, throwOnRead = false) {
    const classes = new Set<string>();
    const style = { colorScheme: "" };
    const document = {
      documentElement: {
        classList: {
          toggle(name: string, force?: boolean) {
            if (force) classes.add(name);
            else classes.delete(name);
          },
        },
        style,
      },
    };
    const localStorage = {
      getItem(k: string) {
        if (throwOnRead) throw new Error("blocked");
        return k === THEME_KEY ? stored : null;
      },
    };
    const matchMedia = () => ({ matches: systemDark });
    const fn = new Function("localStorage", "location", "matchMedia", "document", BOOT_SCRIPT);
    fn(localStorage, { pathname }, matchMedia, document);
    return { isDark: classes.has("dark"), colorScheme: style.colorScheme };
  }

  it("sets class and colorScheme for stored, system, default, and junk combinations", () => {
    expect(runBoot(null, "/company", false)).toEqual({ isDark: true, colorScheme: "dark" });
    expect(runBoot(null, "/", false)).toEqual({ isDark: true, colorScheme: "dark" });
    expect(runBoot(null, "/sr", true)).toEqual({ isDark: false, colorScheme: "light" });
    expect(runBoot(null, "/sr/shops", true)).toEqual({ isDark: false, colorScheme: "light" });
    expect(runBoot(null, "/dealer", true)).toEqual({ isDark: false, colorScheme: "light" });
    expect(runBoot(null, "/srx", false)).toEqual({ isDark: true, colorScheme: "dark" });
    expect(runBoot("light", "/company", true)).toEqual({ isDark: false, colorScheme: "light" });
    expect(runBoot("dark", "/sr", false)).toEqual({ isDark: true, colorScheme: "dark" });
    expect(runBoot("system", "/company", false)).toEqual({ isDark: false, colorScheme: "light" });
    expect(runBoot("system", "/sr", true)).toEqual({ isDark: true, colorScheme: "dark" });
    expect(runBoot("junk", "/dealer/cash", true)).toEqual({ isDark: false, colorScheme: "light" });
  });

  it("leaves the document untouched when localStorage.getItem throws", () => {
    expect(runBoot(null, "/company", false, true)).toEqual({ isDark: false, colorScheme: "" });
  });
});

describe("isTypingTarget and isThemeShortcut", () => {
  it("identifies typing targets", () => {
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: false })).toBe(false);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });

  it("matches Ctrl+Shift+L and Meta+Shift+L only outside typing targets", () => {
    const base = { key: "L", shiftKey: true, ctrlKey: false, metaKey: false, target: { tagName: "BODY" } };
    expect(isThemeShortcut({ ...base, ctrlKey: true })).toBe(true);
    expect(isThemeShortcut({ ...base, metaKey: true })).toBe(true);
    expect(isThemeShortcut({ ...base, key: "l", ctrlKey: true })).toBe(true);
    expect(isThemeShortcut({ ...base, shiftKey: false, ctrlKey: false })).toBe(false);
    expect(isThemeShortcut({ ...base, ctrlKey: false, metaKey: false })).toBe(false);
    expect(isThemeShortcut({ ...base, shiftKey: false, ctrlKey: true })).toBe(false);
    expect(isThemeShortcut({ ...base, key: "k", ctrlKey: true })).toBe(false);
    expect(isThemeShortcut({ ...base, ctrlKey: true, target: { tagName: "INPUT" } })).toBe(false);
    expect(isThemeShortcut({ ...base, ctrlKey: true, target: { tagName: "TEXTAREA" } })).toBe(false);
    expect(isThemeShortcut({ ...base, ctrlKey: true, target: { tagName: "SELECT" } })).toBe(false);
    expect(isThemeShortcut({ ...base, metaKey: true, target: { tagName: "DIV", isContentEditable: true } })).toBe(false);
  });
});

describe("wipeOrigin", () => {
  it("computes distance to farthest corner for top-right button on 1440x900", () => {
    const o = wipeOrigin({ left: 1400, top: 0, width: 40, height: 40 }, 1440, 900);
    expect(o.x).toBe(1420);
    expect(o.y).toBe(20);
    expect(o.r).toBeCloseTo(Math.hypot(1420, 880));
  });

  it("computes half the diagonal for a centred button", () => {
    const o = wipeOrigin({ left: 700, top: 430, width: 40, height: 40 }, 1440, 900);
    expect(o.x).toBe(720);
    expect(o.y).toBe(450);
    expect(o.r).toBeCloseTo(Math.hypot(1440, 900) / 2);
  });
});

describe("browser theme state helpers", () => {
  function stubBrowser(pathname = "/company", systemDark = true) {
    const store = new Map<string, string>();
    const classes = new Set<string>();
    const style = { colorScheme: "" };
    const dispatchEvent = vi.fn();
    vi.stubGlobal("document", {
      documentElement: {
        classList: {
          contains: (c: string) => classes.has(c),
          toggle: (c: string, force?: boolean) => (force ? classes.add(c) : classes.delete(c)),
        },
        style,
      },
    });
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
      location: { pathname },
      matchMedia: () => ({ matches: systemDark }),
      dispatchEvent,
    });
    return { store, classes, style, dispatchEvent };
  }

  it("currentTheme returns dark on server and reads html class in browser", () => {
    expect(currentTheme()).toBe("dark");
    const { classes } = stubBrowser();
    expect(currentTheme()).toBe("light");
    classes.add("dark");
    expect(currentTheme()).toBe("dark");
  });

  it("applyTheme toggles class, sets colorScheme, and dispatches THEME_EVENT", () => {
    const { classes, style, dispatchEvent } = stubBrowser();
    applyTheme("dark");
    expect(classes.has("dark")).toBe(true);
    expect(style.colorScheme).toBe("dark");
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect((dispatchEvent.mock.calls[0][0] as Event).type).toBe(THEME_EVENT);

    applyTheme("light");
    expect(classes.has("dark")).toBe(false);
    expect(style.colorScheme).toBe("light");
  });

  it("setThemeChoice stores choice and applies resolved theme", () => {
    const { store, classes, style } = stubBrowser("/company", false);
    setThemeChoice("light");
    expect(store.get(THEME_KEY)).toBe("light");
    expect(classes.has("dark")).toBe(false);
    expect(style.colorScheme).toBe("light");

    setThemeChoice("system");
    expect(store.get(THEME_KEY)).toBe("system");
    expect(classes.has("dark")).toBe(false);
  });

  it("syncThemeForPath applies route defaults when no choice is stored and respects stored choice", () => {
    const { store, classes } = stubBrowser("/company", false);
    syncThemeForPath("/sr");
    expect(classes.has("dark")).toBe(false);
    syncThemeForPath("/company");
    expect(classes.has("dark")).toBe(true);

    store.set(THEME_KEY, "light");
    syncThemeForPath("/company");
    expect(classes.has("dark")).toBe(false);
  });

  it("handles throwing localStorage gracefully in setThemeChoice and syncThemeForPath", () => {
    const { classes } = stubBrowser("/company", false);
    vi.stubGlobal("window", {
      ...window,
      localStorage: {
        getItem: () => { throw new Error("blocked"); },
        setItem: () => { throw new Error("blocked"); },
      },
    });
    expect(() => setThemeChoice("light")).not.toThrow();
    expect(classes.has("dark")).toBe(false);
    expect(() => syncThemeForPath("/company")).not.toThrow();
    expect(classes.has("dark")).toBe(true);
  });
});
