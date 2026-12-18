/** The parts of fontkit this app uses. Version 3.0 ships no types of its own. */
declare module 'fontkit' {
  export interface PathCommand {
    command: 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'bezierCurveTo' | 'closePath'
    args: number[]
  }

  export interface Glyph {
    id: number
    path: { commands: PathCommand[] }
    bbox: { minX: number; minY: number; maxX: number; maxY: number }
    advanceWidth: number
  }

  export interface GlyphPosition {
    xAdvance: number
    yAdvance: number
    xOffset: number
    yOffset: number
  }

  export interface GlyphRun {
    glyphs: Glyph[]
    positions: GlyphPosition[]
    advanceWidth: number
  }

  export interface Font {
    postscriptName: string | null
    fullName: string | null
    familyName: string | null
    subfamilyName: string | null
    unitsPerEm: number
    ascent: number
    descent: number
    capHeight: number
    layout(text: string): GlyphRun
    hasGlyphForCodePoint(codePoint: number): boolean
    glyphForCodePoint(codePoint: number): Glyph
    /** variable fonts: the styles the font names, each with its axis settings */
    namedVariations?: Record<string, Record<string, number>>
    getVariation?(variation: string | Record<string, number>): Font | null
  }

  /** A file that holds several fonts, such as a .ttc. */
  export interface FontCollection {
    fonts: Font[]
    getFont(postscriptName: string): Font | null
  }

  export function create(buffer: Uint8Array): Font | FontCollection | null
}
