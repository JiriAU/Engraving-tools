/** Small helpers for writing binary files: numbers as bytes, most significant first. */

export function concat(parts: Uint8Array[]): Uint8Array {
  let length = 0
  for (const p of parts) length += p.length
  const out = new Uint8Array(length)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export function ascii(text: string): Uint8Array {
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0x7f
  return out
}

/** A whole number in a fixed count of bytes. */
export function uint(value: number, bytes: number): Uint8Array {
  const out = new Uint8Array(bytes)
  let v = Math.max(0, Math.floor(value))
  for (let i = bytes - 1; i >= 0; i--) {
    out[i] = v % 256
    v = Math.floor(v / 256)
  }
  return out
}

export const u16 = (v: number): Uint8Array => uint(v, 2)
export const u32 = (v: number): Uint8Array => uint(v, 4)

export function float64(value: number): Uint8Array {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setFloat64(0, value)
  return out
}
