/**
 * Reading a sound file and playing a part of it, with the browser engine's
 * own audio: it reads MP3, WAV, M4A (AAC), OGG and FLAC, so the app needs no
 * audio library.
 */

import { type Clip, mixDown } from '../../core/soundwave/peaks'

/** Clips are read at this rate: plenty to see how loud they are, and a 5 minute song stays under 30 MB. */
export const READ_RATE = 22050
/** Larger files are refused before they are read. */
export const MOST_BYTES = 80 * 1024 * 1024
/** Longer clips are refused once read: a waveform of more would show little. */
export const MOST_SECONDS = 20 * 60

export async function readAudio(bytes: Uint8Array): Promise<Clip> {
  if (bytes.byteLength > MOST_BYTES) throw new Error(`That file is larger than ${MOST_BYTES / 1024 / 1024} MB. Cut the part you want with a sound editor first.`)
  // the reader takes the bytes over, so it gets a copy of its own
  const copy = bytes.slice().buffer
  const context = new OfflineAudioContext(1, 1, READ_RATE)
  let decoded: AudioBuffer
  try {
    decoded = await context.decodeAudioData(copy)
  } catch {
    throw new Error('That file could not be read as sound. MP3, WAV, M4A, OGG and FLAC files can be read.')
  }
  if (decoded.duration > MOST_SECONDS) throw new Error(`The recording is longer than ${MOST_SECONDS / 60} minutes. Cut the part you want with a sound editor first.`)
  const channels: Float32Array[] = []
  for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c))
  const samples = mixDown(channels)
  if (samples.length === 0) throw new Error('That file holds no sound.')
  return { samples, rate: decoded.sampleRate }
}

/** Plays one part of a clip at a time through the computer's speakers. */
export class Player {
  private context: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null
  private buffer: { clip: Clip; data: AudioBuffer } | null = null
  private startedAt = 0
  private from = 0

  /** Plays from `from` to `to` seconds; calls `ended` when it stops by itself. */
  async play(clip: Clip, from: number, to: number, ended: () => void): Promise<void> {
    this.stop()
    // made only when asked for, so that opening the tool does not open the sound device
    this.context ??= new AudioContext()
    if (this.context.state === 'suspended') await this.context.resume()
    if (this.buffer?.clip !== clip) {
      const data = this.context.createBuffer(1, clip.samples.length, clip.rate)
      data.copyToChannel(clip.samples as Float32Array<ArrayBuffer>, 0)
      this.buffer = { clip, data }
    }
    const source = this.context.createBufferSource()
    source.buffer = this.buffer.data
    source.connect(this.context.destination)
    source.onended = () => {
      if (this.source !== source) return
      this.source = null
      ended()
    }
    this.source = source
    this.from = from
    this.startedAt = this.context.currentTime
    source.start(0, from, Math.max(0.01, to - from))
  }

  stop(): void {
    const source = this.source
    this.source = null
    if (source) {
      source.onended = null
      try {
        source.stop()
      } catch {
        // it had stopped already
      }
    }
  }

  /** Where the playing has got to in the clip, in seconds; null when nothing plays. */
  position(): number | null {
    return this.source && this.context ? this.from + (this.context.currentTime - this.startedAt) : null
  }

  close(): void {
    this.stop()
    void this.context?.close()
    this.context = null
    this.buffer = null
  }
}
