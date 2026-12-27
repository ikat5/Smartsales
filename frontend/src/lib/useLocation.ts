"use client";
import { useCallback, useEffect, useState } from "react";
import { geoProblem, permFromGeoError, type GeoProblem, type Perm } from "./location";

const DENIED = "ss-geo-denied";
const WATCH = "ss-geo-watch"; // a running watch must stop while a fix is asked for: a phone that stands still would never get it
let asking = 0;
const pauseWatch = (n: 1 | -1) => { asking += n; window.dispatchEvent(new Event(WATCH)); };
const askBrowser = (ok: () => void, fail: (code: number) => void) =>
  navigator.geolocation.getCurrentPosition(ok, (e) => fail(e.code), { maximumAge: 60_000, timeout: 10_000 });

type Position = { lon: number; lat: number; accuracy: number; heading: number | null; speed: number | null };
const position = ({ coords: c }: GeolocationPosition): Position => ({ lon: c.longitude, lat: c.latitude, accuracy: c.accuracy, heading: Number.isFinite(c.heading) ? c.heading : null, speed: Number.isFinite(c.speed) ? c.speed : null });

/** Current fix for a check-in. Rejects with the name of the problem; a refusal also blocks the page at once. */
export function getPosition(): Promise<Position> {
  pauseWatch(1);
  return new Promise<Position>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(position(p)),
      (e) => {
        if (e.code === 1) window.dispatchEvent(new Event(DENIED));
        reject(geoProblem(e.code) satisfies GeoProblem);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    ),
  ).finally(() => pauseWatch(-1));
}

/** Where the browser's location permission stands; follows later changes and re-checks when the tab is shown again. */
export function useLocationPermission() {
  const [perm, setPerm] = useState<Perm>("checking");

  const ask = useCallback(() => {
    if (!("geolocation" in navigator)) return setPerm("unsupported");
    // Code 1 = refused. Any other failure is GPS trouble: the permission itself was given.
    askBrowser(() => setPerm("granted"), (code) => setPerm(permFromGeoError(code) ?? "granted"));
  }, []);

  const check = useCallback(async () => {
    if (!("geolocation" in navigator)) return setPerm("unsupported");
    try {
      const s = await navigator.permissions.query({ name: "geolocation" });
      setPerm(s.state);
      s.onchange = () => setPerm(s.state);
      if (s.state === "prompt") ask(); // the first visit asks right away
    } catch {
      ask(); // no Permissions API (older iPhone browsers): asking is the only way to find out
    }
  }, [ask]);

  useEffect(() => {
    void check();
    const again = () => document.visibilityState === "visible" && void check();
    const denied = () => setPerm("denied");
    document.addEventListener("visibilitychange", again);
    window.addEventListener(DENIED, denied);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(DENIED, denied);
    };
  }, [check]);

  return { perm, ask, recheck: check };
}

/** The position while the page is open, for the map only: nothing is sent or stored from here. Null until the first fix. */
export function useLivePosition() {
  const [at, setAt] = useState<(Position & { ts: number }) | null>(null);
  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    let id: number | null = null;
    const sync = () => {
      if (asking && id != null) { navigator.geolocation.clearWatch(id); id = null; }
      if (asking || id != null) return;
      id = navigator.geolocation.watchPosition(
        (p) => setAt({ ...position(p), ts: p.timestamp }),
        (e) => { if (e.code === 1) window.dispatchEvent(new Event(DENIED)); }, // no fix yet: the watch goes on
        { enableHighAccuracy: true, maximumAge: 5_000 },
      );
    };
    sync();
    window.addEventListener(WATCH, sync);
    return () => {
      window.removeEventListener(WATCH, sync);
      if (id != null) navigator.geolocation.clearWatch(id);
    };
  }, []);
  return at;
}
