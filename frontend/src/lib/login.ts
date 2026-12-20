// Mirrors backend/app/security.py (parse_login_identifier) so mistakes are caught before sending; the backend stays the trust boundary.
export type LoginField = "identifier" | "password";
export type ClassifiedLogin = { ok: true; kind: "email" | "phone"; value: string } | { ok: false; message: string };

export const HINT = "Email, or mobile number such as 01712345678";
export const EMPTY_PASSWORD = "Enter your password.";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function classifyLogin(raw: string): ClassifiedLogin {
  const s = raw.trim();
  if (!s) return { ok: false, message: "Enter your email or mobile number." };
  if (s.includes("@")) {
    return EMAIL.test(s) ? { ok: true, kind: "email", value: s.toLowerCase() } : { ok: false, message: "That email looks incomplete. Use the form name@company.com." };
  }
  let p = s.replace(/[\s\-().]+/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  else if (/^01\d{9}$/.test(p)) p = "+88" + p;
  else if (/^8801\d{9}$/.test(p)) p = "+" + p;
  if (!/^\+8801\d{9}$/.test(p)) return { ok: false, message: "That is not a Bangladesh mobile number. Use 11 digits starting with 01, such as 01712345678, or type your email." };
  return { ok: true, kind: "phone", value: p };
}

/** What to tell the person and which field to put it under. `status` is null when the request never got an answer. */
export function loginError(status: number | null): { field: LoginField; message: string } {
  if (status === 401) return { field: "password", message: "That login and password do not match. Check both and try again, or ask your administrator to reset your password." };
  if (status === 422) return { field: "identifier", message: "The server did not accept that email or mobile number. Check it and try again." };
  if (status === 429) return { field: "password", message: "Too many tries. Wait a minute, then try again." };
  if (status !== null && status >= 500) return { field: "password", message: "The server is busy. Wait a moment, then try again." };
  if (status === null) return { field: "password", message: "No connection. Check your internet, then try again." };
  return { field: "password", message: "Sign in did not work. Try again, or ask your administrator." };
}
