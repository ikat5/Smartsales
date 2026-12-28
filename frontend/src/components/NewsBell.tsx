"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { badge } from "@/lib/alerts";
import { api, followPush } from "@/lib/api";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { newsPage, newsText, type News } from "@/lib/trading";
import { useApi } from "@/lib/useApi";
import { Icon } from "./Icon";
import { Popover, PopoverContent, PopoverTrigger } from "./kit/popover";

const POLL_MS = 20_000;

/** Messages on a closed phone: gives the server this phone's address, and opens the page of the message that was tapped. */
export function usePushNews(role: string) {
  const { lang } = useLang();
  const router = useRouter();
  useEffect(() => followPush(lang), [lang]);
  useEffect(() => { // the app opens the home page with ?news=<kind> when a push message is tapped
    const kind = new URLSearchParams(window.location.search).get("news");
    if (kind) router.replace(newsPage(role, kind));
  }, [router, role]);
}

/** News for a shop, a dealer or a salesman. Opening the list marks what it shows as read. */
export function NewsBell({ role }: { role: string }) {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<News>("/news");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) reload(); }, POLL_MS);
    return () => clearInterval(id);
  }, [reload]);
  function toggle(now: boolean) {
    setOpen(now);
    // read when the list closes, so the marks stay while it is open; a lost request only leaves them for the next time
    if (!now && data?.unread) void api("/news/seen", { method: "POST", json: { up_to: data.items[0].at } }).then(reload, () => undefined);
  }
  const unread = data?.unread ?? 0;
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger aria-label={unread ? `${t("news")}, ${digits(t("newsNew", { n: unread }), lang)}` : t("news")} data-testid="news-bell" className="relative grid h-12 w-12 place-items-center rounded-full">
        <Icon name="bell" />
        {unread > 0 && <span data-testid="news-count" className="absolute right-0.5 top-0.5 min-w-5 rounded-full bg-ink px-1 text-center text-xs font-semibold leading-5 tabular-nums text-canvas">{digits(badge(unread), lang)}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" lang={lang} data-testid="news" className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 p-0 text-base">
        <h2 className="border-b border-line px-4 py-3 font-semibold text-ink">{t("news")}</h2>
        {error && <p role="alert" className="px-4 py-3 text-problem-700">{error}</p>}
        {data?.items?.length === 0 && <p className="px-4 py-4 text-ink-2">{t("newsNone")}</p>}
        <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
          {data?.items?.map((n) => (
            <li key={`${n.at}-${n.kind}-${n.subject}`}>
              <Link href={newsPage(role, n.kind)} onClick={() => toggle(false)} className="block min-h-14 px-4 py-3 active:bg-subtle">
                <span className={`block break-words ${n.unread ? "font-semibold text-ink" : "text-ink-2"}`}>{newsText(n.kind, lang)}</span>
                <span className="block break-words text-ink-2">{[n.subject, n.note].filter(Boolean).join(" · ")}</span>
                <time className="block text-sm text-ink-2">{digits(stamp(n.at, lang), lang)}</time>
              </Link>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
