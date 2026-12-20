"use client";
import { useCallback, useEffect, useState } from "react";
import { geoProblem, permFromGeoError, type GeoProblem, type Perm } from "./location";

const DENIED = "ss-geo-denied";
const askBrowser = (ok: () => void, fail: (code: number) => void) =>
  navigator.geolocation.getCurrentPosition(ok, (e) => fail(e.code), { maximumAge: 60_000, timeout: 10_000 });

/** Current fix for a check-in. Rejects with the name of the problem; a refusal also blocks the page at once. */
export function getPosition(): Promise<{ lon: number; lat: number; accuracy: number }> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lon: p.coords.longitude, lat: p.coords.latitude, accuracy: p.coords.accuracy }),
      (e) => {
        if (e.code === 1) window.dispatchEvent(new Event(DENIED));
        reject(geoProblem(e.code) satisfies GeoProblem);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    ),
  );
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
