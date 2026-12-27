"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Notice } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { again, flush, onOutbox, pending, removeItem, type Item } from "@/lib/outbox";

const RETRY_MS = 30_000;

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
    const go = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) void flush().then((n) => { if (n) toast.success(digits(t("offSent", { n }), lang)); });
    };
    go();
    window.addEventListener("online", go);
    window.addEventListener("offline", go);
    const id = any ? setInterval(go, RETRY_MS) : undefined;
    return () => { window.removeEventListener("online", go); window.removeEventListener("offline", go); clearInterval(id); };
  }, [any, t, lang]);
  if (online && !items.length) return null;
  return (
    <div className="mx-auto max-w-7xl space-y-2 px-4 pt-3 sm:px-6" data-testid="outbox">
      {(!online || any) && <Notice kind="warn">{!online && `${t("offNow")} `}{any && digits(t("offWaiting", { n: waiting.length }), lang)}</Notice>}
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
