/**
 * Turning text into a QR code matrix. The encoding itself (error correction,
 * masking, version choice) is done by the qrcode-generator library.
 */

import qrcode from 'qrcode-generator'

/** Error correction: how much of the code may be unreadable. L 7%, M 15%, Q 25%, H 30%. */
export type ErrorLevel = 'L' | 'M' | 'Q' | 'H'

export interface QrMatrix {
  /** squares per side, without the empty border */
  size: number
  /** QR version, 1 to 40 */
  version: number
  /** dark[row][col] */
  dark: boolean[][]
}

/** Bytes that fit in the largest code (version 40) at each level. */
export const MAX_BYTES: Record<ErrorLevel, number> = { L: 2953, M: 2331, Q: 1663, H: 1273 }

const utf8 = new TextEncoder()

/**
 * The smallest QR code that holds the text at the given error correction.
 * Text is stored as UTF-8, which is what phones expect. Throws a readable
 * error when the text is empty or too long.
 */
export function encodeQr(text: string, level: ErrorLevel = 'H'): QrMatrix {
  if (text.length === 0) throw new Error('Type something to put in the code.')
  const bytes = utf8.encode(text).length
  if (bytes > MAX_BYTES[level]) {
    throw new Error(`This is too long for a QR code at this error correction: ${bytes} bytes, the limit is ${MAX_BYTES[level]}.`)
  }
  // The library's own conversion keeps only the low byte of each character.
  qrcode.stringToBytes = (s: string): number[] => Array.from(utf8.encode(s))
  const qr = qrcode(0, level)
  try {
    qr.addData(text, 'Byte')
    qr.make()
  } catch (e) {
    throw new Error(`The QR code could not be made: ${e instanceof Error ? e.message : String(e)}`)
  }
  const size = qr.getModuleCount()
  const dark: boolean[][] = []
  for (let r = 0; r < size; r++) {
    const row: boolean[] = []
    for (let c = 0; c < size; c++) row.push(qr.isDark(r, c))
    dark.push(row)
  }
  return { size, version: (size - 17) / 4, dark }
}

export type WifiSecurity = 'WPA' | 'WEP' | 'nopass'

export interface WifiDetails {
  ssid: string
  password: string
  security: WifiSecurity
  hidden: boolean
}

/** Backslash-escape the characters that have a meaning in the Wi-Fi format. */
function escapeWifi(s: string): string {
  return s.replace(/([\\;,:"])/g, '\\$1')
}

/** The text a phone reads as "join this Wi-Fi network". */
export function wifiPayload(w: WifiDetails): string {
  let out = `WIFI:T:${w.security};S:${escapeWifi(w.ssid)};`
  if (w.security !== 'nopass') out += `P:${escapeWifi(w.password)};`
  if (w.hidden) out += 'H:true;'
  return `${out};`
}
