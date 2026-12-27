import { expect, test } from "vitest";
import { hex, isPhoneApp } from "./phoneApp";

test("only the Android app counts as the phone app", () => {
  expect(isPhoneApp("Mozilla/5.0 (Linux; Android 15; wv) Chrome/140 Mobile SalesgateApp/1.0")).toBe(true);
  expect(isPhoneApp("Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile")).toBe(false);
  expect(isPhoneApp("")).toBe(false);
});

test("gives the app a colour it can read", () => {
  expect(hex("rgb(14, 27, 51)")).toBe("#0e1b33");
  expect(hex("rgba(255, 196, 46, 0.5)")).toBe("#ffc42e");
  expect(hex("rgba(0, 0, 0, 0)")).toBeNull();
  expect(hex("color(srgb 1 1 1)")).toBeNull();
});
