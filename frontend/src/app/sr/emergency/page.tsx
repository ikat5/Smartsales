"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Btn } from "@/components/app/patterns";
import { EmStatus, HandOver, Transfers, actionText, transferLines } from "@/components/Emergency";
import { ErrorBox, Field, Loading, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { clock12 } from "@/lib/appLook";
import type { MyEmergencies, Transfer } from "@/lib/emergency";
import { useLang } from "@/lib/i18n";
import { QUEUED, send } from "@/lib/outbox";
import { digits } from "@/lib/order";
import { shrinkPhoto } from "@/lib/photo";
import { useApi } from "@/lib/useApi";
import { Problem } from "../Problem";

/** Goods or cash another salesman hands over: they count for this one only after the count. */
function Take({ x, onDone }: { x: Transfer; onDone: () => void }) {
  const { t, lang } = useLang();
  const [no, setNo] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function answer(accept: boolean) {
    if (!accept && note.trim().length < 3) return setProblem(t("emNeedNote"));
    setBusy(true);
    setProblem(null);
    try { await api(`/field/sr/transfers/${x.id}/answer`, { method: "POST", json: { accept, note: note.trim() || null } }); onDone(); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <section className="ap-need space-y-3" data-testid="take">
      <h2 className="ap-heading">{t("emGives", { name: x.giver })}</h2>
      <ul className="ap-text">{transferLines(x, lang).map((l) => <li key={l}>{l}</li>)}</ul>
      {no && <Field label={t("emRefuseWhy")}><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="take-note" /></Field>}
      {problem && <ErrorBox error={problem} />}
      {!no && <Btn onClick={() => answer(true)} loading={busy} testId="take-yes">{t("emTake")}</Btn>}
      <Btn kind="plain" onClick={() => (no ? void answer(false) : setNo(true))} disabled={busy} testId="take-no">{t("emRefuse")}</Btn>
    </section>
  );
}

/** Report an emergency, see what the dealer decided, stop and go on, and hand over goods and cash. */
export default function SrEmergencyPage() {
  const { t, lang } = useLang();
  const { data: d, error, reload } = useApi<MyEmergencies>("/field/sr/emergencies");
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function run(act: () => Promise<unknown>) {
    setBusy(true);
    setProblem(null);
    try { if ((await act()) === QUEUED) toast.success(t("offSaved")); reload(); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  async function add(id: number, f: File | undefined) {
    if (!f) return;
    await run(async () => {
      const body = new FormData();
      body.append("file", f.type.startsWith("video/") ? f : await shrinkPhoto(f), f.name || "photo.jpg");
      await api(`/field/sr/emergencies/${id}/files`, { method: "POST", body });
      toast.success(t("emAdded"));
    });
    if (file.current) file.current.value = "";
  }
  const open = d?.reports.find((r) => r.status !== "resolved");
  return (
    <AppPage title={t("emTitle")} back="/sr" ready={!!d || !!error}>
      {d?.transfers.map((x) => <Take key={x.id} x={x} onDone={reload} />)}
      {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what={t("emTitle")} /> : d.reports.length > 0 && (
        <section className="space-y-4"><h2 className="ap-heading">{t("emMine")}</h2>
          {d.reports.map((r) => (
            <div key={r.id} className="space-y-3" data-testid="my-report">
              <p className="ap-name">{t(`emt_${r.type}`)}, {digits(clock12(r.reported_at), lang)}</p>
              <EmStatus e={r} lang={lang} />
              <ul className="ap-text">{r.answers.map((a, i) => <li key={i}>{digits(clock12(a.at), lang)} · {actionText(a.action, "", lang)}{a.note && `: ${a.note}`}</li>)}</ul>
              {r === open && <>
                <Btn kind="soft" disabled={busy} testId={r.paused ? "go-on" : "stop"} onClick={() => run(() => send(`/field/sr/emergencies/${r.id}/${r.paused ? "resume" : "pause"}`, {}, { label: t("emTitle") }))}>{t(r.paused ? "emGoOn" : "emStop")}</Btn>
                <label className="ap-btn cursor-pointer" data-kind="plain">{t("emAddFile")}<input ref={file} type="file" accept="image/*,video/*" className="sr-only" disabled={busy} data-testid="em-file" onChange={(e) => void add(r.id, e.target.files?.[0])} /></label>
              </>}
            </div>
          ))}
          {problem && <ErrorBox error={problem} />}
          {open && <HandOver held={d.holds} team={d.team} from={null} path={`/field/sr/emergencies/${open.id}/transfers`} lang={lang} onDone={reload} />}
          <Transfers rows={d.given} lang={lang} />
        </section>
      )}
      <section className="space-y-3"><h2 className="ap-heading">{t("emReport")}</h2><p className="ap-text text-ink-2">{t("emIntro")}</p><Problem onSent={reload} /></section>
    </AppPage>
  );
}
