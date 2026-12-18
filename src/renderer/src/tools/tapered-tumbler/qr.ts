/**
 * What the QR panel holds while the app is open. None of it is saved: a code
 * may carry a Wi-Fi password, which should not sit in the settings file.
 */

import { create } from 'zustand'
import { type ErrorLevel, type QrMatrix, type WifiSecurity, wifiPayload } from '../../core/qr/encode'
import { type QrEngrave, qrDocument } from '../../core/qr/outline'
import { countPaths } from '../../core/svg/flatten'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import { MM_PER_INCH } from '../../core/svg/units'
import type { MadeArtwork } from './artwork'

export interface QrForm {
  kind: 'text' | 'wifi'
  text: string
  ssid: string
  password: string
  security: WifiSecurity
  hidden: boolean
}

export const useQrForm = create<QrForm & { patch(p: Partial<QrForm>): void }>((set) => ({
  kind: 'text',
  text: '',
  ssid: '',
  password: '',
  security: 'WPA',
  hidden: false,
  patch: (p) => set(p)
}))

/** The text to put in the code, or an empty string while the form is incomplete. */
export function qrPayload(f: QrForm): string {
  if (f.kind === 'text') return f.text.trim()
  if (f.ssid === '') return ''
  if (f.security !== 'nopass' && f.password === '') return ''
  return wifiPayload(f)
}

/** Identifies a code, so the artwork is only rebuilt when something about it changed. */
export function qrKey(payload: string, level: ErrorLevel, engrave: QrEngrave): string {
  return JSON.stringify([payload, level, engrave])
}

/**
 * The code as artwork. It carries itself as an SVG file, one unit per square,
 * so a project that is saved with it opens again without the form it was made from.
 */
export function qrArtwork(qr: QrMatrix, engrave: QrEngrave, key: string): MadeArtwork {
  const doc = qrDocument(qr, engrave)
  const side = doc.artboard.width
  const svg = serializeSvg(doc.root, { widthMm: side, heightMm: side, toCanvas: IDENTITY, dpi: MM_PER_INCH, title: 'QR code' })
  return {
    name: 'QR code.svg',
    kind: 'svg',
    bytes: new TextEncoder().encode(svg),
    doc,
    stats: countPaths(doc.root),
    generated: { kind: 'qr', key, squares: qr.size }
  }
}
