"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Details, Empty, ErrorBox, Field, Loading, Page, inputCls } from "@/components/ui";
import { PhotoPicker } from "@/components/ShopPhotos";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits } from "@/lib/order";
import { sendPhotos } from "@/lib/photo";
import { countedLines, type Arrival } from "@/lib/trading";
import { useApi } from "@/lib/useApi";

const box = `${inputCls} !min-h-12 !text-base`;

function Count({ a, onSaved }: { a: Arrival; onSaved: () => void }) {
  const { t, lang } = useLang();
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [damaged, setDamaged] = useState<Record<number, string>>({});
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    const c = countedLines(a, typed, damaged);
    if (!c) return setProblem(t("rcNeedAll"));
    if (c.differs && note.trim().length < 3) return setProblem(t("rcNeedNote"));
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/receipts/${a.day}`, { method: "POST", json: { lines: c.lines, note: note.trim() || null } });
      if (await sendPhotos(`/trade/dealer/receipts/${a.day}/photos`, photos)) toast.success(t("rcSaved"));
      else toast.error(t("rcPhotoLost")); // the count itself is saved
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Card title={digits(readableDay(a.day, dhakaToday(), lang) || a.day, lang)}>
      <div className="space-y-3" data-testid="arrival">
        <ul className="divide-y divide-hairline">
          {a.lines.map((l) => (
            <li key={l.product_id}>
              <label className="flex items-center justify-between gap-3 py-2 text-base text-ink">
                <span className="min-w-0 break-words">{l.name}<span className="block text-ink-2">{digits(t(l.sent == null ? "rcSentOnly" : "rcSent", { cartons: l.cartons, n: l.sent ?? "" }), lang)}</span></span>
                <input className={`${box} !w-24 shrink-0 text-center tabular-nums`} inputMode="numeric" aria-label={`${l.name}: ${t("rcGot")}`} value={typed[l.product_id] ?? ""} data-testid="got-qty" onChange={(e) => setTyped({ ...typed, [l.product_id]: e.target.value })} />
              </label>
            </li>
          ))}
        </ul>
        <Details summary={t("rcDamaged")}><div className="space-y-3">
          {a.lines.map((l) => <label key={l.product_id} className="flex items-center justify-between gap-3 text-base text-ink"><span className="min-w-0 break-words">{l.name}</span>
            <input className={`${box} !w-24 shrink-0 text-center tabular-nums`} inputMode="numeric" aria-label={`${l.name}: ${t("rcDamaged")}`} value={damaged[l.product_id] ?? ""} data-testid="damaged-qty" onChange={(e) => setDamaged({ ...damaged, [l.product_id]: e.target.value })} /></label>)}
          <PhotoPicker lang={lang} photos={photos} onChange={setPhotos} max={4} />
        </div></Details>
        <Field label={t("rcNote")}><input className={box} maxLength={500} value={note} data-testid="got-note" onChange={(e) => setNote(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" onClick={save} loading={busy} testId="got-save">{t("rcSave")}</Button>
      </div>
    </Card>
  );
}

export default function ReceiptsPage() {
  const { t } = useLang();
  const { data, error, reload } = useApi<Arrival[]>("/trade/dealer/receipts");
  return (
    <Page title={t("rcTitle")} back={{ href: "/dealer", label: t("today") }}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("rcTitle")} /> : !data.length ? <Empty title={t("rcEmpty")}>{t("rcEmptyText")}</Empty>
        : data.map((a) => <Count key={a.day} a={a} onSaved={reload} />)}
    </Page>
  );
}
