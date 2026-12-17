/**
 * Repeatable random numbers.
 *
 * Nothing here keeps state: the same three inputs always give the same number.
 * A pattern draws one number per copy and per setting (the channel), so moving
 * one setting does not reshuffle the others.
 */

function mix(h: number): number {
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h
}

/** A number in [0, 1) that depends only on the seed, the index and the channel. */
export function hash01(seed: number, index: number, channel: number): number {
  let h = mix((seed | 0) + 0x9e3779b9)
  h = mix(h ^ Math.imul((index | 0) + 1, 0x9e3779b1))
  h = mix(h ^ Math.imul((channel | 0) + 1, 0x7feb352d))
  return (h >>> 0) / 4294967296
}
