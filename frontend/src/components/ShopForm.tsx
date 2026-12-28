"use client";
import type { Map as MLMap, Marker } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { MapView } from "@/components/MapView";
import { PlaceSearch } from "@/components/PlaceSearch";
import { Button, Field, inputCls } from "@/components/ui";
import { translate, type Key, type Lang } from "@/lib/i18n";
import type { GeoProblem } from "@/lib/location";
import { digits } from "@/lib/order";
import { areaText, fillAddress, findPlace, placeKey, type PlaceInfo } from "@/lib/place";
import { optionLabel, type ShopDetails, type Spot } from "@/lib/shop";
import { getPosition } from "@/lib/useLocation";

const big = `${inputCls} !min-h-12 !text-base`;
/** The place of the shop: the phone's position, a tap on the map, or the marker dragged. It counts after "Use this place".
 *  `address` is what the form holds: an empty one, or one filled from here before, is filled again; typed text is only offered a better one. */
export function PlacePicker({ lang, spot, onChange, address = "", onAddress, title, help }: { title?: string; help?: string; lang: Lang; spot: Spot | null; onChange: (s: Spot) => void; address?: string; onAddress?: (a: string) => void }) {
  const t = (k: Key, v?: Record<string, string | number>) => digits(translate(lang, k, v), lang);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const [draft, setDraft] = useState<Spot | null>(null);
  const [info, setInfo] = useState<{ key: string; place: PlaceInfo | null } | null>(null); // place null: the lookup failed
  const start = useRef(spot), ours = useRef(""), marker = useRef<Marker | null>(null);
  const here = draft ?? spot, moved = !!draft || spot !== start.current, key = here && moved ? placeKey(here) : null;
  const place = info && info.key === key ? info.place : undefined;
  const pin = (p: { lng: number; lat: number }) => { setProblem(null); setDraft({ lon: +p.lng.toFixed(6), lat: +p.lat.toFixed(6), accuracy_m: null, location_source: "pin" }); };

  const ready = useCallback((m: MLMap) => {
    m.getCanvas().style.cursor = "crosshair";
    m.on("click", (e) => pin(e.lngLat));
    setMap(m);
  }, []);
  useEffect(() => {
    if (!map) return;
    let dead = false;
    void import("maplibre-gl").then(({ Marker }) => {
      if (dead) return;
      if (!here) { marker.current?.remove(); marker.current = null; return; }
      if (!marker.current) {
        marker.current = new Marker({ color: "#dc2626", draggable: true }).setLngLat([here.lon, here.lat]).addTo(map);
        marker.current.getElement().dataset.testid = "place-marker";
        marker.current.on("dragend", () => pin(marker.current!.getLngLat()));
      } else marker.current.setLngLat([here.lon, here.lat]);
      if (here.location_source === "gps") map.easeTo({ center: [here.lon, here.lat], zoom: 16 });
    });
    return () => { dead = true; };
  }, [map, here]);
  useEffect(() => { // what is there; after the last move only
    if (!key || !here) return;
    let dead = false;
    const id = setTimeout(() => findPlace(here).then((p) => { if (!dead) setInfo({ key, place: p }); }, () => { if (!dead) setInfo({ key, place: null }); }), 400);
    return () => { dead = true; clearTimeout(id); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- the key stands for the place
  const better = !draft && place?.address && place.address !== address ? place.address : "";
  useEffect(() => { // only after the place was confirmed, and never over typed text
    if (!better || !onAddress || fillAddress(address, ours.current, better) === address) return;
    ours.current = better;
    onAddress(better);
  }, [better]); // eslint-disable-line react-hooks/exhaustive-deps -- once per place, not while the user types

  async function gps() {
    setBusy(true);
    setProblem(null);
    try {
      const p = await getPosition();
      setDraft({ lon: p.lon, lat: p.lat, accuracy_m: Math.round(p.accuracy), location_source: "gps" });
    } catch (e) {
      setProblem(typeof e === "string" ? t(e as GeoProblem) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-lg font-semibold text-ink">{title ?? t("placeTitle")}</legend>
      <p className="text-base text-ink-2">{help ?? t("placeHelp")}</p>
      <PlaceSearch lang={lang} onPick={(p) => { pin({ lng: p.lon, lat: p.lat }); map?.jumpTo({ center: [p.lon, p.lat], zoom: 16 }); }} />
      <Button kind="secondary" size="lg" onClick={gps} loading={busy} testId="use-gps">{t(busy ? "placeFinding" : "placeGps")}</Button>
      {problem && <p role="alert" className="text-base text-problem-700">{problem}</p>}
      <MapView onReady={ready} className="h-72" label={title ?? t("placeTitle")} {...(start.current ? { center: [start.current.lon, start.current.lat] as [number, number], zoom: 15 } : {})} />
      <div role="status" className="space-y-1 text-base text-ink">
        <p data-testid="place-state">{!here ? t("placeMissing") : here.location_source === "gps" ? t("placeGpsSet", { m: here.accuracy_m ?? 0 }) : t("placePinSet")}</p>
        {here && <p className="text-ink-2" data-testid="place-point">{t("placePoint", { lat: here.lat.toFixed(5), lon: here.lon.toFixed(5) })}</p>}
        {key && <p data-testid="place-area">{place === undefined ? t("placeLooking") : place?.known ? [place.near && t("placeNear", { name: place.near.name, m: place.near.m }), areaText(place)].filter(Boolean).join(" · ") : t(place ? "placeOutside" : "placeNoArea")}</p>}
      </div>
      {draft && (
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => { onChange(draft); setDraft(null); }} testId="place-ok">{t("placeOk")}</Button>
          <Button size="lg" kind="secondary" onClick={() => setDraft(null)} testId="place-cancel">{t("cancelForm")}</Button>
        </div>
      )}
      {better && onAddress && <Button kind="secondary" size="lg" onClick={() => { ours.current = better; onAddress(better); }} testId="place-address">{t("placeAddress", { address: better })}</Button>}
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
