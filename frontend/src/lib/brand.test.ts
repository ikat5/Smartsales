import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

describe("Salesgate brand strings", () => {
  it("contains no SmartSales or স্মার্টসেলস outside allowed storage keys", () => {
    const files = walk(SRC);
    expect(files.length).toBeGreaterThan(0);

    const hits: string[] = [];
    for (const file of files) {
      const stripped = readFileSync(file, "utf8")
        .replaceAll("smartsales.product", "")
        .replaceAll("smartsales-product", "");
      if (/smartsales/i.test(stripped) || stripped.includes("স্মার্টসেলস")) {
        hits.push(relative(SRC, file));
      }
    }
    expect(hits).toEqual([]);
  });
});
