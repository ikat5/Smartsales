"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { longDate, num, pct } from "@/lib/format";
import {
  computeWastage,
  draftFromDay,
  filterProducts,
  filterRawMaterials,
  formatProductLabel,
  prefillOutputKg,
  validateProductionForm,
  type InputDraft,
  type OutputDraft,
  type ProductOption,
  type ProductionDayResponse,
  type ProductionDaySummary,
  type RawMaterial,
} from "@/lib/production";
import { wastageVerdict } from "@/lib/wastage";
import { useApi } from "@/lib/useApi";
import { Skeleton } from "@/components/kit/skeleton";
import { StatusPill } from "@/components/kit/status-pill";
import { UnitInput } from "./UnitInput";
import { WastageGauge } from "./WastageGauge";
import { TagBadge } from "@/components/Tag";
import {
  Button,
  Card,
  DASH,
  Empty,
  ErrorBox,
  Field,
  LinkButton,
  Notice,
  Page,
  Stat,
  Table,
  Toggle,
  inputCls,
} from "@/components/ui";

type OptionsPayload = {
  products?: ProductOption[];
  raw_materials?: RawMaterial[];
};

const MAX_PICKER_OPTIONS = 60;
const RM_PAGE_SIZE = 50;

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function SearchableSelect<T extends { id: number }>({
  items,
  selectedId,
  onSelect,
  filterFn,
  labelFn,
  searchPlaceholder,
  emptyOption,
  searchTestId,
  selectTestId,
}: {
  items: T[];
  selectedId: number | "";
  onSelect: (id: number | "") => void;
  filterFn: (list: T[], query: string) => T[];
  labelFn: (item: T) => string;
  searchPlaceholder: string;
  emptyOption: string;
  searchTestId?: string;
  selectTestId?: string;
}) {
  const [query, setQuery] = useState("");
  const matched = useMemo(() => filterFn(items, query), [items, filterFn, query]);
  const visible = useMemo(() => {
    const slice = matched.slice(0, MAX_PICKER_OPTIONS);
    if (selectedId !== "" && !slice.some((x) => x.id === selectedId)) {
      const current = items.find((x) => x.id === selectedId);
      if (current) return [current, ...slice];
    }
    return slice;
  }, [items, matched, selectedId]);

  return (
    <div className="space-y-1.5">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={searchPlaceholder}
        className={inputCls}
        data-testid={searchTestId}
        aria-label={searchPlaceholder}
      />
      <select
        className={inputCls}
        value={selectedId === "" ? "" : String(selectedId)}
        onChange={(e) => onSelect(e.target.value ? Number(e.target.value) : "")}
        aria-label={emptyOption}
        data-testid={selectTestId}
      >
        <option value="">{emptyOption}</option>
        {visible.map((item) => (
          <option key={item.id} value={String(item.id)}>
            {labelFn(item)}
          </option>
        ))}
      </select>
      {matched.length > MAX_PICKER_OPTIONS && (
        <div className="text-xs text-slate-600">
          Showing {MAX_PICKER_OPTIONS} of {matched.length} matches. Type to narrow.
        </div>
      )}
    </div>
  );
}

function WastageCell({ r, thresholdPct }: { r: ProductionDaySummary; thresholdPct?: number }) {
  const v = wastageVerdict(r.input_kg, r.output_kg, thresholdPct);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap">
      {r.wastage_kg == null || v.pct == null ? "–" : `${num(r.wastage_kg, 2)} kg (${pct(v.pct, 1)})`}
      {v.status && v.word && <StatusPill status={v.status} label={v.word} />}
    </span>
  );
}

export function ProductionWorkspace({
  role,
  topSlot,
}: {
  role: "production" | "company_user";
  topSlot?: React.ReactNode;
}) {
  const [tab, setTab] = useState<"daily" | "materials">("daily");
  const [day, setDay] = useState<string>(todayIso);

  // Options (products + raw materials) and selected day data
  const optionsRes = useApi<OptionsPayload>("/factory/production/options");
  const dayRes = useApi<ProductionDayResponse>(day ? `/factory/production?day=${encodeURIComponent(day)}` : null);

  const products = useMemo<ProductOption[]>(
    () => (Array.isArray(optionsRes.data?.products) ? optionsRes.data.products : []),
    [optionsRes.data],
  );
  const rawMaterials = useMemo<RawMaterial[]>(
    () => (Array.isArray(optionsRes.data?.raw_materials) ? optionsRes.data.raw_materials : []),
    [optionsRes.data],
  );
  const dayData = dayRes.data && !Array.isArray(dayRes.data) ? dayRes.data : null;
  const recentDays = useMemo(
    () => (Array.isArray(dayData?.recent_days) ? dayData.recent_days : []),
    [dayData],
  );

  // Daily production draft state
  const [manpower, setManpower] = useState("");
  const [note, setNote] = useState("");
  const [inputs, setInputs] = useState<InputDraft[]>([{ rawMaterialId: "", kg: "" }]);
  const [outputs, setOutputs] = useState<OutputDraft[]>([{ productId: "", cartons: "", kg: "" }]);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  const applyDraft = useCallback((d: ProductionDayResponse | null) => {
    const draft = draftFromDay(d);
    setManpower(draft.manpower);
    setNote(draft.note);
    setInputs(draft.inputs);
    setOutputs(draft.outputs);
    setSaveErr(null);
  }, []);
  // Hydrate daily form whenever loaded day changes
  useEffect(() => {
    applyDraft(dayData ?? null); // blank while a day loads or fails, so one day's lines never sit under another date
  }, [dayData, applyDraft]);
  const unsaved = !dayRes.loading && JSON.stringify({ manpower, note, inputs, outputs }) !== JSON.stringify(draftFromDay(dayData));

  // Raw materials manager state
  const [rmSearch, setRmSearch] = useState("");
  const [rmVisibleCount, setRmVisibleCount] = useState(RM_PAGE_SIZE);
  const [rmEditId, setRmEditId] = useState<number | null>(null);
  const [rmName, setRmName] = useState("");
  const [rmCode, setRmCode] = useState("");
  const [rmUnit, setRmUnit] = useState("kg");
  const [rmBusy, setRmBusy] = useState(false);
  const [rmErr, setRmErr] = useState<string | null>(null);
  const [rmMsg, setRmMsg] = useState<string | null>(null);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const filteredMaterials = useMemo(() => filterRawMaterials(rawMaterials, rmSearch), [rawMaterials, rmSearch]);

  const liveWastage = useMemo(() => {
    const inKg = inputs
      .filter((r) => r.rawMaterialId !== "" && r.kg.trim() !== "")
      .map((r) => Number(r.kg));
    const outKg = outputs
      .filter((r) => r.productId !== "" && r.kg.trim() !== "")
      .map((r) => Number(r.kg));
    return computeWastage(inKg, outKg);
  }, [inputs, outputs]);

  const activeTag = dayData?.source_tag ?? "real";
  const [dayLoadedOnce, setDayLoadedOnce] = useState(false);
  useEffect(() => {
    if (dayRes.data) setDayLoadedOnce(true);
  }, [dayRes.data]);
  const initialLoading = (optionsRes.loading && !optionsRes.data) || (dayRes.loading && !dayRes.data && !dayLoadedOnce);
  const loadError = optionsRes.error || dayRes.error;

  function updateOutputRow(idx: number, next: Partial<OutputDraft>, recomputeKg = false) {
    setOutputs((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const merged = { ...row, ...next };
        if (recomputeKg && merged.productId !== "") {
          const prod = productById.get(merged.productId);
          const cartonsNum = merged.cartons.trim() === "" ? Number.NaN : Number(merged.cartons);
          const prefilled = prod ? prefillOutputKg(cartonsNum, prod.case_size, prod.weight_g) : null;
          merged.kg = prefilled !== null ? String(prefilled) : "";
        }
        return merged;
      }),
    );
  }

  async function handleSaveDay(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return; // a second tap or Enter while the first save runs
    setSaveErr(null);
    setSaveMsg(null);
    if (!day) {
      setSaveErr("Not saved. Choose a production date.");
      return;
    }
    if (!dayData) return; // a day that did not load
    const problem = validateProductionForm(manpower, inputs, outputs);
    if (problem) {
      setSaveErr(`Not saved. ${problem}`);
      return;
    }
    const payload = {
      manpower: manpower.trim() === "" ? null : Number(manpower),
      note: note.trim() || null,
      inputs: inputs
        .filter((r) => r.rawMaterialId !== "")
        .map((r) => ({ raw_material_id: Number(r.rawMaterialId), kg: Number(r.kg) })),
      outputs: outputs
        .filter((r) => r.productId !== "")
        .map((r) => ({
          product_id: Number(r.productId),
          cartons: Number(r.cartons),
          kg: r.kg.trim() === "" ? null : Number(r.kg),
        })),
    };
    setSaving(true);
    try {
      const saved = await api<ProductionDayResponse>(`/factory/production/${encodeURIComponent(day)}`, {
        method: "PUT",
        json: payload,
      });
      const done = `Saved ${saved.day}: ${num(saved.input_kg, 2)} kg in, ${num(saved.output_kg, 2)} kg out, ${num(saved.wastage_kg, 2)} kg wastage.`;
      setSaveMsg(done);
      toast.success(`Saved ${longDate(saved.day)}`, { description: done });
      dayRes.reload();
    } catch (err) {
      // the typed values stay in the form: nothing here resets them
      setSaveErr(`Not saved. ${(err as Error).message} Your entries are still here: fix the line above and save again.`);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveMaterial(e: React.FormEvent) {
    e.preventDefault();
    setRmErr(null);
    setRmMsg(null);
    const cleanName = rmName.trim();
    if (!cleanName) {
      setRmErr("Enter a raw material name.");
      return;
    }
    setRmBusy(true);
    try {
      const body = { name: cleanName, code: rmCode.trim() || null, unit: rmUnit.trim() || "kg" };
      if (rmEditId !== null) {
        await api<RawMaterial>(`/factory/raw-materials/${rmEditId}`, { method: "PUT", json: body });
        const msg = `Updated "${cleanName}".`;
        setRmMsg(msg);
        toast.success(msg);
      } else {
        await api<RawMaterial>("/factory/raw-materials", { method: "POST", json: body });
        const msg = `Added "${cleanName}".`;
        setRmMsg(msg);
        toast.success(msg);
      }
      setRmEditId(null);
      setRmName("");
      setRmCode("");
      setRmUnit("kg");
      optionsRes.reload();
    } catch (err) {
      setRmErr((err as Error).message);
    } finally {
      setRmBusy(false);
    }
  }

  return (
    <Page
      title="Production"
      icon="building"
      back={role === "company_user" ? DASH : undefined}
      intro="Enter the kilograms for one day. Wastage shows as you type."
      ready={!initialLoading}
    >
      {topSlot}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Toggle<"daily" | "materials">
          value={tab}
          onChange={setTab}
          label="Production section"
          testId="production-tabs"
          options={[
            { value: "daily", label: "Daily entry" },
            { value: "materials", label: `Raw materials (${rawMaterials.length})` },
          ]}
        />
        {role === "company_user" && (
          <LinkButton href="/company/upload" kind="secondary">
            Upload raw materials (CSV / Excel)
          </LinkButton>
        )}
      </div>

      {loadError && (
        <ErrorBox
          error={loadError}
          onRetry={() => {
            if (optionsRes.error) optionsRes.reload();
            if (dayRes.error) dayRes.reload();
          }}
        />
      )}
      {initialLoading && (
        <div role="status" aria-label="Loading production data" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="col-span-2 h-32 rounded-2xl" />
          <Skeleton className="col-span-2 h-64 rounded-2xl sm:col-span-4" />
        </div>
      )}

      {!initialLoading && tab === "daily" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="wastage-summary">
            <Stat
              label="Raw material in"
              value={
                <span data-testid="wastage-in">
                  {num(liveWastage.inputKg, 2)} kg <TagBadge tag={activeTag} />
                </span>
              }
            />
            <Stat
              label="Finished goods out"
              value={
                <span data-testid="wastage-out">
                  {num(liveWastage.outputKg, 2)} kg <TagBadge tag={activeTag} />
                </span>
              }
            />
            <WastageGauge
              inputKg={liveWastage.inputKg}
              outputKg={liveWastage.outputKg}
              thresholdPct={dayData?.threshold_pct}
              thresholdTag={dayData?.threshold_tag}
              tag={activeTag}
            />
          </div>

          <div ref={formRef}>
          <Card
            title="Daily production log"
            aside={dayData?.exists ? "Editing a saved day. Saving replaces its lines." : "New entry for this date"}
          >
            <form onSubmit={handleSaveDay} noValidate className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Production date" hint={longDate(day)}>
                  <input
                    type="date"
                    className={inputCls}
                    value={day}
                    onChange={(e) => {
                      setDay(e.target.value);
                      setSaveMsg(null);
                    }}
                    data-testid="day-input"
                    required
                  />
                </Field>
                <Field label="Manpower">
                  <UnitInput
                    unit="people"
                    inputMode="numeric"
                    step={1}
                    value={manpower}
                    onChange={(e) => setManpower(e.target.value)}
                    placeholder="18"
                    data-testid="manpower-input"
                  />
                </Field>
                <Field label="Note (optional)">
                  <input
                    type="text"
                    className={inputCls}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Shift or batch note"
                    data-testid="note-input"
                  />
                </Field>
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">Raw materials used</h3>
                  <Button
                    kind="secondary"
                    testId="add-input-line"
                    onClick={() => setInputs((prev) => [...prev, { rawMaterialId: "", kg: "" }])}
                  >
                    + Add raw material
                  </Button>
                </div>
                {rawMaterials.length === 0 && (
                  <Notice>
                    No raw materials added yet. Switch to the <b>Raw materials</b> tab to add them first.
                  </Notice>
                )}
                <div className="space-y-3">
                  {inputs.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end"
                      data-testid={`input-row-${idx}`}
                    >
                      <Field label="Raw material">
                        <SearchableSelect
                          items={rawMaterials}
                          selectedId={row.rawMaterialId}
                          onSelect={(id) =>
                            setInputs((prev) => prev.map((r, i) => (i === idx ? { ...r, rawMaterialId: id } : r)))
                          }
                          filterFn={filterRawMaterials}
                          labelFn={(m) => (m.code ? `${m.name} (${m.code})` : m.name)}
                          searchPlaceholder="Search raw material…"
                          emptyOption="Select raw material…"
                          searchTestId={`input-rm-search-${idx}`}
                          selectTestId={`input-rm-select-${idx}`}
                        />
                      </Field>
                      <Field label="Used">
                        <UnitInput
                          unit="kg"
                          value={row.kg}
                          onChange={(e) =>
                            setInputs((prev) => prev.map((r, i) => (i === idx ? { ...r, kg: e.target.value } : r)))
                          }
                          placeholder="0"
                          data-testid={`input-kg-${idx}`}
                        />
                      </Field>
                      <Button
                        kind="secondary"
                        onClick={() =>
                          setInputs((prev) =>
                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : [{ rawMaterialId: "", kg: "" }],
                          )
                        }
                      >
                        Remove<span className="sr-only"> raw material line {idx + 1}</span>
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">Finished goods produced</h3>
                  <Button
                    kind="secondary"
                    testId="add-output-line"
                    onClick={() => setOutputs((prev) => [...prev, { productId: "", cartons: "", kg: "" }])}
                  >
                    + Add product
                  </Button>
                </div>
                {products.length === 0 && (
                  <Notice>No products found for this company yet. Upload a product list first.</Notice>
                )}
                <div className="space-y-3">
                  {outputs.map((row, idx) => {
                    const prod = row.productId !== "" ? productById.get(row.productId) : undefined;
                    const isGram = Boolean(prod?.case_size && prod?.weight_g);
                    const kgHint = prod
                      ? isGram
                        ? `Auto: cartons × ${prod.case_size} × ${prod.weight_g} g / 1000`
                        : "Weight is in ml or unknown: enter kg manually"
                      : undefined;
                    return (
                      <div
                        key={idx}
                        className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                        data-testid={`output-row-${idx}`}
                      >
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_170px_170px_auto] sm:items-end">
                          <Field label="Product">
                            <SearchableSelect
                              items={products}
                              selectedId={row.productId}
                              onSelect={(id) => updateOutputRow(idx, { productId: id }, true)}
                              filterFn={filterProducts}
                              labelFn={formatProductLabel}
                              searchPlaceholder="Search product by name or SKU…"
                              emptyOption="Select product…"
                              searchTestId={`output-prod-search-${idx}`}
                              selectTestId={`output-prod-select-${idx}`}
                            />
                          </Field>
                          <Field label="Made">
                            <UnitInput
                              unit="cartons"
                              value={row.cartons}
                              onChange={(e) => updateOutputRow(idx, { cartons: e.target.value }, true)}
                              placeholder="0"
                              data-testid={`output-cartons-${idx}`}
                            />
                          </Field>
                          <Field label="Weight">
                            <UnitInput
                              unit="kg"
                              value={row.kg}
                              onChange={(e) => updateOutputRow(idx, { kg: e.target.value }, false)}
                              placeholder={isGram ? "Auto" : "Manual kg"}
                              data-testid={`output-kg-${idx}`}
                            />
                          </Field>
                          <Button
                            kind="secondary"
                            onClick={() =>
                              setOutputs((prev) =>
                                prev.length > 1
                                  ? prev.filter((_, i) => i !== idx)
                                  : [{ productId: "", cartons: "", kg: "" }],
                              )
                            }
                          >
                            Remove<span className="sr-only"> finished goods line {idx + 1}</span>
                          </Button>
                        </div>
                        {kgHint && <p className="text-xs text-slate-600">{kgHint}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>

              {saveErr && <ErrorBox error={saveErr} />}
              {saveMsg && (
                <div data-testid="save-success" role="status">
                  <Notice kind="success">{saveMsg}</Notice>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="lg" loading={saving} disabled={!dayData} testId="save-production">
                  {saving ? "Saving…" : "Save production day"}
                </Button>
                <Button kind="secondary" size="lg" disabled={!unsaved || saving} onClick={() => applyDraft(dayData)}>
                  Reset to saved
                </Button>
                <span className="text-sm text-slate-700" role="status">
                  {unsaved ? "Unsaved changes." : "One record per date. Saving again replaces that day's lines."}
                </span>
              </div>
            </form>
          </Card>
          </div>

          <Card title="Recent production days" aside={`${recentDays.length} recorded`}>
            {recentDays.length === 0 ? (
              <Empty title="No production days saved yet">
                Enter raw materials used and finished goods above, then press <b>Save production day</b>.
              </Empty>
            ) : (
              <Table
                testId="recent-days-table"
                head={["Date", "Manpower", "Input (kg)", "Output (kg)", "Wastage", "Source", ""]}
                align={["left", "right", "right", "right", "left", "left", "right"]}
                rows={recentDays.map((r) => [
                  <span key="d" className="whitespace-nowrap font-medium text-slate-900">
                    {longDate(r.day)}
                  </span>,
                  num(r.manpower),
                  num(r.input_kg, 2),
                  num(r.output_kg, 2),
                  <WastageCell key="w" r={r} thresholdPct={dayData?.threshold_pct} />,
                  <TagBadge key="t" tag={r.source_tag} />,
                  <button
                    key="o"
                    type="button"
                    className="-my-2 inline-flex min-h-11 items-center px-2 text-sm font-medium text-brand-700 underline"
                    aria-label={`Edit ${longDate(r.day)}`}
                    onClick={() => {
                      setDay(r.day);
                      setSaveMsg(null);
                      formRef.current?.scrollIntoView();
                    }}
                  >
                    Edit
                  </button>,
                ])}
              />
            )}
          </Card>
        </div>
      )}

      {!initialLoading && tab === "materials" && (
        <div className="space-y-5">
          <Card
            title={rmEditId !== null ? "Edit raw material" : "Add raw material"}
            aside={
              role === "production"
                ? "Need bulk import? Management can upload raw_materials CSV/Excel under Data."
                : "Or use Upload raw materials (CSV / Excel) above for bulk import."
            }
          >
            <form onSubmit={handleSaveMaterial} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px_110px_auto] sm:items-end">
              <Field label="Material name *">
                <input
                  type="text"
                  className={inputCls}
                  value={rmName}
                  onChange={(e) => setRmName(e.target.value)}
                  placeholder="e.g. Palm Oil"
                  data-testid="rm-name"
                  required
                />
              </Field>
              <Field label="Code (optional)">
                <input
                  type="text"
                  className={inputCls}
                  value={rmCode}
                  onChange={(e) => setRmCode(e.target.value)}
                  placeholder="e.g. RM-001"
                  data-testid="rm-code"
                />
              </Field>
              <Field label="Unit">
                <input
                  type="text"
                  className={inputCls}
                  value={rmUnit}
                  onChange={(e) => setRmUnit(e.target.value)}
                  placeholder="kg"
                  data-testid="rm-unit"
                />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" disabled={rmBusy} testId="rm-save">
                  {rmBusy ? "Saving…" : rmEditId !== null ? "Update" : "Add"}
                </Button>
                {rmEditId !== null && (
                  <Button
                    kind="secondary"
                    onClick={() => {
                      setRmEditId(null);
                      setRmName("");
                      setRmCode("");
                      setRmUnit("kg");
                      setRmErr(null);
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
            {rmErr && (
              <div className="mt-3">
                <ErrorBox error={rmErr} />
              </div>
            )}
            {rmMsg && (
              <div className="mt-3" data-testid="rm-success" role="status">
                <Notice kind="success">{rmMsg}</Notice>
              </div>
            )}
          </Card>

          <Card
            title="Raw materials list"
            aside={`${filteredMaterials.length} of ${rawMaterials.length} items`}
          >
            <div className="mb-3 max-w-md">
              <Field label="Search raw materials">
                <input
                  type="search"
                  className={inputCls}
                  value={rmSearch}
                  onChange={(e) => {
                    setRmSearch(e.target.value);
                    setRmVisibleCount(RM_PAGE_SIZE);
                  }}
                  placeholder="Filter by name, code or unit…"
                  data-testid="rm-search"
                />
              </Field>
            </div>
            {filteredMaterials.length === 0 ? (
              <Empty title="No matching raw materials">
                {rawMaterials.length === 0
                  ? "Add your first raw material above or upload a raw_materials CSV/Excel file."
                  : "Try a different search term."}
              </Empty>
            ) : (
              <>
                <Table
                  testId="rm-table"
                  head={["Code", "Name", "Unit", "Source", ""]}
                  rows={filteredMaterials.slice(0, rmVisibleCount).map((m) => [
                    <span key="c" className="font-mono text-xs text-slate-600">
                      {m.code || "–"}
                    </span>,
                    <span key="n" className="font-medium text-slate-900">
                      {m.name}
                    </span>,
                    m.unit,
                    <TagBadge key="t" tag={m.source_tag} />,
                    <button
                      key="e"
                      type="button"
                      className="-my-2 inline-flex min-h-11 items-center px-2 text-sm font-medium text-brand-700 underline"
                      aria-label={`Edit ${m.name}`}
                      data-testid={`rm-edit-${m.id}`}
                      onClick={() => {
                        setRmEditId(m.id);
                        setRmName(m.name);
                        setRmCode(m.code ?? "");
                        setRmUnit(m.unit);
                        setRmErr(null);
                        setRmMsg(null);
                      }}
                    >
                      Edit
                    </button>,
                  ])}
                />
                {filteredMaterials.length > rmVisibleCount && (
                  <div className="mt-3">
                    <Button
                      kind="secondary"
                      onClick={() => setRmVisibleCount((n) => n + RM_PAGE_SIZE)}
                    >
                      Show more ({filteredMaterials.length - rmVisibleCount} remaining)
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}
