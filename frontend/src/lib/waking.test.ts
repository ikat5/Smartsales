import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, WAKING } from "./api";
import { toDeliver } from "./order";

describe("an order in parts", () => {
  it("shows what is left of a part-delivered order", () => {
    expect([toDeliver({ total: 2500, left_total: 250 }), toDeliver({ total: 2500, left_total: 0 }), toDeliver({ total: 2500 })]).toEqual([250, 0, 2500]);
  });
});

describe("a server that wakes up", () => {
  const says: boolean[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    says.length = 0;
    const w = Object.assign(new EventTarget(), { location: { href: "" } });
    w.addEventListener(WAKING, (e) => says.push((e as CustomEvent<boolean>).detail));
    vi.stubGlobal("window", w);
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const server = (...r: (() => Response)[]) => { let n = 0; vi.stubGlobal("fetch", async () => r[Math.min(n++, r.length - 1)]()); return () => n; };
  const asleep = () => new Response("Internal Server Error", { status: 500 }), up = () => Response.json({ ok: 1 });

  it("is asked again until it answers, and the page says so", async () => {
    const n = server(asleep, asleep, up), wait = vi.fn(), got = api("/x", { onWait: wait });
    await vi.advanceTimersByTimeAsync(6_000);
    expect([await got, n(), says, wait.mock.calls.length]).toEqual([{ ok: 1 }, 3, [true, false], 1]);
  });
  it("gives up after 90 seconds as 'nobody there'", async () => {
    server(asleep);
    const got = api("/x").catch((e: ApiError) => e.status);
    await vi.advanceTimersByTimeAsync(95_000);
    expect(await got).toBe(503);
  });
  it("is not asked again to store something, unless the caller says that this is safe", async () => {
    const n = server(asleep, up);
    await expect(api("/x", { method: "POST" })).rejects.toMatchObject({ status: 503 });
    const got = api("/x", { method: "POST", wait: true });
    await vi.advanceTimersByTimeAsync(3_000);
    expect([await got, n()]).toEqual([{ ok: 1 }, 2]);
  });
  it("shows a fault of our own server at once", async () => {
    const n = server(() => Response.json({ detail: "Broken" }, { status: 500 }));
    await expect(api("/x")).rejects.toMatchObject({ status: 500, message: "Broken" });
    expect(n()).toBe(1);
  });
});
