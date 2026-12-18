/**
 * Everything derived from the settings and the loaded artwork: the layout, the
 * artwork placed in the design rectangle, and the warped laser output. Computed
 * once here and shared with the panels and previews.
 */

import { type ReactNode, createContext, useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { type Layout, type LayoutInput, computeLayout } from '../../core/geometry/layout'
import { type PatternShape, shapeSize } from '../../core/geometry/pattern'
import { buildProfile } from '../../core/geometry/profile'
import { collectImages, placeDocument, replaceImages, warpGroup } from '../../core/svg/document'
import { type PendingImage, shapeStrip, warpPattern } from '../../core/svg/patternWarp'
import { orient } from '../../core/svg/serialize'
import { testMotif, testPattern } from '../../core/svg/template'
import type { Diagnostic, FlatDoc, FlatGroup, FlatImage } from '../../core/svg/types'
import { type LoadedArtwork, artworkAspect, artworkBoxFor, useArtwork } from './artwork'
import { warpImage } from './rasterClient'
import { type Settings, toLayoutInput, useSettings } from './store'

/** Resolution of warped images in the live preview. Exports use the chosen DPI. */
const PREVIEW_DPI = 96

export interface Pipeline {
  input: LayoutInput | null
  layout: Layout | null
  /** why there is no layout */
  error: string | null
  /** where the error has to be fixed: the tumbler's shape or the design */
  errorStep: 'tumbler' | 'design' | null
  /** the first loaded file: the artwork of a logo or a continuous wrap */
  artwork: LoadedArtwork | null
  /** every loaded file: the shapes of a pattern */
  items: LoadedArtwork[]
  /** true when no artwork is loaded and the built-in test grid or test shape is shown */
  usingTestPattern: boolean
  /** artwork in design millimetres; for a pattern, its shapes side by side */
  placed: FlatGroup | null
  /** the rectangle `placed` is drawn in */
  placedSize: { width: number; height: number } | null
  /** laser output in output space: warped paths plus warped preview images */
  warped: FlatGroup | null
  /** warped paths only, before images are added */
  warpedVectors: FlatGroup | null
  /** the images still to be warped, each with the map that applies to it */
  pending: PendingImage[]
  /** pattern: the drawing of each shape, in the order the copies refer to them */
  shapeDocs: FlatDoc[]
  segments: number
  rasterBusy: boolean
  diagnostics: Diagnostic[]
}

const EMPTY: Pipeline = {
  input: null,
  layout: null,
  error: null,
  errorStep: null,
  artwork: null,
  items: [],
  usingTestPattern: true,
  placed: null,
  placedSize: null,
  warped: null,
  warpedVectors: null,
  pending: [],
  shapeDocs: [],
  segments: 0,
  rasterBusy: false,
  diagnostics: []
}

const Context = createContext<Pipeline>(EMPTY)

export function usePipeline(): Pipeline {
  return useContext(Context)
}

/** The settings that change the geometry, so unrelated changes do not recompute it. */
function geometryKey(s: Settings): string {
  return JSON.stringify([s.profile, s.variant, s.logo, s.pattern, s.continuous, s.machine])
}

/** Proportions and size multiplier of every loaded shape, as the pattern layout needs them. */
function patternShapes(items: LoadedArtwork[], box: Settings['artworkBox']): PatternShape[] {
  return items.map((item) => ({ aspect: artworkAspect(item, box) ?? 1, scale: item.scale }))
}

/** The warnings of all shapes together, each kind once. */
function mergeDiagnostics(items: LoadedArtwork[]): Diagnostic[] {
  const byCode = new Map<string, Diagnostic>()
  for (const item of items) {
    for (const d of item.doc.diagnostics) {
      const seen = byCode.get(d.code)
      byCode.set(d.code, seen ? { ...seen, count: seen.count + d.count } : d)
    }
  }
  return [...byCode.values()]
}

export function PipelineProvider(props: { children: ReactNode }): ReactNode {
  const settings = useSettings()
  const items = useArtwork((s) => s.items)
  const artwork = items[0] ?? null
  const box = settings.artworkBox
  // One artwork made in the app, such as a QR code, is never stretched or cropped, whatever was last chosen for a file.
  const oneFit = artwork?.generated ? 'contain' : settings.artworkFit
  const oneBox = artworkBoxFor(artwork, box)
  const isPattern = settings.variant === 'pattern'
  // only a pattern's layout depends on what is loaded
  const shapesKey = isPattern ? JSON.stringify(patternShapes(items, box)) : ''
  const key = useDeferredValue(geometryKey(settings) + shapesKey)

  const base = useMemo(() => {
    // The shape is checked on its own first, so a mistake is reported where it was made.
    let errorStep: Pipeline['errorStep'] = 'tumbler'
    try {
      const s = useSettings.getState()
      const shapes = s.variant === 'pattern' ? patternShapes(useArtwork.getState().items, s.artworkBox) : []
      const input = toLayoutInput(s, shapes)
      buildProfile(input.profilePoints)
      errorStep = 'design'
      return { input, layout: computeLayout(input), error: null as string | null, errorStep: null }
    } catch (e) {
      return { input: null, layout: null, error: e instanceof Error ? e.message : String(e), errorStep }
    }
    // key stands for every setting read above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const vector = useMemo(() => {
    const layout = base.layout
    const input = base.input
    if (!layout || !input) return null
    if (layout.pattern) {
      const docs = items.length > 0 ? items.map((item) => item.doc) : [testMotif(layout.designW)]
      const shapes = input.pattern.shapes.length > 0 ? input.pattern.shapes : [{ aspect: 1, scale: 1 }]
      const strip = shapeStrip(
        docs,
        shapes.map((shape) => shapeSize(shape, input.pattern.size)),
        box
      )
      const warped = warpPattern(docs, layout, box)
      return {
        placed: strip.root,
        placedSize: { width: strip.width, height: strip.height },
        warped: warped.root,
        segments: warped.segments,
        pending: warped.images,
        shapeDocs: docs
      }
    }
    const doc = artwork ? artwork.doc : testPattern(layout.designW, layout.designH)
    const placed = placeDocument(doc, layout.designW, layout.designH, oneFit, oneBox)
    const warped = warpGroup(placed.root, layout)
    const pending: PendingImage[] = collectImages(warped.root).map((node) => ({ node, map: layout.map, spec: null }))
    return {
      placed: placed.root,
      placedSize: { width: layout.designW, height: layout.designH },
      warped: warped.root,
      segments: warped.segments,
      pending,
      shapeDocs: [] as FlatDoc[]
    }
  }, [base.layout, base.input, items, artwork, oneFit, oneBox, box])

  // Images are warped in a worker; the result arrives a moment after the paths.
  // Results are kept in drawing order. While a new set is being made the previous one stays on
  // screen, which is slightly out of date but does not flicker.
  const [raster, setRaster] = useState<(FlatImage | null)[] | null>(null)
  const [rasterBusy, setRasterBusy] = useState(false)
  const shownCount = useRef(0)
  shownCount.current = raster?.length ?? 0

  useEffect(() => {
    setRaster(null)
  }, [items])

  useEffect(() => {
    const layout = base.layout
    const input = base.input
    if (!vector || !layout || !input) return
    const pending = vector.pending
    if (pending.length === 0) {
      setRasterBusy(false)
      return
    }
    let cancelled = false
    setRasterBusy(true)
    const orientation = orient(layout.bounds, 'up', false)
    // wait briefly so dragging a slider does not queue a job for every step
    const timer = setTimeout(() => {
      void (async () => {
        const out = new Array<FlatImage | null>(pending.length).fill(null)
        // With nothing matching on screen yet, a pattern of many images fills in as they finish.
        const fillIn = shownCount.current !== pending.length
        let shownAt = performance.now()
        for (let i = 0; i < pending.length; i++) {
          if (cancelled) return
          try {
            out[i] = await warpImage(pending[i], input, layout.clip, orientation, PREVIEW_DPI, 1)
          } catch {
            out[i] = null
          }
          if (fillIn && i < pending.length - 1 && performance.now() - shownAt > 300) {
            if (cancelled) return
            shownAt = performance.now()
            setRaster(out.slice())
          }
        }
        if (cancelled) return
        setRaster(out)
        setRasterBusy(false)
      })()
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [vector, base.layout, base.input])

  const value = useMemo<Pipeline>(() => {
    if (!base.layout || !vector) {
      return { ...EMPTY, error: base.error, errorStep: base.errorStep, artwork, items, usingTestPattern: items.length === 0 }
    }
    const ready = new Map<FlatImage, FlatImage | null>()
    if (raster && raster.length === vector.pending.length) vector.pending.forEach((p, i) => ready.set(p.node, raster[i]))
    const warped = replaceImages(vector.warped, (img) => ready.get(img) ?? null)
    return {
      input: base.input,
      layout: base.layout,
      error: null,
      errorStep: null,
      artwork,
      items,
      usingTestPattern: items.length === 0,
      placed: vector.placed,
      placedSize: vector.placedSize,
      warped,
      warpedVectors: vector.warped,
      pending: vector.pending,
      shapeDocs: vector.shapeDocs,
      segments: vector.segments,
      rasterBusy,
      diagnostics: base.layout.pattern ? mergeDiagnostics(items) : (artwork?.doc.diagnostics ?? [])
    }
  }, [base, vector, raster, rasterBusy, artwork, items])

  return <Context.Provider value={value}>{props.children}</Context.Provider>
}
