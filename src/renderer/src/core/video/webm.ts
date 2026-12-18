/**
 * Writes a WebM file around VP9 or VP8 video that is already encoded: one track, no
 * sound, with its length and an index of where each second starts, so it can be wound.
 */

import { ascii, concat, float64, uint } from './bytes'
import type { VideoColour, VideoSample } from './mp4'

export interface WebmVideo {
  codec: 'V_VP9' | 'V_VP8'
  width: number
  height: number
  /** frames shown each second */
  rate: number
  colour?: VideoColour | null
  samples: VideoSample[]
}

/** A length as EBML writes it: the count of leading zero bits says how many bytes it takes. */
function size(length: number): Uint8Array {
  for (let bytes = 1; bytes <= 4; bytes++) {
    if (length < 2 ** (7 * bytes) - 1) {
      const out = uint(length, bytes)
      out[0] |= 0x80 >> (bytes - 1)
      return out
    }
  }
  const out = uint(length, 8)
  out[0] = 0x01
  return out
}

function element(id: number, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(parts)
  const idBytes = id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1
  return concat([uint(id, idBytes), size(body.length), body])
}

/** A whole number in as few bytes as it needs. */
function number(value: number): Uint8Array {
  let bytes = 1
  while (bytes < 8 && value >= 2 ** (8 * bytes)) bytes++
  return uint(value, bytes)
}

const ID = {
  ebml: 0x1a45dfa3,
  segment: 0x18538067,
  info: 0x1549a966,
  tracks: 0x1654ae6b,
  cues: 0x1c53bb6b,
  cluster: 0x1f43b675
}

/** Milliseconds: the unit every time in the file is counted in. */
const TICK_NS = 1_000_000
/** The furthest a frame's time can be from the start of its group, as the file stores it. */
const GROUP_REACH = 32767

export function webmFile(video: WebmVideo): Uint8Array {
  const { samples } = video
  if (samples.length === 0) throw new Error('The clip has no frames.')
  if (!samples[0].key) throw new Error('The clip does not start with a whole frame.')
  const timeOf = (i: number): number => Math.round((i * 1000) / video.rate)

  const header = element(
    ID.ebml,
    element(0x4286, number(1)),
    element(0x42f7, number(1)),
    element(0x42f2, number(4)),
    element(0x42f3, number(8)),
    element(0x4282, ascii('webm')),
    element(0x4287, number(2)),
    element(0x4285, number(2))
  )
  const info = element(
    ID.info,
    element(0x2ad7b1, number(TICK_NS)),
    element(0x4d80, ascii('Engraving Tools')),
    element(0x5741, ascii('Engraving Tools')),
    element(0x4489, float64((samples.length * 1000) / video.rate))
  )
  const colour = video.colour
    ? element(
        0x55b0,
        element(0x55b1, number(video.colour.matrix)),
        // 1 is the broadcast range, 2 the full range
        element(0x55b9, number(video.colour.fullRange ? 2 : 1)),
        element(0x55ba, number(video.colour.transfer)),
        element(0x55bb, number(video.colour.primaries))
      )
    : new Uint8Array(0)
  const tracks = element(
    ID.tracks,
    element(
      0xae,
      element(0xd7, number(1)),
      element(0x73c5, number(1)),
      element(0x9c, number(0)),
      element(0x86, ascii(video.codec)),
      element(0x83, number(1)),
      element(0x23e383, number(Math.round(1e9 / video.rate))),
      element(0xe0, element(0xb0, number(video.width)), element(0xba, number(video.height)), colour)
    )
  )

  // A group of frames starts at every whole frame, so winding to a group shows a picture at once.
  const groups: { time: number; bytes: Uint8Array }[] = []
  let start = 0
  const close = (end: number): void => {
    const time = timeOf(start)
    const blocks: Uint8Array[] = []
    for (let i = start; i < end; i++) {
      blocks.push(element(0xa3, new Uint8Array([0x81]), uint(timeOf(i) - time, 2), new Uint8Array([samples[i].key ? 0x80 : 0]), samples[i].data))
    }
    groups.push({ time, bytes: element(ID.cluster, element(0xe7, number(time)), ...blocks) })
    start = end
  }
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].key || timeOf(i) - timeOf(start) > GROUP_REACH) close(i)
  }
  close(samples.length)

  // The index stands before the groups, so a player has it before it needs it. Places are
  // written in eight bytes each, so the index is as long whatever they come to.
  const cuesOf = (places: number[]): Uint8Array =>
    element(ID.cues, ...groups.map((g, i) => element(0xbb, element(0xb3, number(g.time)), element(0xb7, element(0xf7, number(1)), element(0xf1, uint(places[i], 8))))))
  const before = info.length + tracks.length + cuesOf(groups.map(() => 0)).length
  const places: number[] = []
  let at = before
  for (const g of groups) {
    places.push(at)
    at += g.bytes.length
  }
  return concat([header, element(ID.segment, info, tracks, cuesOf(places), ...groups.map((g) => g.bytes))])
}
