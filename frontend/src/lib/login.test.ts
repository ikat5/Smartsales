import { describe, expect, it } from "vitest";
import { classifyLogin, loginError } from "./login";

describe("classifyLogin", () => {
  it("accepts an email, trims it and lowercases it", () => {
    expect(classifyLogin("  Management@Kohinoor.Demo ")).toEqual({ ok: true, kind: "email", value: "management@kohinoor.demo" });
  });
  it.each(["01712345678", "+8801712345678", "8801712345678", "008801712345678", "017 1234 5678", "017-1234-5678", "+880 1712-345 678", "(017) 12345678"])("accepts the mobile form %s", (raw) => {
    expect(classifyLogin(raw)).toEqual({ ok: true, kind: "phone", value: "+8801712345678" });
  });
  it("rejects a 10-digit number and says what a mobile number looks like", () => {
    const r = classifyLogin("1712345678");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("01712345678");
  });
  it("rejects letters in a number", () => {
    expect(classifyLogin("0171234abcd").ok).toBe(false);
  });
  it("rejects an email with no domain", () => {
    expect(classifyLogin("name@company").ok).toBe(false);
    expect(classifyLogin("@company.com").ok).toBe(false);
  });
  it("asks for input when empty or only spaces", () => {
    for (const raw of ["", "   ", "\t\n"]) {
      const r = classifyLogin(raw);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/^Enter your email or mobile number/);
    }
  });
});

describe("loginError", () => {
  it("puts a wrong password next to the password and says what to do", () => {
    const e = loginError(401);
    expect(e.field).toBe("password");
    expect(e.message).toMatch(/administrator/);
  });
  it("sends a rejected login format back to the login field", () => {
    expect(loginError(422).field).toBe("identifier");
  });
  it("says to wait when there were too many tries", () => {
    expect(loginError(429).message).toMatch(/wait/i);
  });
  it.each([500, 502, 503])("calls %i a busy server and says to try again", (s) => {
    expect(loginError(s).message).toMatch(/busy.*try again/i);
  });
  it("calls a network failure (no status) a connection problem", () => {
    expect(loginError(null).message).toMatch(/internet/i);
  });
  it("still gives a sentence for an unknown status and never a raw error", () => {
    const m = loginError(418).message;
    expect(m).toMatch(/^[A-Z].*\.$/);
    expect(m).not.toMatch(/418|Request failed/);
  });
});
