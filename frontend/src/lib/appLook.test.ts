import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { clock12, longDay, metresText, pressKey, ringTone } from "./appLook";

describe("ring", () => {
  it("is green while the work goes on, orange when stopped, red when it never began", () => {
    expect(ringTone(9, 14)).toBe("good");
    expect(ringTone(7, 13, true)).toBe("wait");
    expect(ringTone(0, 13, false, false)).toBe("bad");
    expect(ringTone(0, 0)).toBe("good");
  });
});

describe("number pad", () => {
  it("builds whole taka and never starts with 0", () => {
    expect(["2", "00", "0"].reduce(pressKey, "")).toBe("2000");
    expect(pressKey("", "00")).toBe("");
    expect(pressKey("20", "<")).toBe("2");
    expect(pressKey("", "<")).toBe("");
    expect(pressKey("999999999", "9")).toBe("999999999");
  });
});

describe("dates and distance", () => {
  it("uses Dhaka time and the language", () => {
    expect(clock12("2026-12-28T08:28:00Z")).toBe("2:28 PM");
    expect(longDay("2026-12-28", "en")).toBe("Monday, 28 December");
    expect(longDay("2026-12-28", "bn")).toContain("ডিসেম্বর");
    expect(metresText(283)).toBe("280");
    expect(metresText(1234)).toBe("1.2");
  });
});

describe("the look stays in one place", () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
  const src = join(__dirname, "..");
  it("no screen of the three apps writes a colour or a text size itself", () => {
    const bad = [...["sr", "dealer", "shop"].flatMap((r) => files(join(src, "app", r))), ...files(join(src, "components", "app"))].flatMap((f) =>
      readFileSync(f, "utf8").split("\n").flatMap((line, i) => (/#[0-9a-f]{3,8}\b(?![^"]*\/)|\brgba?\(|text-\[\d|fontSize: \d/i.test(line) && !line.includes("look-ok") ? [`${f.slice(src.length)}:${i + 1}`] : [])));
    expect(bad).toEqual([]);
  });
});
