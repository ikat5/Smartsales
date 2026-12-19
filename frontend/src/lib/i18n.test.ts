import { afterEach, describe, expect, it, vi } from "vitest";
import { bn, en, readLang, setLang, translate, type Key } from "./i18n";

afterEach(() => vi.unstubAllGlobals());

describe("strings", () => {
  it("have the same keys in Bangla and English, none empty", () => {
    expect(Object.keys(bn).sort()).toEqual(Object.keys(en).sort());
    for (const text of [...Object.values(bn), ...Object.values(en)]) expect(text.trim()).not.toBe("");
  });
  it("use Bangla letters in the Bangla list, and the same {names} in both", () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(en) as Key[]) {
      expect(bn[k], k).toMatch(/[\u0980-\u09ff]/);
      expect(names(bn[k]), k).toEqual(names(en[k]));
    }
  });
});

describe("translate", () => {
  it("gives the text in the chosen language", () => {
    expect(translate("bn", "orders")).toBe("অর্ডার");
    expect(translate("en", "orders")).toBe("Orders");
  });
  it("fills in names and keeps a name it was not given", () => {
    const key = "orders";
    const old = en[key];
    en[key] = "{n} orders for {shop}";
    expect(translate("en", key, { n: 0 })).toBe("0 orders for {shop}");
    en[key] = old;
  });
});

describe("the stored choice", () => {
  it("is Bangla until the user picks English", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }, dispatchEvent: vi.fn() });
    expect(readLang()).toBe("bn");
    setLang("en");
    expect(readLang()).toBe("en");
    store.set("ss_lang", "fr");
    expect(readLang()).toBe("bn");
  });
});
