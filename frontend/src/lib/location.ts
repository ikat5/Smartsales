// The SR page works only while the browser shares the location (plan decision 4). Pure rules; the hook is in useLocation.ts.
export type Perm = "checking" | "prompt" | "granted" | "denied" | "unsupported";
export type Gate = "open" | "checking" | "blocked";

/** Only `granted` opens the page; `prompt` and `denied` show the blocking screen (with an Allow button or the how-to). */
export const gateFor = (p: Perm): Gate => (p === "granted" ? "open" : p === "checking" ? "checking" : "blocked");

/** Code 1 means the user said no or revoked it; 2 and 3 are GPS trouble, the permission itself stands. */
export const permFromGeoError = (code: number): Perm | null => (code === 1 ? "denied" : null);

export type GeoProblem = "geoUnavailable" | "geoTimeout";
export const geoProblem = (code: number): GeoProblem => (code === 3 ? "geoTimeout" : "geoUnavailable");
