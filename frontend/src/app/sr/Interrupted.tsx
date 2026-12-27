"use client";
import { useEffect, useState } from "react";
import { useOutbox } from "@/components/Outbox";
import { Button, Card } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { inPhoneApp } from "@/lib/phoneApp";
import { lastSent } from "@/lib/outbox";
import { progress, nextShop, type RouteMap } from "@/lib/routeMap";
import { hhmm } from "@/lib/tracking";
import { markAlive, wasInterrupted } from "@/lib/workSession";

/** After a dead phone or a killed app: the day goes on where it stopped. Nothing is started a second time. */
export function Interrupted({ route }: { route: RouteMap }) {
  const { t, lang } = useLang();
  const items = useOutbox();
  const [show, setShow] = useState(false);
  useEffect(() => {
    const app = inPhoneApp();
    if (wasInterrupted(localStorage, window.location.search, app, Date.now())) setShow(true);
    const alive = () => markAlive(localStorage, Date.now());
    const told = () => setShow(true); // the Android app found its tracking stopped
    alive();
    const id = setInterval(alive, 60_000);
    window.addEventListener("ss_resumed", told);
    return () => { clearInterval(id); window.removeEventListener("ss_resumed", told); };
  }, []);
  if (!show) return null;
  const p = progress(route.shops), sent = lastSent(), last = route.path.at(-1), next = nextShop(route.shops);
  const rows: [string, string][] = [
    [t("intDone"), t("intOf", { done: p.done, n: p.n })], [t("intLeft"), String(p.left)], [t("intWaiting"), String(items.length)],
    [t("intSynced"), sent ? hhmm(sent) : t("intUnknown")], [t("intPlace"), last ? hhmm(last.ts) : t("intUnknown")],
  ];
  const close = () => { setShow(false); window.history.replaceState(null, "", window.location.pathname); };
  return (
    <Card title={t("intTitle")}>
      <div className="space-y-3" role="status" data-testid="interrupted">
        <p className="text-ink">{t("intText")}</p>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-2">{k}</dt><dd className="font-semibold tabular-nums text-ink">{digits(v, lang)}</dd></div>)}
        </dl>
        {next && <p className="text-ink">{t("intNext", { shop: next.name })}</p>}
        <Button size="lg" onClick={close} testId="interrupted-go">{t("intGo")}</Button>
      </div>
    </Card>
  );
}
