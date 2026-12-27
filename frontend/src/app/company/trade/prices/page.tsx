"use client";
import { useState } from "react";
import { toast } from "sonner";
import { useSession } from "@/components/Shell";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, Card, Empty, ErrorBox, Field, LinkButton, Loading, Page, inputCls } from "@/components/ui";
import { usePicture } from "@/components/app/patterns";
import { ApiError, api } from "@/lib/api";
import { parseAmount } from "@/lib/delivery";
import { longDate } from "@/lib/format";
import { dhakaToday } from "@/lib/inbox";
import { money } from "@/lib/order";
import { photoForm, shrinkPhoto } from "@/lib/photo";
import { useApi } from "@/lib/useApi";

type Change = { id: number; from_day: string; ptr: number; old_ptr: number | null; waiting: boolean };
type Row = { id: number; sku: string; name: string; mrp: number | null; price: number | null; picture?: string | null; discontinued_on: string | null; changes: Change[] };
const SHOWN = 30;

/** The picture every app shows for this product. */
function Picture({ r, readOnly, reload }: { r: Row; readOnly: boolean; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  async function pick(file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      await api(`/pictures/products/${r.id}`, { method: "PUT", body: photoForm("photo", [await shrinkPhoto(file)]) });
      toast.success("The picture is saved.");
      reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "This file is not a picture that can be read. Pick a JPEG or PNG.");
    } finally {
      setBusy(false);
    }
  }
  const src = usePicture(r.picture);
  if (!src && readOnly) return null;
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- a blob address, nothing for the image service to do */}
      {src && <img src={src} alt="" className="h-14 w-14 rounded-lg object-cover" data-testid="picture" />}
      {!readOnly && <label className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink-2 underline focus-within:outline focus-within:outline-2">{busy ? "Saving" : r.picture ? "Change picture" : "Add picture"}
        <input type="file" accept="image/*" className="sr-only" disabled={busy} data-testid="picture-input" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} /></label>}
    </div>
  );
}

function Product({ r, readOnly, reload }: { r: Row; readOnly: boolean; reload: () => void }) {
  const today = dhakaToday();
  const [price, setPrice] = useState("");
  const [day, setDay] = useState(today);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function run(what: string, path: string, init: { method: string; json?: unknown }) {
    setBusy(true);
    setProblem(null);
    try {
      await api(path, init);
      toast.success(what);
      setPrice("");
      reload();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function save() {
    const v = parseAmount(price);
    if (typeof v !== "number" || v <= 0) return setProblem("Enter the new price, for example 42.50.");
    void run("The price is saved.", `/trade/prices/${r.id}`, { method: "POST", json: { ptr: v, from_day: day } });
  }
  return (
    <li className="space-y-3 py-4" data-testid="price-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0"><div className="break-words font-medium text-ink">{r.name}</div><div className="text-sm text-ink-2">{r.sku}{r.mrp != null && ` · MRP ${money(r.mrp, "en")}`}</div></div>
        <div className="flex items-center gap-3">{r.discontinued_on && <StatusPill status="problem" label="Not sold" />}<span className="text-lg font-semibold tabular-nums text-ink" data-testid="price-now">{r.price == null ? "No price" : money(r.price, "en")}</span></div>
      </div>
      <Picture r={r} readOnly={readOnly} reload={reload} />
      {!readOnly && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-32"><Field label="New trade price"><input className={`${inputCls} tabular-nums`} inputMode="decimal" value={price} data-testid="price-new" onChange={(e) => setPrice(e.target.value)} /></Field></div>
          <div className="w-44"><Field label="From this day"><input className={inputCls} type="date" min={today} value={day} data-testid="price-day" onChange={(e) => e.target.value && setDay(e.target.value)} /></Field></div>
          <Button onClick={save} loading={busy} testId="price-save">Save price</Button>
          <Button kind="secondary" disabled={busy} testId="price-sale" onClick={() => run(r.discontinued_on ? "The product is sold again." : "The product is no longer sold.", `/trade/products/${r.id}/sale`, { method: "PUT", json: { on_sale: !!r.discontinued_on } })}>{r.discontinued_on ? "Sell again" : "Stop selling"}</Button>
        </div>
      )}
      {problem && <ErrorBox error={problem} />}
      {r.changes.length > 0 && (
        <ul className="space-y-1 text-sm text-ink-2">
          {r.changes.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2" data-testid="price-change">
              <span>{money(c.ptr, "en")} from {longDate(c.from_day)}{c.old_ptr != null && ` (before: ${money(c.old_ptr, "en")})`}</span>
              {c.waiting && <><StatusPill status="watch" label="Not started" />{!readOnly && <Button kind="secondary" disabled={busy} onClick={() => run("The change is withdrawn.", `/trade/prices/${r.id}/${c.id}`, { method: "DELETE" })}>Withdraw</Button>}</>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function PricesPage() {
  const { readOnly } = useSession();
  const { data, error, reload } = useApi<Row[]>("/trade/prices");
  const [q, setQ] = useState("");
  const found = (data ?? []).filter((r) => `${r.name} ${r.sku}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Page title="Products and prices" back={{ href: "/company/trade", label: "Trade" }} intro="The trade price is what shops pay. A new price starts on the day you choose; orders that are already written keep theirs.">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what="Loading products" /> : !data.length ? <Empty title="No products yet" action={<LinkButton href="/company/setup">Add products</LinkButton>} /> : (
        <Card>
          <Field label="Find a product"><input className={inputCls} type="search" value={q} onChange={(e) => setQ(e.target.value)} data-testid="price-find" /></Field>
          <ul className="mt-2 divide-y divide-hairline">{found.slice(0, SHOWN).map((r) => <Product key={r.id} r={r} readOnly={readOnly} reload={reload} />)}</ul>
          {!found.length && <p className="mt-3 text-sm text-ink-2">No product matches.</p>}
          {found.length > SHOWN && <p className="mt-3 text-sm text-ink-2">{found.length - SHOWN} more. Search to find them.</p>}
        </Card>
      )}
    </Page>
  );
}
