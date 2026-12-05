/** Deterministic value in [0, 1) for an index and a salt, so any record can be derived without generating the ones before it. */
export function rand(index: number, salt: number): number {
  let h = Math.imul(index + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

export function pick<T>(items: readonly T[], r: number): T {
  const item = items[Math.min(items.length - 1, Math.floor(r * items.length))]
  if (item === undefined) throw new Error('pick() from an empty list')
  return item
}

/** Standard normal from two uniforms. */
export const normal = (index: number, salt: number) =>
  Math.sqrt(-2 * Math.log(1 - rand(index, salt))) * Math.cos(2 * Math.PI * rand(index, salt + 500))
