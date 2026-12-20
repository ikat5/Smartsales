import { expect, test } from "@playwright/test";

// Sign-in states with a faked API: no login and no database needed.
test.use({ viewport: { width: 360, height: 740 } });

test("a mistyped number is explained before anything is sent", async ({ page }) => {
  let sent = 0;
  await page.route("**/api/auth/login", (r) => { sent++; return r.fulfill({ status: 401, json: { detail: "x" } }); });
  await page.goto("/signin");
  await page.getByLabel("Email").fill("1712345678");
  await page.getByLabel("Password", { exact: true }).fill("whatever");
  await page.keyboard.press("Enter");
  const login = page.getByLabel("Email");
  await expect(login).toBeFocused();
  await expect(login).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#login-id-err")).toContainText("01712345678");
  expect(sent).toBe(0);
});

test("a wrong password keeps the login, focuses the password and says what to do", async ({ page }) => {
  await page.route("**/api/auth/login", (r) => r.fulfill({ status: 401, json: { detail: "Wrong email or password" } }));
  await page.goto("/signin");
  await page.getByLabel("Email").fill("017 1234-5678");
  await page.getByLabel("Password", { exact: true }).fill("nope");
  await page.getByRole("button", { name: "Sign in" }).click();
  const pw = page.getByLabel("Password", { exact: true });
  await expect(pw).toBeFocused();
  await expect(pw).toHaveAttribute("aria-describedby", "login-pw-err");
  await expect(page.locator("#login-pw-err")).toContainText("ask your administrator");
  await expect(page.getByLabel("Email")).toHaveValue("017 1234-5678");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("no connection says so, and the button is locked while the request runs", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((res) => (release = res));
  await page.route("**/api/auth/login", async (r) => { await held; await r.abort("failed"); });
  await page.goto("/signin");
  await page.getByLabel("Email").fill("a@b.co");
  await page.getByLabel("Password", { exact: true }).fill("secret");
  await page.getByRole("button", { name: "Sign in" }).click();
  const busy = page.getByRole("button", { name: "Signing in…" });
  await expect(busy).toBeDisabled();
  release();
  await expect(page.locator("#login-pw-err")).toContainText("No connection");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
});

test("the show-password button names what it will do", async ({ page }) => {
  await page.goto("/signin");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible();
});
