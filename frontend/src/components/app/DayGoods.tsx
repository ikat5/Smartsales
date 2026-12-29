"use client";
import { useLang } from "@/lib/i18n";
import type { GoodsOfDay } from "@/lib/dealerOps";
import { digits, money } from "@/lib/order";
import { goodsBoxes } from "@/lib/srDay";

/** What the salesman carries today: the planned goods and the extra ones, each with received, delivered, given back and left. */
export function DayGoods({ goods }: { goods: GoodsOfDay[] }) {
  const { t, lang } = useLang();
  const n = (v: number) => digits(String(v), lang), boxes = goodsBoxes(goods);
  return (
    <div className="space-y-3" data-testid="day-goods">
      {([["dgNormal", boxes.normal], ["dgExtra", boxes.extra]] as const).map(([title, b]) => (
        <section key={title} className="ap-box" data-testid={title}>
          <h3 className="ap-name">{t(title)}</h3>
          {!b.rows.length ? <p className="ap-detail">{t(title === "dgNormal" && !goods.length ? "dgWait" : "dgNone")}</p> : <>
            <p className="ap-detail">{t("dgSum", { got: money(b.got_amount, lang), gone: money(b.gone_amount, lang) })}</p>
            <ul>{b.rows.map((r) => <li key={r.id} className="py-1"><span className="ap-text block break-words">{r.name}</span>
              <span className="ap-detail block">{t("dgRow", { got: n(r.got), gone: n(r.gone), left: n(r.left) })}{r.back > 0 && ` · ${t("dgBack", { n: n(r.back) })}`}</span></li>)}</ul>
          </>}
        </section>
      ))}
    </div>
  );
}
