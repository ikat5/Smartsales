"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { download } from "@/lib/api";
import { MAIN, PAGE_SIZE, areaChoices, change, dataCell, pageText, shownColumns, tablePath, valueOf, words, type DataColumn, type DataFilters, type DataOptions, type DataPage, type DataRow, type TableName } from "@/lib/dataTables";
import { useApi } from "@/lib/useApi";
import { Icon } from "./Icon";
import { TagBadge } from "./Tag";
import { Button, Card, Details, Empty, ErrorBox, Field, Loading, Select, Table, inputCls } from "./ui";

const right = (c: DataColumn) => ["number", "money", "pct"].includes(c.kind);

/** A table of the collected data: search, sort by a press on the heading, pages, and the same rows as a CSV or Excel file. The server does all of it.
 *  `href` makes the first column a link. A quantity shows its taka below it. */
export function DataTable({ name, filters = {}, title, href, action, empty = "Nothing for these filters. Choose a longer period or fewer filters.", limit = PAGE_SIZE }: { name: TableName; filters?: DataFilters; title: string; href?: (r: DataRow) => string | null; action?: (r: DataRow) => React.ReactNode; empty?: string; limit?: number }) {
  const [typed, setTyped] = useState("");
  const [view, setView] = useState<{ q: string; sort?: string; desc: boolean; offset: number }>({ q: "", desc: true, offset: 0 });
  const [all, setAll] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<DataPage>(); // the last page stays on screen while the next one loads
  const key = JSON.stringify(filters);
  const { data, error, loading, reload } = useApi<DataPage>(tablePath(name, filters, { ...view, limit }));
  useEffect(() => { if (data) setShown(data); }, [data]);
  useEffect(() => setView((v) => ({ ...v, offset: 0 })), [key]);
  useEffect(() => {
    const t = setTimeout(() => setView((v) => (v.q === typed ? v : { ...v, q: typed, offset: 0 })), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const page = data ?? shown;

  async function save(format: "csv" | "xlsx") {
    setFailed(null);
    setBusy(true);
    try {
      await download(tablePath(name, filters, { ...view, format }), `salesgate_${name}.${format}`);
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const sortBy = (c: DataColumn) => setView((v) => ({ ...v, sort: c.key, desc: v.sort === c.key ? !v.desc : c.kind !== "text", offset: 0 }));
  const columns = page ? shownColumns(page.columns, MAIN[name], all) : [];

  return (
    <Card title={title} aside={page && <span data-testid={`${name}-count`}>{pageText(page)}</span>}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="relative block w-full sm:w-64">
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input type="search" maxLength={100} aria-label={`Search in ${title}`} className={`${inputCls} pl-9`} placeholder="Search" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </span>
        <Button kind="secondary" onClick={() => setAll(!all)} testId={`${name}-columns`}>{all ? "Fewer columns" : "All columns"}</Button>
        <Button kind="secondary" onClick={() => save("csv")} loading={busy} disabled={!page?.total} testId={`${name}-csv`}>CSV</Button>
        <Button kind="secondary" onClick={() => save("xlsx")} loading={busy} disabled={!page?.total} testId={`${name}-xlsx`}>Excel</Button>
      </div>
      {failed && <div className="mb-3"><ErrorBox error={failed} /></div>}
      {error ? <ErrorBox error={error} onRetry={reload} /> : !page ? <Loading what={`Loading ${title}`} /> : !page.rows.length ? <Empty title="Nothing to show">{empty}</Empty> : (
        <div className={loading ? "opacity-60" : undefined} aria-busy={loading}>
          <Table
            testId={`${name}-table`}
            align={[...columns.map((c) => (right(c) ? "right" as const : "left" as const)), ...(action ? ["left" as const] : []), "left"]}
            head={[...columns.map((c) => !c.sortable ? c.label : (
              <button key={c.key} type="button" onClick={() => sortBy(c)} className="inline-flex min-h-11 items-center gap-1 font-medium hover:text-ink" aria-label={`Sort by ${c.label}`}>
                {c.label}{view.sort === c.key && <Icon name={view.desc ? "down" : "up"} className="h-3.5 w-3.5" />}
              </button>
            )), ...(action ? [""] : []), "Source"]}
            rows={page.rows.map((r) => [
              ...columns.map((c, i) => {
                const text = dataCell(c, r[c.key]), taka = right(c) ? valueOf(c.key, r) : null, to = i === 0 ? href?.(r) : null;
                return (
                  <span key={c.key} className={right(c) || c.kind === "date" ? "whitespace-nowrap" : "block max-w-64 break-words"}>
                    {to ? <Link href={to} className="inline-flex min-h-11 items-center font-medium text-teal-800 underline sm:min-h-0">{text}</Link> : text}
                    {taka && <span className="block text-xs text-ink-3">{taka}</span>}
                  </span>
                );
              }),
              ...(action ? [action(r)] : []),
              <TagBadge key="tag" tag={r.source_tag} source={title} />,
            ])}
          />
          {page.total > page.limit && (
            <nav className="mt-3 flex items-center justify-between gap-2" aria-label={`Pages of ${title}`}>
              <Button kind="secondary" disabled={!page.offset || loading} onClick={() => setView((v) => ({ ...v, offset: Math.max(0, v.offset - limit) }))}>Previous</Button>
              <span className="text-sm text-ink-2">{pageText(page)}</span>
              <Button kind="secondary" disabled={page.offset + page.rows.length >= page.total || loading} onClick={() => setView((v) => ({ ...v, offset: v.offset + limit }))} testId={`${name}-next`}>Next</Button>
            </nav>
          )}
        </div>
      )}
    </Card>
  );
}

type FilterKey = "product_id" | "dealer_id" | "salesman_id" | "shop_id" | "district" | "upazila" | "union" | "locality" | "shop_type" | "tier" | "status" | "channel";
const LABEL: Record<FilterKey, string> = { product_id: "Product", dealer_id: "Dealer", salesman_id: "Salesman", shop_id: "Shop", district: "District", upazila: "Upazila", union: "Union or ward", locality: "Market or place", shop_type: "Shop type", tier: "Shop tier", status: "Order status", channel: "Came through" };
const STATUS = ["requested", "placed", "part_delivered", "delivered", "cancelled"], CHANNEL = ["shop_app", "salesman", "dealer"];

/** Dates and the first choices are always there; the rest opens. `hide`: what the page already fixes. */
export function DataFilterBar({ value, onChange, hide = [] }: { value: DataFilters; onChange: (f: DataFilters) => void; hide?: FilterKey[] }) {
  const { data } = useApi<DataOptions>("/data/options");
  const o: DataOptions = { areas: [], shop_types: [], tiers: [], dealers: [], salesmen: [], shops: [], products: [], ...data };
  const named = (l: { id: number; name: string }[]) => l.map((x) => ({ value: String(x.id), label: x.name }));
  const plain = (l: string[]) => l.map((x) => ({ value: x, label: words(x) }));
  const choices: Record<FilterKey, { value: string; label: string }[]> = {
    product_id: o.products.map((p) => ({ value: String(p.id), label: `${p.name} (${p.sku})` })), dealer_id: named(o.dealers), salesman_id: named(o.salesmen), shop_id: named(o.shops),
    district: areaChoices(o.areas, value, "district"), upazila: areaChoices(o.areas, value, "upazila"), union: areaChoices(o.areas, value, "union"), locality: areaChoices(o.areas, value, "locality"),
    shop_type: plain(o.shop_types), tier: plain(o.tiers), status: plain(STATUS), channel: plain(CHANNEL),
  };
  const pick = (k: FilterKey) => <Select<string> key={k} label={LABEL[k]} value={value[k] ?? ""} onChange={(v) => onChange(change(value, k, v))} options={[{ value: "", label: "All" }, ...choices[k]]} testId={`filter-${k}`} />;
  const first = (["product_id", "dealer_id"] as FilterKey[]).filter((k) => !hide.includes(k));
  const rest = (Object.keys(LABEL) as FilterKey[]).filter((k) => !first.includes(k) && !hide.includes(k));
  const set = rest.filter((k) => value[k]).length;
  return (
    <div className="space-y-3 rounded-2xl border border-hairline bg-surface p-3" data-testid="data-filters">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Field label="From"><input type="date" className={inputCls} value={value.date_from ?? ""} max={value.date_to} onChange={(e) => onChange(change(value, "date_from", e.target.value))} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={value.date_to ?? ""} min={value.date_from} onChange={(e) => onChange(change(value, "date_to", e.target.value))} /></Field>
        {first.map(pick)}
      </div>
      <Details summary={set ? `More filters (${set} set)` : "More filters"}><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{rest.map(pick)}</div></Details>
      {Object.values(value).some(Boolean) && <Button kind="secondary" onClick={() => onChange({})} testId="clear-filters">Clear all filters</Button>}
    </div>
  );
}
