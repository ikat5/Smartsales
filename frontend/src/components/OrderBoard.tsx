"use client";
import { LayoutGroup, MotionConfig, motion } from "motion/react";
import { useSyncExternalStore } from "react";
import { StatusPill } from "@/components/kit/status-pill";
import { BOARD_ORDER, groupOrders } from "@/lib/board";
import { orderStatusKey, type DealerOrder, type OrderStatus } from "@/lib/delivery";
import { shortDate } from "@/lib/format";
import { useLang, type Lang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { SPRING_MORPH } from "@/lib/motion";
import { digits, money } from "@/lib/order";
import type { Status } from "@/lib/status";

// Awaiting delivery needs the dealer, so it is "watch"; a cancelled order is a problem. The word always shows.
export const STATUS_OF: Record<OrderStatus, Status> = { requested: "watch", placed: "watch", delivered: "good", part_delivered: "watch", cancelled: "problem" };

const WIDE = "(min-width: 1024px)";
/** True at 1024 px and up; false on the server. */
export function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

const shopOf = (o: DealerOrder) => o.shop_name ?? o.shop_owner ?? `#${o.shop_id}`;

export function OrderBoard({ orders, view, onOpen, lang }: { orders: DealerOrder[]; view: "board" | "table"; onOpen: (o: DealerOrder) => void; lang: Lang }) {
  const { t } = useLang();
  const today = dhakaToday();
  const pill = (o: DealerOrder) => <StatusPill status={STATUS_OF[o.status]} label={t(orderStatusKey(o.status))} testId={`order-status-${o.id}`} />;
  const day = (o: DealerOrder) => readableDay(o.delivery_day, today, lang) || shortDate(o.delivery_day);
  const groups = groupOrders(orders);
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup>
        {view === "board" ? (
          <div className="flex snap-x gap-3 overflow-x-auto sm:grid sm:grid-cols-5 sm:overflow-visible" data-testid="order-board">
            {BOARD_ORDER.map((s) => (
              <section key={s} className="w-[85vw] shrink-0 snap-start sm:w-auto" data-testid={`board-col-${s}`}>
                <header className="mb-2 flex items-center justify-between gap-2 px-1">
                  <StatusPill status={STATUS_OF[s]} label={t(orderStatusKey(s))} />
                  <span className="font-mono text-sm text-ink-3">{digits(String(groups[s].length), lang)}</span>
                </header>
                <div className="min-h-16 space-y-2 rounded-2xl bg-subtle p-2">
                  {groups[s].map((o) => (
                    <motion.button
                      key={o.id}
                      layoutId={`order-${o.id}`}
                      transition={SPRING_MORPH}
                      type="button"
                      onClick={() => onOpen(o)}
                      data-testid="order"
                      className="block min-h-12 w-full rounded-xl border border-hairline bg-surface p-3 text-left hover:border-hairline-strong"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[13px] text-ink-3">{o.order_no}</span>
                      </span>
                      <span className="block text-sm font-medium text-ink">{shopOf(o)}</span>
                      <span className="block text-[13px] text-ink-2">{o.market_name ?? "–"}</span>
                      <span className="mt-1 block font-mono text-sm text-ink">{money(o.ordered_total_value, lang)}</span>
                    </motion.button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto" data-testid="order-table">
            <table className="min-w-full text-sm tabular-nums">
              <thead>
                <tr className="text-left text-[13px] text-ink-3">
                  {[t("colOrder"), t("shopName"), t("colMarket"), t("deliveryDay"), t("colStatus")].map((h) => <th key={h} scope="col" className="whitespace-nowrap px-2 py-2 font-medium">{h}</th>)}
                  {[t("totalsOrdered"), t("totalsDelivered")].map((h) => <th key={h} scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <motion.tr
                    key={o.id}
                    layoutId={`order-${o.id}`}
                    transition={SPRING_MORPH}
                    tabIndex={0}
                    onClick={() => onOpen(o)}
                    onKeyDown={(e) => { if (e.key === "Enter") onOpen(o); }}
                    data-testid="order"
                    className="cursor-pointer border-b border-hairline last:border-0 hover:bg-subtle"
                  >
                    <td className="px-2 py-2 font-mono">{o.order_no}</td>
                    <td className="px-2 py-2">{shopOf(o)}</td>
                    <td className="px-2 py-2">{o.market_name ?? "–"}</td>
                    <td className="whitespace-nowrap px-2 py-2">{day(o)}</td>
                    <td className="px-2 py-2">{pill(o)}</td>
                    <td className="px-2 py-2 text-right font-mono">{money(o.ordered_total_value, lang)}</td>
                    <td className="px-2 py-2 text-right font-mono">{money(o.delivered_total_value, lang)}</td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LayoutGroup>
    </MotionConfig>
  );
}
