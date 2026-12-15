/** A random 14-character password (no look-alike characters), made in the browser. */
export function newPassword(len = 14) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const r = crypto.getRandomValues(new Uint32Array(len));
  return Array.from(r, (x) => abc[x % abc.length]).join("");
}
