import { describe, expect, it } from 'vitest'
import { ascii, concat, float64, u16, u32, uint } from '../src/renderer/src/core/video/bytes'
import { type VideoSample, mp4File } from '../src/renderer/src/core/video/mp4'
import { webmFile } from '../src/renderer/src/core/video/webm'

/** Frames of made-up bytes: each one a different length, filled with its own number. */
function frames(count: number, keyEvery: number): VideoSample[] {
  return Array.from({ length: count }, (_, i) => ({ data: new Uint8Array(20 + i).fill(i + 1), key: i % keyEvery === 0 }))
}

const text = (bytes: Uint8Array): string => String.fromCharCode(...bytes)
const read32 = (bytes: Uint8Array, at: number): number => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at)

interface Box {
  type: string
  /** where the content starts and ends in the file */
  start: number
  end: number
}

/** The boxes that stand side by side in a stretch of an MP4 file. */
function boxes(file: Uint8Array, start: number, end: number): Box[] {
  const found: Box[] = []
  let at = start
  while (at < end) {
    const size = read32(file, at)
    expect(size).toBeGreaterThanOrEqual(8)
    expect(at + size).toBeLessThanOrEqual(end)
    found.push({ type: text(file.subarray(at + 4, at + 8)), start: at + 8, end: at + size })
    at += size
  }
  expect(at).toBe(end)
  return found
}

/** Follow a path of box types down from the top of the file. */
function find(file: Uint8Array, path: string[]): Box {
  let range = { start: 0, end: file.length }
  let box: Box | undefined
  for (const type of path) {
    // the sample table's description list has a count in front of its boxes
    box = boxes(file, range.start, range.end).find((b) => b.type === type)
    if (!box) throw new Error(`no ${type} box`)
    range = box
  }
  return box as Box
}

describe('writing bytes', () => {
  it('writes whole numbers with the largest part first', () => {
    expect([...u16(0x1234)]).toEqual([0x12, 0x34])
    expect([...u32(0x01020304)]).toEqual([1, 2, 3, 4])
    expect([...uint(2 ** 40 + 5, 8)]).toEqual([0, 0, 1, 0, 0, 0, 0, 5])
    expect([...ascii('avc1')]).toEqual([0x61, 0x76, 0x63, 0x31])
    expect(new DataView(float64(4000).buffer).getFloat64(0)).toBe(4000)
    expect([...concat([u16(1), new Uint8Array(0), u16(2)])]).toEqual([0, 1, 0, 2])
  })
})

describe('an MP4 file', () => {
  const avcC = new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 2, 0x67, 0x64, 1, 0, 2, 0x68, 0xee])
  const samples = frames(90, 30)
  const file = mp4File({ width: 720, height: 1080, rate: 30, avcC, samples })

  it('is made of a type, an index and the pictures, in that order, with nothing left over', () => {
    expect(boxes(file, 0, file.length).map((b) => b.type)).toEqual(['ftyp', 'moov', 'mdat'])
    expect(text(file.subarray(8, 12))).toBe('isom')
    expect(boxes(file, find(file, ['moov']).start, find(file, ['moov']).end).map((b) => b.type)).toEqual(['mvhd', 'trak'])
  })

  it('lasts as long as its frames at the frame rate', () => {
    const mvhd = find(file, ['moov', 'mvhd'])
    const timescale = read32(file, mvhd.start + 12)
    const duration = read32(file, mvhd.start + 16)
    expect(duration / timescale).toBe(3)
    const mdhd = find(file, ['moov', 'trak', 'mdia', 'mdhd'])
    expect(read32(file, mdhd.start + 16) / read32(file, mdhd.start + 12)).toBe(3)
    const stts = find(file, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stts'])
    expect(read32(file, stts.start + 4)).toBe(1)
    expect(read32(file, stts.start + 8)).toBe(90)
    expect(read32(file, stts.start + 12) / timescale).toBeCloseTo(1 / 30, 12)
  })

  it('says how large the picture is', () => {
    const tkhd = find(file, ['moov', 'trak', 'tkhd'])
    expect(read32(file, tkhd.end - 8) / 0x10000).toBe(720)
    expect(read32(file, tkhd.end - 4) / 0x10000).toBe(1080)
    const stsd = find(file, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd'])
    // version and flags, the count, then the one description
    expect(read32(file, stsd.start + 4)).toBe(1)
    const entry = boxes(file, stsd.start + 8, stsd.end)[0]
    expect(entry.type).toBe('avc1')
    const view = new DataView(file.buffer)
    expect(view.getUint16(entry.start + 24)).toBe(720)
    expect(view.getUint16(entry.start + 26)).toBe(1080)
    // the decoder's settings follow the fixed part of the description, untouched
    const inner = boxes(file, entry.start + 78, entry.end)
    expect(inner.map((b) => b.type)).toEqual(['avcC'])
    expect([...file.subarray(inner[0].start, inner[0].end)]).toEqual([...avcC])
  })

  it('points at every frame where it lies', () => {
    const stbl = ['moov', 'trak', 'mdia', 'minf', 'stbl']
    const stsz = find(file, [...stbl, 'stsz'])
    expect(read32(file, stsz.start + 8)).toBe(90)
    const sizes = samples.map((_, i) => read32(file, stsz.start + 12 + 4 * i))
    expect(sizes).toEqual(samples.map((s) => s.data.length))
    const stco = find(file, [...stbl, 'stco'])
    expect(read32(file, stco.start + 4)).toBe(1)
    let at = read32(file, stco.start + 8)
    expect(at).toBe(find(file, ['mdat']).start)
    samples.forEach((s, i) => {
      expect(file[at]).toBe(i + 1)
      expect(file[at + s.data.length - 1]).toBe(i + 1)
      at += s.data.length
    })
    expect(at).toBe(file.length)
    const stsc = find(file, [...stbl, 'stsc'])
    expect([read32(file, stsc.start + 8), read32(file, stsc.start + 12), read32(file, stsc.start + 16)]).toEqual([1, 90, 1])
  })

  it('lists the whole frames, counted from one', () => {
    const stss = find(file, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stss'])
    expect(read32(file, stss.start + 4)).toBe(3)
    expect([0, 1, 2].map((i) => read32(file, stss.start + 8 + 4 * i))).toEqual([1, 31, 61])
  })

  it('says how its colours are to be read when that is known', () => {
    const coloured = mp4File({ width: 720, height: 720, rate: 30, avcC, samples, colour: { primaries: 1, transfer: 13, matrix: 1, fullRange: false } })
    const stsd = find(coloured, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd'])
    const entry = boxes(coloured, stsd.start + 8, stsd.end)[0]
    const inner = boxes(coloured, entry.start + 78, entry.end)
    expect(inner.map((b) => b.type)).toEqual(['avcC', 'colr'])
    expect([...coloured.subarray(inner[1].start, inner[1].end)]).toEqual([...ascii('nclx'), 0, 1, 0, 13, 0, 1, 0])
    // the pictures have moved by the length of that note, and the index knows it
    const stco = find(coloured, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stco'])
    expect(read32(coloured, stco.start + 8)).toBe(find(coloured, ['mdat']).start)
  })

  it('refuses a clip without frames, or one that starts in the middle of a group', () => {
    expect(() => mp4File({ width: 2, height: 2, rate: 30, avcC, samples: [] })).toThrow()
    expect(() => mp4File({ width: 2, height: 2, rate: 30, avcC, samples: [{ data: new Uint8Array(4), key: false }] })).toThrow()
  })
})

interface Element {
  id: number
  start: number
  end: number
}

/** The elements that stand side by side in a stretch of a WebM file. */
function elements(file: Uint8Array, start: number, end: number): Element[] {
  const found: Element[] = []
  let at = start
  while (at < end) {
    // the id keeps its length marker
    let idLength = 1
    while (!(file[at] & (0x80 >> (idLength - 1)))) idLength++
    let id = 0
    for (let i = 0; i < idLength; i++) id = id * 256 + file[at + i]
    at += idLength
    // the size drops it
    let sizeLength = 1
    while (!(file[at] & (0x80 >> (sizeLength - 1)))) sizeLength++
    let size = file[at] & (0xff >> sizeLength)
    for (let i = 1; i < sizeLength; i++) size = size * 256 + file[at + i]
    at += sizeLength
    expect(at + size).toBeLessThanOrEqual(end)
    found.push({ id, start: at, end: at + size })
    at += size
  }
  expect(at).toBe(end)
  return found
}

const numberAt = (file: Uint8Array, e: Element): number => {
  let v = 0
  for (let i = e.start; i < e.end; i++) v = v * 256 + file[i]
  return v
}

describe('a WebM file', () => {
  const samples = frames(75, 30)
  const file = webmFile({ codec: 'V_VP9', width: 1080, height: 608, rate: 30, samples })
  const top = elements(file, 0, file.length)
  const segment = top[1]
  const parts = elements(file, segment.start, segment.end)
  const child = (parent: Element, id: number): Element => {
    const e = elements(file, parent.start, parent.end).find((x) => x.id === id)
    if (!e) throw new Error(`no element ${id.toString(16)}`)
    return e
  }

  it('is a header and one segment, with nothing left over', () => {
    expect(top.map((e) => e.id)).toEqual([0x1a45dfa3, 0x18538067])
    expect(text(file.subarray(child(top[0], 0x4282).start, child(top[0], 0x4282).end))).toBe('webm')
    expect(parts.map((e) => e.id)).toEqual([0x1549a966, 0x1654ae6b, 0x1c53bb6b, 0x1f43b675, 0x1f43b675, 0x1f43b675])
  })

  it('says how long it lasts, in milliseconds', () => {
    const info = parts[0]
    expect(numberAt(file, child(info, 0x2ad7b1))).toBe(1_000_000)
    const duration = child(info, 0x4489)
    expect(new DataView(file.buffer).getFloat64(duration.start)).toBe(2500)
  })

  it('describes its one video track', () => {
    const track = child(parts[1], 0xae)
    expect(text(file.subarray(child(track, 0x86).start, child(track, 0x86).end))).toBe('V_VP9')
    expect(numberAt(file, child(track, 0x83))).toBe(1)
    expect(numberAt(file, child(track, 0x23e383))).toBe(33333333)
    const video = child(track, 0xe0)
    expect(numberAt(file, child(video, 0xb0))).toBe(1080)
    expect(numberAt(file, child(video, 0xba))).toBe(608)
  })

  it('starts a group at every whole frame and gives each frame its time', () => {
    const groups = parts.slice(3)
    const seen: { time: number; key: boolean; first: number; length: number }[] = []
    const starts: number[] = []
    for (const group of groups) {
      const inside = elements(file, group.start, group.end)
      expect(inside[0].id).toBe(0xe7)
      const groupTime = numberAt(file, inside[0])
      starts.push(groupTime)
      for (const block of inside.slice(1)) {
        expect(block.id).toBe(0xa3)
        expect(file[block.start]).toBe(0x81)
        const offset = new DataView(file.buffer).getInt16(block.start + 1)
        seen.push({ time: groupTime + offset, key: file[block.start + 3] === 0x80, first: file[block.start + 4], length: block.end - block.start - 4 })
      }
    }
    expect(starts).toEqual([0, 1000, 2000])
    expect(seen).toHaveLength(75)
    seen.forEach((frame, i) => {
      expect(frame.time).toBe(Math.round((i * 1000) / 30))
      expect(frame.key).toBe(i % 30 === 0)
      expect(frame.first).toBe(i + 1)
      expect(frame.length).toBe(20 + i)
    })
  })

  it('has an index that points at the start of every group', () => {
    const points = elements(file, parts[2].start, parts[2].end)
    expect(points).toHaveLength(3)
    points.forEach((point, i) => {
      expect(point.id).toBe(0xbb)
      expect(numberAt(file, child(point, 0xb3))).toBe(i * 1000)
      const place = numberAt(file, child(child(point, 0xb7), 0xf1))
      // counted from the start of the segment's content
      expect([...file.subarray(segment.start + place, segment.start + place + 4)]).toEqual([0x1f, 0x43, 0xb6, 0x75])
    })
  })

  it('notes the colours inside the video settings when they are known', () => {
    const coloured = webmFile({ codec: 'V_VP8', width: 720, height: 720, rate: 30, samples, colour: { primaries: 1, transfer: 13, matrix: 1, fullRange: true } })
    const seg = elements(coloured, 0, coloured.length)[1]
    const tracks = elements(coloured, seg.start, seg.end)[1]
    const track = elements(coloured, tracks.start, tracks.end)[0]
    const video = elements(coloured, track.start, track.end).find((e) => e.id === 0xe0) as Element
    const colour = elements(coloured, video.start, video.end).find((e) => e.id === 0x55b0) as Element
    const values = Object.fromEntries(elements(coloured, colour.start, colour.end).map((e) => [e.id, numberAt(coloured, e)]))
    expect(values).toEqual({ 0x55b1: 1, 0x55b9: 2, 0x55ba: 13, 0x55bb: 1 })
  })

  it('starts a new group before a frame is further from its group than the file can say', () => {
    // one whole frame, then a minute without another
    const long = webmFile({ codec: 'V_VP9', width: 64, height: 64, rate: 30, samples: frames(1800, 100000) })
    const seg = elements(long, 0, long.length)[1]
    const groups = elements(long, seg.start, seg.end).filter((e) => e.id === 0x1f43b675)
    expect(groups.length).toBe(2)
    for (const group of groups) {
      for (const block of elements(long, group.start, group.end).slice(1)) {
        expect(new DataView(long.buffer).getInt16(block.start + 1)).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('refuses a clip without frames, or one that starts in the middle of a group', () => {
    expect(() => webmFile({ codec: 'V_VP9', width: 2, height: 2, rate: 30, samples: [] })).toThrow()
    expect(() => webmFile({ codec: 'V_VP9', width: 2, height: 2, rate: 30, samples: [{ data: new Uint8Array(4), key: false }] })).toThrow()
  })
})
