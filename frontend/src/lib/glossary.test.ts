import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GLOSSARY } from "./glossary";

// GLOSSARY.md is the source: every definition the app shows must be its row, word for word.
const rows = new Map(
  [...readFileSync(join(__dirname, "../../../GLOSSARY.md"), "utf8").matchAll(/^\| \*\*(.+?)\*\* \| (.+?) \|/gm)].map((m) => [m[1], m[2].trim()]),
);

describe("glossary", () => {
  it("defines the words outsiders may not know", () => {
    for (const t of ["SKU", "Lifting", "Primary sales", "Secondary sales (IMS)", "Geo-fence", "Wastage", "Hotspot", "Likely range", "Source badge", "Simulated"]) expect(GLOSSARY).toHaveProperty([t]);
  });
  it.each(Object.entries(GLOSSARY))("%s matches GLOSSARY.md", (term, meaning) => {
    expect(rows.get(term)).toBe(meaning);
  });
});
