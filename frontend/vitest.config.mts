import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests cover the logic in src/lib (AGENTS.md practice 4); pages are covered by Playwright in e2e/.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.ts"],
    coverage: { provider: "v8", include: ["src/lib/**/*.ts"], reporter: ["text"] },
  },
});
