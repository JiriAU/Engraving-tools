/**
 * Everything derived from the settings and the loaded artwork: the layout, the
 * artwork placed in the design rectangle, and the warped laser output. Computed
 * once here and shared with the panels and previews.
 */

import { type ReactNode, createContext, useContext, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { type Layout, type LayoutInput, computeLayout } from '../../core/geometry/layout'
import { buildProfile } from '../../core/geometry/profile'
import { collectImages, placeDocument, replaceImages, warpGroup } from '../../core/svg/document'
import { orient } from '../../core/svg/serialize'
import { testPattern } from '../../core/svg/template'
import type { Diagnostic, FlatGroup, FlatImage } from '../../core/svg/types'
import { type LoadedArtwork, useArtwork } from './artwork'
import { warpImage } from './rasterClient'
import { type Settings, toLayoutInput, useSettings } from './store'

/** Resolution of warped images in the live preview. Exports use the chosen DPI. */
const PREVIEW_DPI = 96

export interface Pipeline {
  input: LayoutInput | null
  layout: Layout | null
  /** why there is no layout */
  error: string | null
  /** which step the error has to be fixed in */
  errorStep: 'tumbler' | 'design' | null
  artwork: LoadedArtwork | null
  /** true when no artwork is loaded and the built-in test grid is shown */
  usingTestPattern: boolean
  /** artwork in design millimetres */
  placed: FlatGroup | null
  /** laser output in output space: warped paths plus warped preview images */
  warped: FlatGroup | null
  /** warped paths only, before images are added */
  warpedVectors: FlatGroup | null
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
  usingTestPattern: true,
  placed: null,
  warped: null,
  warpedVectors: null,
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
  return JSON.stringify([s.profile, s.variant, s.logo, s.wrap, s.continuous, s.machine])
}

export function PipelineProvider(props: { children: ReactNode }): ReactNode {
  const settings = useSettings()
  const artwork = useArtwork((s) => s.artwork)
  const key = useDeferredValue(geometryKey(settings))
  const fit = settings.artworkFit
  const box = settings.artworkBox

  const base = useMemo(() => {
    // The shape is checked on its own first, so a mistake is reported in the step it was made in.
    let errorStep: Pipeline['errorStep'] = 'tumbler'
    try {
      const input = toLayoutInput(useSettings.getState())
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
    if (!layout) return null
    const doc = artwork ? artwork.doc : testPattern(layout.designW, layout.designH)
    const placed = placeDocument(doc, layout.designW, layout.designH, fit, box)
    const warped = warpGroup(placed.root, layout)
    return { placed: placed.root, warped: warped.root, segments: warped.segments }
  }, [base.layout, artwork, fit, box])

  // Images are warped in a worker; the result arrives a moment after the paths.
  // Results are kept in drawing order. While a new set is being made the previous one stays on
  // screen, which is slightly out of date but does not flicker.
  const [raster, setRaster] = useState<(FlatImage | null)[] | null>(null)
  const [rasterBusy, setRasterBusy] = useState(false)

  useEffect(() => {
    setRaster(null)
  }, [artwork])

  useEffect(() => {
    const layout = base.layout
    const input = base.input
    if (!vector || !layout || !input) return
    const images = collectImages(vector.placed)
    if (images.length === 0) {
      setRasterBusy(false)
      return
    }
    let cancelled = false
    setRasterBusy(true)
    const orientation = orient(layout.bounds, 'up', false)
    // wait briefly so dragging a slider does not queue a job for every step
    const timer = setTimeout(() => {
      void (async () => {
        const out: (FlatImage | null)[] = []
        for (const img of images) {
          if (cancelled) return
          try {
            out.push(await warpImage(img, input, layout, orientation, PREVIEW_DPI, 1))
          } catch {
            out.push(null)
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
      return { ...EMPTY, error: base.error, errorStep: base.errorStep, artwork, usingTestPattern: !artwork }
    }
    const nodes = collectImages(vector.warped)
    const ready = new Map<FlatImage, FlatImage | null>()
    if (raster && raster.length === nodes.length) nodes.forEach((n, i) => ready.set(n, raster[i]))
    const warped = replaceImages(vector.warped, (img) => ready.get(img) ?? null)
    return {
      input: base.input,
      layout: base.layout,
      error: null,
      errorStep: null,
      artwork,
      usingTestPattern: !artwork,
      placed: vector.placed,
      warped,
      warpedVectors: vector.warped,
      segments: vector.segments,
      rasterBusy,
      diagnostics: artwork?.doc.diagnostics ?? []
    }
  }, [base, vector, raster, rasterBusy, artwork])

  return <Context.Provider value={value}>{props.children}</Context.Provider>
}
