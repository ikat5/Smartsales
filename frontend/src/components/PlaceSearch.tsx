"use client";
import { useEffect, useState } from "react";
import { Field, inputCls } from "@/components/ui";
import { parsePlaces, searchUrl, type Place } from "@/lib/places";

const WAIT_MS = 400; // search when the typing stops

/** Type an address, pick one of the places found on the map. */
export function PlaceSearch({ onPick }: { onPick: (p: Place) => void }) {
  const [text, setText] = useState("");
  const [term, setTerm] = useState(""); // what to search; empty after a pick, so the picked name is not searched again
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [failed, setFailed] = useState(false);
  const url = searchUrl(term);

  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(url, { signal: stop.signal, referrerPolicy: "no-referrer" });
        if (!r.ok) throw new Error(String(r.status));
        setPlaces(parsePlaces(await r.json()));
      } catch {
        if (!stop.signal.aborted) setFailed(true);
      }
    }, WAIT_MS);
    return () => { clearTimeout(t); stop.abort(); };
  }, [url]);

  const type = (v: string) => { setText(v); setTerm(v); setPlaces(null); setFailed(false); };
  const pick = (p: Place) => { type(""); setText([p.name, p.area].filter(Boolean).join(", ")); onPick(p); };

  return (
    <div className="relative" onKeyDown={(e) => e.key === "Escape" && type("")}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setTerm("")}>
      <Field label="Search address or place" hint="Type a bazar, road or landmark, then pick it from the list">
        <input
          className={inputCls} type="search" autoComplete="off" placeholder="e.g. Zindabazar, Sylhet" maxLength={120} value={text} data-testid="place-search"
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault(); // Enter picks the first place; it must not save the market
            if (places?.[0]) pick(places[0]);
          }}
        />
      </Field>
      {url && (
        <div className="absolute inset-x-0 top-[3.75rem] z-20 max-h-72 overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg">
          {failed ? <p role="alert" className="px-3 py-2 text-sm text-rose-700">The address search is not answering. Click the map to set the point.</p>
            : !places ? <p role="status" className="px-3 py-2 text-sm text-slate-500">Searching…</p>
            : places.length === 0 ? <p role="status" className="px-3 py-2 text-sm text-slate-600">No place found. Try a nearby bazar or road, or click the map.</p>
            : (
              <ul data-testid="place-list">
                {places.map((p) => (
                  <li key={`${p.name}|${p.area}`}>
                    <button type="button" onMouseDown={(e) => e.preventDefault() /* Safari: keep the focus, or the list closes before the click */} onClick={() => pick(p)} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-100 focus:bg-slate-100 focus:outline-none">
                      <span className="block font-medium text-slate-900">{p.name}</span>
                      {p.area && <span className="block text-xs text-slate-500">{p.area}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  );
}
