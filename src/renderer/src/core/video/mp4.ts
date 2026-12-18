/**
 * Writes an MP4 file around H.264 video that is already encoded: one track, no sound,
 * the index in front of the pictures so the file starts playing at once. Every frame is
 * shown for the same time, and the frames are stored in the order they are shown.
 */

import { ascii, concat, u16, u32 } from './bytes'

export interface VideoSample {
  /** one encoded frame, its parts each led by their length (the "avc" form, not Annex B) */
  data: Uint8Array
  /** a frame that can be shown without the ones before it */
  key: boolean
}

/** How the colours of the video are to be read, as numbers from the H.273 tables. */
export interface VideoColour {
  primaries: number
  transfer: number
  matrix: number
  fullRange: boolean
}

export interface Mp4Video {
  width: number
  height: number
  /** frames shown each second */
  rate: number
  /** the decoder's settings, as the encoder gives them (the content of the avcC box) */
  avcC: Uint8Array
  colour?: VideoColour | null
  samples: VideoSample[]
}

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(parts)
  return concat([u32(8 + body.length), ascii(type), body])
}

function fullBox(type: string, version: number, flags: number, ...parts: Uint8Array[]): Uint8Array {
  return box(type, new Uint8Array([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...parts)
}

const zeros = (count: number): Uint8Array => new Uint8Array(count)

/** The matrix that leaves the picture as it is. */
const UNITY = concat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)])

/** Ticks in a second, and how many of them one frame lasts. */
const TICKS_PER_FRAME = 1000

export function mp4File(video: Mp4Video): Uint8Array {
  const { samples } = video
  if (samples.length === 0) throw new Error('The clip has no frames.')
  if (!samples[0].key) throw new Error('The clip does not start with a whole frame.')
  const timescale = Math.round(video.rate * TICKS_PER_FRAME)
  const duration = samples.length * TICKS_PER_FRAME

  const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'))

  const colr = video.colour
    ? box('colr', ascii('nclx'), u16(video.colour.primaries), u16(video.colour.transfer), u16(video.colour.matrix), new Uint8Array([video.colour.fullRange ? 0x80 : 0]))
    : zeros(0)
  const name = zeros(32)
  const avc1 = box(
    'avc1',
    zeros(6),
    u16(1), // the one data reference
    zeros(16),
    u16(video.width),
    u16(video.height),
    u32(0x480000), // 72 dots per inch, across and down
    u32(0x480000),
    zeros(4),
    u16(1), // one frame in a sample
    name,
    u16(24), // colour depth
    u16(0xffff),
    box('avcC', video.avcC),
    colr
  )
  const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []))
  const stbl = (dataStart: number): Uint8Array =>
    box(
      'stbl',
      fullBox('stsd', 0, 0, u32(1), avc1),
      fullBox('stts', 0, 0, u32(1), u32(samples.length), u32(TICKS_PER_FRAME)),
      fullBox('stss', 0, 0, u32(keys.length), ...keys.map(u32)),
      fullBox('stsc', 0, 0, u32(1), u32(1), u32(samples.length), u32(1)),
      fullBox('stsz', 0, 0, u32(0), u32(samples.length), ...samples.map((s) => u32(s.data.length))),
      fullBox('stco', 0, 0, u32(1), u32(dataStart))
    )
  const moov = (dataStart: number): Uint8Array =>
    box(
      'moov',
      fullBox('mvhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u32(0x10000), u16(0x100), zeros(10), UNITY, zeros(24), u32(2)),
      box(
        'trak',
        // flags: the track is on, and part of the film
        fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), zeros(4), u32(duration), zeros(8), u16(0), u16(0), u16(0), zeros(2), UNITY, u32(video.width * 0x10000), u32(video.height * 0x10000)),
        box(
          'mdia',
          // language "und": not given
          fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u16(0x55c4), u16(0)),
          fullBox('hdlr', 0, 0, u32(0), ascii('vide'), zeros(12), ascii('VideoHandler'), zeros(1)),
          box(
            'minf',
            fullBox('vmhd', 0, 1, zeros(8)),
            box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
            stbl(dataStart)
          )
        )
      )
    )

  // the index holds where the pictures start, which depends on its own length
  const dataStart = ftyp.length + moov(0).length + 8
  const data = concat(samples.map((s) => s.data))
  if (dataStart + data.length > 0xffffffff) throw new Error('The clip is too large for one file.')
  return concat([ftyp, moov(dataStart), u32(8 + data.length), ascii('mdat'), data])
}
