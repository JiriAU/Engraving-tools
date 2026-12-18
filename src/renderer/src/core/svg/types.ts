import type { Subpath } from '../bezier/cubic'
import type { Matrix } from './transform'

/** A parsed SVG element, detached from the DOM. */
export interface SvgNode {
  tag: string
  attrs: Record<string, string>
  children: SvgNode[]
  /** text directly inside the element (used for <style>) */
  text: string
}

export interface PathStyle {
  /** null means no fill */
  fill: string | null
  /** null means no stroke */
  stroke: string | null
  strokeWidth: number
  fillRule: 'nonzero' | 'evenodd'
  opacity: number
  /** other stroke attributes passed through unchanged */
  extra: Record<string, string>
}

export interface FlatPath {
  type: 'path'
  id?: string
  subpaths: Subpath[]
  style: PathStyle
}

export interface FlatImage {
  type: 'image'
  id?: string
  href: string
  /** maps the unit square (0..1, 0..1) onto the image's box */
  matrix: Matrix
  opacity: number
  /** the image is made of dots that must stay as they are: draw its pixels as squares, never smoothed */
  crisp?: boolean
}

export interface FlatGroup {
  type: 'group'
  id?: string
  label?: string
  children: FlatNode[]
}

export type FlatNode = FlatGroup | FlatPath | FlatImage

export interface Diagnostic {
  code: string
  message: string
  count: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface FlatDoc {
  /** the artboard (viewBox), in the same coordinates as the paths */
  artboard: Rect
  /** physical size declared by the file, if any */
  physicalMm: { width: number; height: number } | null
  root: FlatGroup
  diagnostics: Diagnostic[]
}
