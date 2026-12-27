import { defineConfig } from "@playwright/test";

// Runs against the production build: `npm run build` first. Reuses servers already running on 8000/3000.
// E2E_BASE_URL=https://... tests a deployed site instead (no local servers are started).
const LIVE = process.env.E2E_BASE_URL;
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: LIVE ?? "http://localhost:3000", serviceWorkers: "block" }, // offline.spec.ts allows it: the faked API must see every request
  webServer: LIVE ? [] : [
    { command: "cd ../backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000", url: "http://127.0.0.1:8000/health", reuseExistingServer: true, timeout: 120_000 },
    { command: "npm run start", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000 },
  ],
});
