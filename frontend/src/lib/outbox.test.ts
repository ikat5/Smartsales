import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { again, clearCopies, flush, keepCopy, pending, QUEUED, readCopy, removeItem, send } from "./outbox";

const store = new Map<string, string>();
const calls: { path: string; ago: string | null }[] = [];
let answer: (path: string) => Response = () => Response.json({ ok: true });

beforeEach(() => {
  store.clear();
  calls.length = 0;
  const ls = new Proxy({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
  vi.stubGlobal("localStorage", ls);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage: ls, location: { href: "" } }));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ path: url.replace("/api", ""), ago: new Headers(init.headers).get("X-Ago-Seconds") });
    return answer(url.replace("/api", ""));
  });
  store.set("ss_me", JSON.stringify({ user_id: "u1", role: "sr" }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const offline = () => { answer = () => { throw new TypeError("Failed to fetch"); }; };
const online = () => { answer = () => Response.json({ ok: true }); };
const pay = (n: number) => send(`/field/sr/shops/${n}/payment`, { paid: n }, { label: `pay ${n}`, shop: n });

it("sends at once with internet, and keeps the work without it", async () => {
  online();
  expect(await pay(1)).toEqual({ ok: true });
  offline();
  expect(await pay(2)).toBe(QUEUED);
  await flush();
  expect(pending().map((i) => [i.label, i.shop, i.error])).toEqual([["pay 2", 2, undefined]]);
});

it("sends in order when the internet is back, and says how long the work waited", async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  offline();
  await pay(1); await pay(2); await flush();
  vi.setSystemTime(1_000_000 + 7_200_000);
  online();
  calls.length = 0;
  expect(await flush()).toBe(2);
  expect(calls).toEqual([{ path: "/field/sr/shops/1/payment", ago: "7200" }, { path: "/field/sr/shops/2/payment", ago: "7200" }]);
  expect(pending()).toEqual([]);
});

it("keeps what the server refuses, with its words, and goes on with the next", async () => {
  offline();
  await pay(1); await pay(2); await flush();
  answer = (p) => (p.includes("/1/") ? Response.json({ detail: "The shop owes only 5" }, { status: 422 }) : Response.json({}));
  expect(await flush()).toBe(1);
  expect(pending().map((i) => i.error)).toEqual(["The shop owes only 5"]);
  online();
  expect(await again(pending()[0].id)).toBe(1);
});

it("waits while the server sleeps, and never mixes two people on one phone", async () => {
  answer = () => new Response("", { status: 502 });
  expect(await pay(1)).toBe(QUEUED);
  await flush();
  store.set("ss_me", JSON.stringify({ user_id: "u2", role: "sr" }));
  online();
  calls.length = 0;
  expect([pending().length, await flush(), calls.length]).toEqual([0, 0, 0]);
  store.set("ss_me", JSON.stringify({ user_id: "u1", role: "sr" }));
  removeItem(pending()[0].id);
  expect(pending()).toEqual([]);
});

it("passes on a refusal and any other role's work at once", async () => {
  answer = () => Response.json({ detail: "no" }, { status: 409 });
  await expect(pay(1)).rejects.toThrow("no");
  offline();
  await expect(send("/trade/dealer/shops/1/payment", {}, { label: "" })).rejects.toThrow("Failed to fetch");
  expect(pending()).toEqual([]);
});

it("reads a copy of the same day only, and only of the field pages", () => {
  keepCopy("/field/sr/routes", { a: 1 });
  keepCopy("/company", { b: 1 });
  expect(readCopy<{ a: number }>("/field/sr/routes")?.data).toEqual({ a: 1 });
  expect(readCopy("/field/sr/routes", new Date(Date.now() + 86_400_000))).toBeNull();
  expect(readCopy("/company")).toBeNull();
  clearCopies();
  expect(readCopy("/field/sr/routes")).toBeNull();
});
