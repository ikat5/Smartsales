import { defineConfig } from "@playwright/test";

// Runs against the production build: `npm run build` first. Reuses servers already running on 8000/3000.
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3000" },
  webServer: [
    { command: "cd ../backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000", url: "http://127.0.0.1:8000/health", reuseExistingServer: true, timeout: 120_000 },
    { command: "npm run start", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000 },
  ],
});
