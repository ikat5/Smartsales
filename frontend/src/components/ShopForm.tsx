"use client";
import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { MapView, setPoints } from "@/components/MapView";
import { Button, Field, inputCls } from "@/components/ui";
import { translate, type Key, type Lang } from "@/lib/i18n";
import type { GeoProblem } from "@/lib/location";
import { digits } from "@/lib/order";
import { optionLabel, type ShopDetails, type Spot } from "@/lib/shop";
import { getPosition } from "@/lib/useLocation";

const big = `${inputCls} !min-h-12 !text-base`;
const point = (s: Spot | null): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: s ? [{ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { name: "" } }] : [],
});

/** The place of the shop: the phone's position, or a tap on the map. */
export function PlacePicker({ lang, spot, onChange }: { lang: Lang; spot: Spot | null; onChange: (s: Spot) => void }) {
  const t = (k: Key, v?: Record<string, string | number>) => digits(translate(lang, k, v), lang);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const start = useRef(spot);

  const ready = useCallback((m: MLMap) => {
    m.getCanvas().style.cursor = "crosshair";
    m.on("click", (e) => {
      setProblem(null);
      change.current({ lon: +e.lngLat.lng.toFixed(6), lat: +e.lngLat.lat.toFixed(6), accuracy_m: null, location_source: "pin" });
    });
    setMap(m);
  }, []);
  useEffect(() => {
    if (!map) return;
    const src = map.getSource("shop") as GeoJSONSource | undefined;
    if (src) src.setData(point(spot));
    else setPoints(map, "shop", point(spot), "#dc2626", { r: 10, cluster: false });
    if (spot?.location_source === "gps") map.easeTo({ center: [spot.lon, spot.lat], zoom: 16 });
  }, [map, spot]);

  async function gps() {
    setBusy(true);
    setProblem(null);
    try {
      const p = await getPosition();
      onChange({ lon: p.lon, lat: p.lat, accuracy_m: Math.round(p.accuracy), location_source: "gps" });
    } catch (e) {
      setProblem(typeof e === "string" ? t(e as GeoProblem) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-lg font-semibold text-ink">{t("placeTitle")}</legend>
      <p className="text-base text-ink-2">{t("placeHelp")}</p>
      <Button kind="secondary" size="lg" onClick={gps} loading={busy} testId="use-gps">{t(busy ? "placeFinding" : "placeGps")}</Button>
      {problem && <p role="alert" className="text-base text-problem-700">{problem}</p>}
      <MapView onReady={ready} className="h-72" label={t("placeTitle")} {...(start.current ? { center: [start.current.lon, start.current.lat] as [number, number], zoom: 15 } : {})} />
      <p role="status" className="text-base text-ink" data-testid="place-state">
        {!spot ? t("placeMissing") : spot.location_source === "gps" ? t("placeGpsSet", { m: spot.accuracy_m ?? 0 }) : t("placePinSet")}
      </p>
    </fieldset>
  );
}

/** The fields an owner fills in at sign-up and can correct later. The mobile number is the sign-in, so it stays as it is. */
export function ShopFields({ lang, value, onChange, types, phone = false }: { lang: Lang; value: ShopDetails; onChange: (v: ShopDetails) => void; types: string[]; phone?: boolean }) {
  const t = (k: Key) => translate(lang, k);
  const field = (name: keyof ShopDetails, label: Key, max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={t(label)}>
      <input className={big} name={name} required maxLength={max} value={value[name]} onChange={(e) => onChange({ ...value, [name]: e.target.value })} {...extra} />
    </Field>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {field("shop_name", "fShopName", 200, { autoComplete: "organization" })}
      {field("owner_name", "fOwner", 200, { autoComplete: "name" })}
      {phone && field("phone", "fMobile", 20, { type: "tel", inputMode: "tel", autoComplete: "username" })}
      <Field label={t("fType")}>
        <select className={big} name="shop_type" value={value.shop_type} onChange={(e) => onChange({ ...value, shop_type: e.target.value })}>
          <option value="">–</option>
          {types.map((x) => <option key={x} value={x}>{optionLabel(lang, "type", x)}</option>)}
        </select>
      </Field>
      <div className="sm:col-span-2">{field("address", "fAddress", 300, { autoComplete: "street-address" })}</div>
    </div>
  );
}
