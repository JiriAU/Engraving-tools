/**
 * Reading a font file and turning text into outlines. This is the one place
 * that knows about the font library (fontkit), which does the kerning,
 * ligatures and the joining forms that script fonts rely on.
 */

import { type Font, type FontCollection, create } from 'fontkit'
import { type Pt, type Subpath, lineSeg, mapSubpath, quadSeg } from '../bezier/cubic'

/** A line of text as outlines, in ems: x runs right from 0, y runs down, the baseline is at y = 0. */
export interface TextRun {
  subpaths: Subpath[]
  /** how far the line moves the pen, in ems */
  advance: number
}

/** One shape of a line of text, in ems, drawn from its own origin on the baseline. */
export interface TextGlyph {
  subpaths: Subpath[]
  /** where its origin sits along the line */
  x: number
  /** how far it moves the pen */
  advance: number
}

export interface TextFont {
  family: string
  /** such as Regular, Bold or Italic */
  style: string
  fullName: string
  postscriptName: string | null
  /** height of a capital letter, as a fraction of the em */
  capHeight: number
  run(text: string): TextRun
  /** the same line shape by shape, for text that does not run straight */
  glyphs(text: string): TextGlyph[]
  /** the characters of a text that the font has no shape for */
  missing(text: string): string[]
  /** the file it was opened from, so that a background worker can open the same font */
  source: FontSource
}

/** What a font is opened from: the bytes of its file, and which font of the file. */
export interface FontSource {
  bytes: Uint8Array
  pick: FontPick
}

function isCollection(f: Font | FontCollection): f is FontCollection {
  return Array.isArray((f as FontCollection).fonts)
}

function capHeightOf(font: Font): number {
  if (font.capHeight > 0) return font.capHeight / font.unitsPerEm
  // older fonts do not say: measure a flat-topped capital
  if (font.hasGlyphForCodePoint(0x48)) {
    const top = font.glyphForCodePoint(0x48).bbox.maxY
    if (top > 0 && Number.isFinite(top)) return top / font.unitsPerEm
  }
  return 0.7
}

/** Characters that draw nothing and need no shape. */
function isBlank(ch: string): boolean {
  return /^[\s\u200b-\u200f\ufeff]$/u.test(ch)
}

/** Which font of a file is wanted, for files that hold more than one. */
export interface FontPick {
  /** picks one font out of a collection (.ttc) */
  postscriptName?: string | null
  /** picks a named style of a variable font, such as Light or Bold */
  style?: string | null
}

/**
 * Open a .ttf, .otf, .woff or .woff2 file, or one font out of a collection
 * (.ttc). Throws a readable message when the file is not a font.
 */
export function openFont(bytes: Uint8Array, pick: FontPick = {}): TextFont {
  let font: Font | null = null
  try {
    const opened = create(bytes)
    if (opened && isCollection(opened)) font = (pick.postscriptName ? opened.getFont(pick.postscriptName) : null) ?? opened.fonts[0] ?? null
    else font = opened
  } catch {
    font = null
  }
  if (!font || !(font.unitsPerEm > 0)) throw new Error('That file could not be read as a font. Use a .ttf or .otf file.')
  // A variable font holds a whole family; without a style that it names, its default one is used.
  let variation: string | null = null
  if (pick.style && font.namedVariations && Object.hasOwn(font.namedVariations, pick.style) && font.getVariation) {
    try {
      const styled = font.getVariation(pick.style)
      if (styled) {
        font = styled
        variation = pick.style
      }
    } catch {
      // keep the default style
    }
  }
  const face = font
  const k = 1 / face.unitsPerEm
  const family = face.familyName ?? face.fullName ?? 'Unnamed font'

  return {
    source: { bytes, pick },
    family,
    style: variation ?? face.subfamilyName ?? 'Regular',
    fullName: face.fullName ?? family,
    postscriptName: face.postscriptName,
    capHeight: capHeightOf(face),
    run(text) {
      const glyphs = this.glyphs(text)
      const last = glyphs[glyphs.length - 1]
      return {
        subpaths: glyphs.flatMap((g) => g.subpaths.map((sp) => mapSubpath(sp, (p) => ({ x: p.x + g.x, y: p.y })))),
        advance: last ? last.x + last.advance : 0
      }
    },
    glyphs(text) {
      const clean = text.replace(/[\u0000-\u001f\u007f]/g, ' ')
      const laid = face.layout(clean)
      const out: TextGlyph[] = []
      let pen = 0
      laid.glyphs.forEach((glyph, i) => {
        const pos = laid.positions[i]
        const at = (x: number, y: number): Pt => ({ x: x * k, y: -(pos.yOffset + y) * k })
        const subpaths: Subpath[] = []
        let current: Subpath | null = null
        let cur: Pt = { x: 0, y: 0 }
        for (const c of glyph.path.commands) {
          const a = c.args
          if (c.command === 'moveTo') {
            cur = at(a[0], a[1])
            current = { start: cur, segs: [], closed: true }
            subpaths.push(current)
          } else if (!current) {
            continue
          } else if (c.command === 'lineTo') {
            const p = at(a[0], a[1])
            current.segs.push(lineSeg(cur, p))
            cur = p
          } else if (c.command === 'quadraticCurveTo') {
            const p = at(a[2], a[3])
            current.segs.push(quadSeg(cur, at(a[0], a[1]), p))
            cur = p
          } else if (c.command === 'bezierCurveTo') {
            const p = at(a[4], a[5])
            current.segs.push({ c1: at(a[0], a[1]), c2: at(a[2], a[3]), p })
            cur = p
          } else {
            current = null
          }
        }
        out.push({ subpaths: subpaths.filter((sp) => sp.segs.length > 0), x: (pen + pos.xOffset) * k, advance: pos.xAdvance * k })
        pen += pos.xAdvance
      })
      return out
    },
    missing(text) {
      const out: string[] = []
      for (const ch of text) {
        if (isBlank(ch) || out.includes(ch)) continue
        const cp = ch.codePointAt(0)
        if (cp !== undefined && !face.hasGlyphForCodePoint(cp)) out.push(ch)
      }
      return out
    }
  }
}
