// What a visit sends as proof: place, accuracy, the phone's own clock, and whether the app saw a false position. The server judges it.
type Fix = { lon: number; lat: number; accuracy?: number | null };
type AppBridge = { mocked?: () => boolean };

/** The Android app knows when a position came from a fake-GPS app; a browser cannot tell. */
export const isMocked = (w: unknown = typeof window === "undefined" ? undefined : window): boolean => {
  try { return (w as { SalesgateApp?: AppBridge } | undefined)?.SalesgateApp?.mocked?.() === true; } catch { return false; }
};
export const proofOf = (p: Fix, now = new Date(), mocked = isMocked()) =>
  ({ lon: p.lon, lat: p.lat, accuracy: p.accuracy ?? null, phone_at: now.toISOString(), mocked });

/** The position at the end of a visit. It must not hold the salesman up: after `ms` the visit ends without it, and the dealer is asked. */
export async function endProof(get: () => Promise<Fix>, ms = 6000) {
  const p = await Promise.race([get().catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), ms))]);
  return p ? proofOf(p) : { phone_at: new Date().toISOString(), mocked: isMocked() };
}
