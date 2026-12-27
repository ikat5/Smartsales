// API client: bearer token from localStorage. Company users act on their own company; admins use /admin endpoints.
export type Me = {
  user_id: string;
  email: string | null;
  phone?: string | null;
  role: "admin" | "company_user" | "production" | "dealer" | "sr" | "shop";
  company_id: string | null;
  company_slug: string | null;
  salesman_id?: number | null;
  dealer_id?: number | null;
};

const TOKEN = "ss_token";
const ME = "ss_me";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const browser = () => typeof window !== "undefined";

export const session = {
  token: () => (browser() ? localStorage.getItem(TOKEN) : null),
  me: (): Me | null => {
    const v = browser() ? localStorage.getItem(ME) : null;
    return v ? (JSON.parse(v) as Me) : null;
  },
  save: (token: string, me: Me) => {
    localStorage.setItem(TOKEN, token);
    localStorage.setItem(ME, JSON.stringify(me));
  },
  clear: () => [TOKEN, ME, "ss_company"].forEach((k) => localStorage.removeItem(k)),
};

function message(body: unknown, status: number): string {
  const d = (body as { detail?: unknown } | null)?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => (x as { msg?: string }).msg ?? JSON.stringify(x)).join("; ");
  return `Request failed (${status})`;
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const t = session.token();
  if (t) headers.set("Authorization", `Bearer ${t}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  }
  const res = await fetch("/api" + path, { ...init, headers, body });
  if (res.status === 401 && browser() && !path.startsWith("/auth")) {
    session.clear();
    window.location.href = "/signin";
  }
  const type = res.headers.get("content-type") ?? "";
  const text = await res.text(); // 204 and other empty replies have no body to parse
  const data = text && type.includes("json") ? JSON.parse(text) : text || undefined;
  if (!res.ok) throw new ApiError(res.status, message(data, res.status));
  return data as T;
}

export async function download(path: string, filename: string) {
  const t = session.token();
  const res = await fetch("/api" + path, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
  if (!res.ok) throw new ApiError(res.status, `Download failed (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function signIn(token: string): Promise<Me> {
  localStorage.setItem(TOKEN, token);
  const me = await api<Me>("/auth/me");
  session.save(token, me);
  return me;
}

export type Job = { id: string; kind: string; status: string; result: unknown; error: string | null };

/** A picture that needs the sign-in, as an address an <img> can show. The caller revokes it. */
export async function photoUrl(path: string): Promise<string> {
  const res = await fetch("/api" + path, { headers: { Authorization: `Bearer ${session.token()}` } });
  if (!res.ok) throw new ApiError(res.status, `Photo failed (${res.status})`);
  return URL.createObjectURL(await res.blob());
}

const PUSH = "ss_push"; // the Android app writes Firebase's address of this phone here and then fires the event of the same name
/** Sends news to this phone while the app is closed. Only in the Android app; again when the language changes. */
export function followPush(lang: string): () => void {
  const tell = () => {
    const token = localStorage.getItem(PUSH);
    if (token) void api("/news/device", { method: "POST", json: { token, lang } }).catch(() => undefined); // the bell works without it, and the next page start tries again
  };
  tell();
  window.addEventListener(PUSH, tell);
  return () => window.removeEventListener(PUSH, tell);
}
/** Before signing out: this phone gets no more news. `keepalive` lets the request finish after the page is gone. */
export function stopPush() {
  const token = localStorage.getItem(PUSH);
  if (token && session.token()) void fetch("/api/news/device/off", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token()}` }, body: JSON.stringify({ token }) }).catch(() => undefined);
}

/** Poll a job until it leaves queued/running. */
export async function waitForJob(id: string, onTick?: (j: Job) => void, everyMs = 2000): Promise<Job> {
  for (;;) {
    const j = await api<Job>(`/jobs/${id}`);
    onTick?.(j);
    if (!["queued", "running"].includes(j.status)) return j;
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
