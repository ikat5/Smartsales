"use client";
import { useState } from "react";
import { PingStatus } from "@/components/PingStatus";
import { Button, Card, Empty, ErrorBox, LinkButton, Loading, Notice, Page } from "@/components/ui";
import { api } from "@/lib/api";
import { checkInMessage, isCheckedIn, type CheckInReply } from "@/lib/checkin";
import { translate, useLang } from "@/lib/i18n";
import type { GeoProblem } from "@/lib/location";
import { useApi } from "@/lib/useApi";
import { getPosition } from "@/lib/useLocation";

type Today = {
  name: string | null;
  market: string | null;
  attendance: { status: "on_time" | "late"; checked_in_at: string; distance_m: number } | null;
};

export default function SrPage() {
  const { t, lang } = useLang();
  const today = useApi<Today>("/field/sr/today");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<CheckInReply | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function checkIn() {
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<CheckInReply>("/field/sr/check-in", { method: "POST", json: await getPosition() });
      setReply(r);
      if (isCheckedIn(r)) today.reload();
    } catch (e) {
      // getPosition rejects with the name of a text; the server's own messages (409) are already readable
      setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (today.error) return <ErrorBox error={`${t("loadError")} ${today.error}`} />;
  if (!today.data) return <Loading what={t("today")} />;
  const d = today.data;
  const done = d.attendance != null;
  // opened again after checking in: say so in the same words as the check-in reply
  const shown = reply ?? (d.attendance && d.market ? { result: "already" as const, market: d.market, radius_m: 0, work_start: "", ...d.attendance } : null);
  return (
    <Page title={d.name ? `${t("today")}: ${d.name}` : t("today")} icon="route">
      {!d.market ? (
        <Empty title={t("todayEmpty")}>{t("todayEmptyText")}</Empty>
      ) : (
        <Card title={t("todayMarket", { market: d.market })}>
          {shown && <Notice kind={shown.result === "too_far" || shown.status === "late" ? "warn" : "info"}>{checkInMessage(shown, lang)}</Notice>}
          {problem && <ErrorBox error={problem} />}
          {done && <PingStatus />}
          <div className="mt-3"><LinkButton href="/sr/shops">{t("shops")}</LinkButton></div>
          {!done && (
            <div className="mt-3">
              <Button onClick={checkIn} disabled={busy} testId="check-in">{busy ? t("checkingIn") : reply ? t("retry") : t("checkIn")}</Button>
            </div>
          )}
        </Card>
      )}
    </Page>
  );
}
