// Draws the app icon (a tapered tumbler on an orange tile) and writes it as a PNG.
// Run with: node scripts/make-icon.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const SIZE = 512
const SS = 4 // samples per pixel along each axis

const ORANGE = [255, 138, 61]
const DARK = [27, 20, 14]
const STEEL = [226, 230, 235]

function inRoundedSquare(x, y, inset, radius) {
  const lo = inset
  const hi = SIZE - inset
  if (x < lo || x > hi || y < lo || y > hi) return false
  const cx = Math.min(Math.max(x, lo + radius), hi - radius)
  const cy = Math.min(Math.max(y, lo + radius), hi - radius)
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2
}

// Tumbler: wide at the rim, narrow at the base.
const TOP = 108
const BOTTOM = 412
const HALF_TOP = 118
const HALF_BOTTOM = 84
function halfWidth(y) {
  return HALF_TOP + ((HALF_BOTTOM - HALF_TOP) * (y - TOP)) / (BOTTOM - TOP)
}
function inTumbler(x, y) {
  if (y < TOP || y > BOTTOM) return false
  return Math.abs(x - SIZE / 2) <= halfWidth(y)
}
// The engraving: a ring and a dot, drawn narrower lower down like everything on a taper.
function inMark(x, y) {
  const cy = 250
  const dx = (x - SIZE / 2) / (halfWidth(y) / halfWidth(cy))
  const d = Math.hypot(dx, y - cy)
  return (d > 44 && d < 60) || d < 20
}

function colourAt(x, y) {
  if (!inRoundedSquare(x, y, 16, 104)) return null
  if (inTumbler(x, y)) return inMark(x, y) ? STEEL : DARK
  return ORANGE
}

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1))
for (let py = 0; py < SIZE; py++) {
  const row = py * (SIZE * 4 + 1)
  raw[row] = 0 // no filter
  for (let px = 0; px < SIZE; px++) {
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let j = 0; j < SS; j++) {
      for (let i = 0; i < SS; i++) {
        const c = colourAt(px + (i + 0.5) / SS, py + (j + 0.5) / SS)
        if (c) {
          r += c[0]
          g += c[1]
          b += c[2]
          n++
        }
      }
    }
    const o = row + 1 + px * 4
    if (n > 0) {
      raw[o] = Math.round(r / n)
      raw[o + 1] = Math.round(g / n)
      raw[o + 2] = Math.round(b / n)
      raw[o + 3] = Math.round((255 * n) / (SS * SS))
    }
  }
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const out = Buffer.alloc(8 + data.length + 4)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), 8 + data.length)
  return out
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
for (const target of ['build/icon.png', 'resources/icon.png']) {
  const file = join(root, target)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, png)
  console.log(`wrote ${target} (${png.length} bytes)`)
}
