import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { again, clearCopies, flush, isSending, keepCopy, lastSent, pending, queue, QUEUED, readCopy, removeItem, restore, retryMs, send, tellWaiting, type Item } from "./outbox";

const disk = vi.hoisted(() => ({ on: false, full: false, items: [] as unknown[] }));
vi.mock("./journal", () => ({
  hasJournal: () => disk.on,
  loadJournal: async () => disk.items,
  saveJournal: async (items: unknown[]) => { if (disk.full) throw new Error("The phone is full"); disk.items = items; },
}));

const store = new Map<string, string>();
const calls: { path: string; ago: string | null }[] = [];
let answer: (path: string) => Response = () => Response.json({ ok: true });

beforeEach(() => {
  store.clear();
  calls.length = 0;
  Object.assign(disk, { on: false, full: false, items: [] });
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

it("does not let a fault of the server hold up the work behind it for ever", async () => {
  offline();
  await pay(1); await pay(2); await flush();
  answer = (p) => (p.includes("/1/") ? Response.json({ detail: "Fault" }, { status: 500 }) : Response.json({}));
  for (let i = 0; i < 4; i++) expect(await flush()).toBe(0);
  expect(await flush()).toBe(1); // the fifth try marks it and goes on
  expect(pending().map((i) => [i.label, i.error])).toEqual([["pay 1", "Fault"]]);
});

it("waits longer after each try without an answer, and starts again after a success", async () => {
  expect([0, 1, 2, 10].map((n) => retryMs(n))).toEqual([15_000, 30_000, 60_000, 300_000]);
  offline();
  await pay(1); await flush(); await flush();
  expect(retryMs()).toBeGreaterThan(15_000);
  online();
  expect(isSending()).toBe(false);
  const going = flush();
  expect(isSending()).toBe(true);
  await going;
  expect([retryMs(), isSending(), lastSent() !== null]).toEqual([15_000, false, true]);
});

it("says 'saved' only when the disk has it", async () => {
  Object.assign(disk, { on: true, full: true });
  offline();
  await expect(queue("/field/sr/x", {}, { label: "x" })).rejects.toThrow("full");
  expect(pending()).toEqual([]);
  disk.full = false;
  await queue("/field/sr/x", {}, { label: "x" });
  expect((disk.items as Item[]).map((i) => i.label)).toEqual(["x"]);
});

it("brings back work that only the disk still knows, in its order", async () => {
  vi.resetModules(); // a new start of the page
  const fresh = await import("./outbox");
  const item = (id: string, at: number) => ({ id, user: "u1", path: "/field/sr/x", json: {}, at, label: id });
  Object.assign(disk, { on: true, items: [item("old", 1), item("both", 3)] });
  store.set("ss_outbox", JSON.stringify([item("both", 3), item("new", 4)]));
  await fresh.restore();
  expect(fresh.pending().map((i) => i.id)).toEqual(["old", "both", "new"]);
  await restore();
});

it("tells the server how much waits, once per change", async () => {
  online();
  await tellWaiting(0); await tellWaiting(1);
  offline(); await pay(1); await flush(); online();
  calls.length = 0;
  await tellWaiting(2); await tellWaiting(300_001);
  expect(calls.map((c) => c.path)).toEqual(["/field/sr/phone", "/field/sr/phone"]);
  store.set("ss_me", JSON.stringify({ user_id: "d", role: "dealer" }));
  await tellWaiting(900_000);
  expect(calls).toHaveLength(2);
});
