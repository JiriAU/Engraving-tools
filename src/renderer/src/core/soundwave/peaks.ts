/**
 * A sound clip as numbers to draw: how loud it is, slice by slice. A clip is
 * one channel of samples between -1 and 1; a waveform shows, for each of its
 * bars, the loudest sample of the slice of time the bar stands for.
 */

import { hash01 } from '../random'

export interface Clip {
  samples: Float32Array
  /** samples in a second */
  rate: number
}

export function clipSeconds(clip: Clip): number {
  return clip.rate > 0 ? clip.samples.length / clip.rate : 0
}

/** Several channels as one: their average, sample by sample. */
export function mixDown(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0)
  if (channels.length === 1) return channels[0]
  const length = Math.min(...channels.map((c) => c.length))
  const out = new Float32Array(length)
  for (const channel of channels) for (let i = 0; i < length; i++) out[i] += channel[i]
  for (let i = 0; i < length; i++) out[i] /= channels.length
  return out
}

/**
 * The loudest value in each of `count` equal slices of the clip between two
 * times, in seconds. The numbers are as loud as the samples are: nothing is
 * stretched to full height here.
 */
export function loudest(clip: Clip, from: number, to: number, count: number): number[] {
  const n = Math.max(0, Math.floor(count))
  const total = clip.samples.length
  const a = Math.min(total, Math.max(0, Math.round(Math.min(from, to) * clip.rate)))
  const b = Math.min(total, Math.max(a, Math.round(Math.max(from, to) * clip.rate)))
  const out: number[] = new Array<number>(n).fill(0)
  if (n === 0 || b <= a) return out
  const span = b - a
  for (let k = 0; k < n; k++) {
    const start = a + Math.floor((k * span) / n)
    // a slice shorter than one sample still looks at the sample it falls in
    const end = Math.max(start + 1, a + Math.floor(((k + 1) * span) / n))
    let peak = 0
    for (let i = start; i < end && i < b; i++) {
      const v = Math.abs(clip.samples[i])
      if (v > peak) peak = v
    }
    out[k] = peak
  }
  return out
}

/**
 * Peaks as bar heights from 0 to 1. The loudest becomes 1. `lift` (0 to 1)
 * raises the quiet parts toward the loud ones, since speech is mostly quiet
 * with a few loud moments and would otherwise draw as a few tall bars in a
 * row of stubs. A clip that is silent all through gives all zeros.
 */
export function levels(peaks: number[], lift = 0): number[] {
  const top = peaks.reduce((m, p) => (p > m ? p : m), 0)
  if (!(top > 0)) return peaks.map(() => 0)
  const power = 1 - 0.65 * Math.min(1, Math.max(0, lift))
  return peaks.map((p) => (Math.max(0, p) / top) ** power)
}

/**
 * A made-up clip that sounds like nothing but looks like a few spoken words:
 * bursts of a wavering tone with pauses between them. For trying the tool
 * without a recording, and for tests.
 */
export function sampleClip(seconds = 3.2, rate = 8000): Clip {
  const n = Math.round(seconds * rate)
  const samples = new Float32Array(n)
  // each word: when it starts, how long it lasts, how loud, and its pitch
  const words = [
    [0.12, 0.42, 0.55, 190],
    [0.62, 0.3, 0.9, 230],
    [1.02, 0.55, 0.7, 170],
    [1.78, 0.25, 0.45, 260],
    [2.1, 0.7, 1, 205],
    [2.9, 0.2, 0.35, 150]
  ]
  for (let w = 0; w < words.length; w++) {
    const [start, length, loud, pitch] = words[w]
    const from = Math.round(start * rate)
    const count = Math.round(length * rate)
    for (let i = 0; i < count && from + i < n; i++) {
      const t = i / rate
      const x = i / count
      // a word swells quickly and dies away, with two or three syllables in it
      const swell = Math.sin(Math.PI * Math.min(1, x * 1.15)) ** 0.7
      const syllables = 0.6 + 0.4 * Math.abs(Math.sin(Math.PI * (2 + (w % 2)) * x))
      const breath = 0.75 + 0.25 * hash01(7, Math.floor(i / 40), w)
      const tone = Math.sin(2 * Math.PI * pitch * t) * 0.7 + Math.sin(2 * Math.PI * pitch * 2.02 * t) * 0.3
      samples[from + i] += loud * swell * syllables * breath * tone
    }
  }
  return { samples, rate }
}
