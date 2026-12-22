import { expect, test } from "vitest";
import { isPhoneApp } from "./phoneApp";

test("only the Android app counts as the phone app", () => {
  expect(isPhoneApp("Mozilla/5.0 (Linux; Android 15; wv) Chrome/140 Mobile SalesgateApp/1.0")).toBe(true);
  expect(isPhoneApp("Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile")).toBe(false);
  expect(isPhoneApp("")).toBe(false);
});
