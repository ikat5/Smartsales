import { expect, test } from "vitest";
import { hex, isPhoneApp, oneLang, readAppWork } from "./phoneApp";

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

test("reads the work of the app, and knows an app that has no buttons for the page", () => {
  const app = (work: string) => ({ work: () => work, startWork: () => undefined });
  expect(readAppWork(app('{"state":"on","busy":false,"text":"চালু · On"}'))).toEqual({ state: "on", busy: false, text: "চালু · On" });
  expect(readAppWork(app("{}"))).toEqual({ state: "idle", busy: false, text: "" });
  expect(readAppWork(app("no json"))).toBeNull();
  expect(readAppWork({ edges: () => undefined })).toBeNull();
  expect(readAppWork(undefined)).toBeNull();
  expect([oneLang("চালু · On", "bn"), oneLang("চালু · On", "en"), oneLang("One", "en")]).toEqual(["চালু", "On", "One"]);
});
