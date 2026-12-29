import { en, translate, type Key, type Lang } from "./i18n";
import type { Cart, Product } from "./order";
import type { Status } from "./status";

export type AppStatus = "pending" | "assigned" | "visited" | "approved" | "rejected";
export type Photo = { id: string; type: string };
export type ShopDetails = { shop_name: string; owner_name: string; phone: string; address: string; shop_type: string };
export type Spot = { lon: number; lat: number; accuracy_m: number | null; location_source: "gps" | "pin" };
export type MyShop = ShopDetails & Spot & {
  status: AppStatus; photos: Photo[]; due_day: string | null; dealer: string | null; salesman?: string | null; area: string | null;
  can_order: boolean; editable: boolean; claim_shop_id?: number | null; claim_shop?: string | null; timeline: { ts: string; kind: string; reason: string | null }[];
};
export type ShopProduct = Product & { category: string | null; mrp: number | null; source_tag: string; in_stock?: boolean | null };
export type ShopOrderStatus = "requested" | "placed" | "delivered" | "part_delivered" | "cancelled";
export type ShopOrder = {
  id: number; order_no: string; order_day: string; delivery_day: string; status: ShopOrderStatus; dealer: string | null; dealer_phone: string | null;
  own: boolean; total: number; source_tag: string; rest_open?: boolean;
  delivered_total?: number; pending_qty?: number; pending_total_value?: number; cancelled_qty?: number; cancelled_total_value?: number;
  lines: { product_id: number; name: string; qty: number; unit_price: number; delivered_qty: number | null; pending_qty?: number }[];
  events: { ts: string; status: string; actor_role: string; reason: string | null }[];
};
export type Request = ShopDetails & Spot & {
  id: number; status: AppStatus; market_id: number | null; market: string | null; dealer: string | null; salesman: string | null; salesman_id: number | null;
  due_day: string | null; area: string | null; photos: Photo[]; created_at: string; last_login_at?: string | null; last_order_day?: string | null;
};
export type Claim = {
  id: number; name: string; owner_name: string | null; phone: string | null; address: string | null; distance_m: number | null; same_phone: boolean; has_account: boolean;
  rivals: { id: number; owner_name: string; phone: string; created_at: string }[];
};
export type RequestDetail = Request & {
  claim?: Claim | null;
  events: { ts: string; kind: string; actor_role: string; reason: string | null }[];
  visits: { id: number; visited_at: string; distance_m: number; accuracy_m: number | null; checklist: Record<string, boolean>; note: string | null; photos: Photo[]; salesman: string | null }[];
  duplicates: { kind: "shop" | "request"; id: number; name: string | null; owner_name: string | null; distance_m: number | null; signs: string[] }[];
  salesmen: { id: number; name: string }[];
  routes: { id: number; name: string; market: string; near: boolean }[];
  markets: { id: number; name: string }[];
};

export const APP_STATUS: Record<AppStatus, { label: Key; text: Key; status: Status }> = {
  pending: { label: "appPending", text: "appPendingText", status: "watch" },
  assigned: { label: "appAssigned", text: "appAssignedText", status: "watch" },
  visited: { label: "appVisited", text: "appVisitedText", status: "watch" },
  approved: { label: "appApproved", text: "appApprovedText", status: "good" },
  rejected: { label: "appRejected", text: "appRejectedText", status: "problem" },
};

const EVENTS: Record<string, Key> = {
  submitted: "evSubmitted", resubmitted: "evResubmitted", routed: "evRouted", assigned: "evAssigned", visited: "evVisited", revisit: "evRevisit",
  approved: "evApproved", rejected: "evRejected", claimed: "evClaimed", claim_dropped: "evClaimDropped",
};
export const eventKey = (kind: string): Key | null => EVENTS[kind] ?? null;

const ORDER_EVENTS: Record<string, Key> = {
  requested: "oeRequested", placed: "oePlaced", delivered: "statusDelivered", part_delivered: "statusPartDelivered", cancelled: "statusCancelled",
  failed: "timelineFailed", rest_closed: "oeRestClosed",
};
export const orderEventKey = (s: string): Key | null => ORDER_EVENTS[s] ?? null;

export const isOpen = (r: Pick<Request, "status">) => r.status !== "approved" && r.status !== "rejected";

/** Farther than this the reviewer sees the distance as a warning. Twice the shop geofence of config/erp.yaml, as phones err indoors. */
export const FAR_M = 200;

const BD_MOBILE = /^(?:\+?880|0088|0)1\d{9}$/;
/** What stops the form, as the name of a text; null when it can be sent. The server checks everything again. */
export function joinProblem(f: ShopDetails, spot: Spot | null, password?: string): Key | null {
  if (![f.shop_name, f.owner_name, f.shop_type].every((x) => x.trim().length > 1) || f.address.trim().length < 5) return "needAll";
  if (password !== undefined) {
    if (!BD_MOBILE.test(f.phone.replace(/[\s\-().]/g, ""))) return "needMobile";
    if (password.length < 10) return "needPassword";
  }
  return spot ? null : "placeMissing";
}

export const orderLines = (cart: Cart) => Object.entries(cart).map(([id, l]) => ({ product_id: Number(id), qty: l.qty }));

/** An old order as a new cart: only pieces are copied, never the price. Products no longer sold are named, not dropped in silence. */
export function reorder(o: Pick<ShopOrder, "lines">, products: Pick<ShopProduct, "id">[]): { cart: Cart; dropped: string[] } {
  const sold = new Set(products.map((p) => p.id));
  const keep = o.lines.filter((l) => sold.has(l.product_id));
  return {
    cart: Object.fromEntries(keep.map((l) => [l.product_id, { qty: l.qty, refused: false }])),
    dropped: o.lines.filter((l) => !sold.has(l.product_id)).map((l) => l.name),
  };
}

/** Pieces the dealer cuts, and what stops the answer. */
export function answerProblem(lines: { product_id: number; qty: number }[], send: Record<number, number>, reason: string, accept: boolean): Key | null {
  const cut = lines.some((l) => (send[l.product_id] ?? l.qty) < l.qty);
  if (accept && lines.every((l) => (send[l.product_id] ?? l.qty) === 0)) return "ansNothing";
  return (!accept || cut) && reason.trim().length < 3 ? "ansNeedReason" : null;
}

/** Width and height that fit in `max`, never larger than the picture. */
export function fitSize(w: number, h: number, max: number): [number, number] {
  const k = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** Text for a value the server's config lists (`type_grocery`); a value added there later shows as it is written. */
export function optionLabel(lang: Lang, prefix: "type" | "check" | "dup", value: string): string {
  const key = `${prefix}_${value}`;
  return key in en ? translate(lang, key as Key) : value.replaceAll("_", " ");
}

export const mapLink = (p: { lon: number; lat: number }) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`;

export type RequestView = "all" | "new" | "check" | "ok" | "no";
/** Which of the dealer's lists a sign-up belongs to: nobody looked yet, being checked, accepted, refused. */
export const requestView = (s: AppStatus): Exclude<RequestView, "all"> => (s === "pending" ? "new" : s === "approved" ? "ok" : s === "rejected" ? "no" : "check");
