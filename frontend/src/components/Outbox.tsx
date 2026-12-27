"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { SyncLine } from "@/components/app/patterns";
import { Button, Notice } from "@/components/ui";
import { translate, useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { again, flush, isSending, lastSent, onOutbox, pending, removeItem, restore, retryMs, tellWaiting, type Item } from "@/lib/outbox";
import { hhmm } from "@/lib/tracking";

/** Items that wait on this phone; re-renders when the list changes. */
export function useOutbox(): Item[] {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    const read = () => setItems(pending());
    read();
    return onOutbox(read);
  }, []);
  return items;
}

/** Says when there is no internet and what still waits on the phone, and sends it when the internet is back. */
export function Outbox() {
  const { t, lang } = useLang();
  const items = useOutbox();
  const [online, setOnline] = useState(true);
  const [asked, setAsked] = useState<string | null>(null);
  const waiting = items.filter((i) => !i.error), refused = items.filter((i) => i.error);
  const any = waiting.length > 0;
  useEffect(() => {
    if (process.env.NODE_ENV === "production") navigator.serviceWorker?.register("/sw.js", { scope: "/sr" }).catch(() => undefined); // without it the open page still works
    let id: ReturnType<typeof setTimeout>, dead = false;
    const go = async () => {
      clearTimeout(id);
      setOnline(navigator.onLine);
      if (navigator.onLine) {
        const n = await flush();
        if (n) toast.success(digits(translate(lang, "offSent", { n }), lang));
        await tellWaiting();
      }
      if (!dead) id = setTimeout(go, any ? retryMs() : 300_000);
    };
    const shown = () => { if (document.visibilityState === "visible") void go(); };
    void restore(); // also without internet
    void go();
    window.addEventListener("online", go);
    window.addEventListener("offline", go);
    document.addEventListener("visibilitychange", shown);
    return () => { dead = true; window.removeEventListener("online", go); window.removeEventListener("offline", go); document.removeEventListener("visibilitychange", shown); clearTimeout(id); };
  }, [any, lang]); // not `t`: it is new on every render, and flush() itself causes one
  if (online && !items.length) return null; // all is sent: the page "Me" says when
  const busy = online && isSending();
  return (
    <div className="mx-auto max-w-7xl space-y-2 px-4 pt-3 sm:px-6" data-testid="outbox">
      {(!online || any) && (
        <Notice kind="warn">
          <span data-testid="sync-state">{!online && `${t("offNow")} `}{any && digits(t(busy ? "syncBusy" : "offWaiting", { n: waiting.length }), lang)}</span>
          {any && online && !busy && <span className="mt-2 block"><Button size="lg" kind="secondary" onClick={() => void flush()} testId="sync-now">{t("syncNow")}</Button></span>}
        </Notice>
      )}
      {refused.map((i) => (
        <div key={i.id} className="space-y-2 rounded-xl bg-problem-50 p-3 text-ink" role="alert" data-testid="refused">
          <p className="break-words font-medium">{t("offRefused")}: {i.label}</p>
          <p className="break-words">{i.error}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="lg" onClick={() => void again(i.id)} testId="refused-again">{t("retry")}</Button>
            {asked === i.id ? <Button size="lg" kind="danger" onClick={() => removeItem(i.id)} testId="refused-remove">{t("offRemoveYes")}</Button>
              : <Button size="lg" kind="secondary" onClick={() => setAsked(i.id)} testId="refused-ask">{t("offRemove")}</Button>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** For the page "Me": what waits, or when everything was sent. The details stand on top of every page while something waits. */
export function SyncState() {
  const { t, lang } = useLang();
  const items = useOutbox();
  const [sent, setSent] = useState<number | null>(null);
  useEffect(() => setSent(lastSent()), [items]);
  const refused = items.filter((i) => i.error).length;
  return (
    <div className="space-y-1">
      <SyncLine waiting={items.length - refused} refused={refused} onFix={() => window.scrollTo({ top: 0, behavior: "smooth" })} />
      {!items.length && sent && <p className="ap-detail px-4">{digits(t("syncDone", { time: hhmm(sent) }), lang)}</p>}
    </div>
  );
}
