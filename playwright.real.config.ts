import { defineConfig, devices } from '@playwright/test'

// Local only: needs `make api` and `pnpm dev` (VITE_API_MODE=real) running, and SEED_PASSWORD in the environment.
export default defineConfig({
  testDir: 'tests/e2e-real',
  workers: 1,
  timeout: 600_000,
  expect: { timeout: 60_000 },
  reporter: 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    locale: 'en-GB',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
