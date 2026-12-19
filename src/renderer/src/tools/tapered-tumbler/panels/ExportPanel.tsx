import { Download } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { boxIsEmpty } from '../../../core/bezier/cubic'
import { embraceTrapezoid } from '../../../core/geometry/embrace'
import type { Layout } from '../../../core/geometry/layout'
import { zAt } from '../../../core/geometry/profile'
import { warningCount } from '../../../core/preflight/preflight'
import { DITHERS } from '../../../core/raster/dither'
import { contentBox } from '../../../core/svg/flatten'
import { orient } from '../../../core/svg/serialize'
import { envelopeFrame } from '../../../core/svg/template'
import { Button, Field, Note, NumberInput, Readout, Select } from '../../../ui/controls'
import { useApp } from '../../../app/appStore'
import { exportFrame, exportNames, exportPng, exportSvg } from '../exports'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { type UnitInfo, degrees, useUnits } from '../units'
import { DrawingProgram, ImageResolution, MirrorToggle, RimPoints } from './fields'
import { Group, LayoutWarnings, SaveStatus, useSaver } from './shared'
import { SizeSetPanel } from './SizeSetPanel'

/** Comparison with the Embrace Making trapezoid, for a logo on a single taper. */
function EmbraceComparison(props: { layout: Layout; u: UnitInfo }): ReactNode {
  const { layout, u } = props
  const profile = layout.profile
  if (layout.variant !== 'logo' || profile.sections.length !== 1 || Math.abs(profile.sections[0].k) < 1e-9) return null
  const rimIsLarge = profile.sections[0].k > 0
  const d1 = profile.dMax
  const d2 = profile.dMin
  const zTop = zAt(profile, Math.max(0, layout.sTop))
  const zBottom = zAt(profile, Math.min(profile.length, layout.sBottom))
  const y1 = rimIsLarge ? zTop : profile.height - zBottom
  const r = embraceTrapezoid(d1, d2, profile.height, y1, layout.designW, zBottom - zTop)
  // exact widths of the same two edges, for the same reference (the large diameter)
  const near = (layout.designW * d1) / (rimIsLarge ? layout.dTop : layout.dBottom)
  const far = (layout.designW * d1) / (rimIsLarge ? layout.dBottom : layout.dTop)
  const d = u.unit === 'in' ? 3 : 2
  return (
    <details className="text-[12px]">
      <summary className="cursor-pointer text-muted hover:text-text">Compare with the trapezoid method</summary>
      <div className="mt-2 flex flex-col gap-1">
        <p className="m-0 leading-snug text-faint">
          Edge widths for a rotary set to the largest diameter ({u.fmt(d1)}), as the Embrace Making calculator assumes.
        </p>
        <Readout label="Edge near large end: theirs" value={u.fmt(r.x1, d)} />
        <Readout label="Edge near large end: exact" value={u.fmt(near, d)} />
        <Readout label="Far edge: theirs" value={u.fmt(r.x2, d)} />
        <Readout label="Far edge: exact" value={u.fmt(far, d)} />
      </div>
    </details>
  )
}

/** A line that says the artwork check found something, and takes you to it. Saving is never held back. */
function CheckSummary(): ReactNode {
  const { check } = usePipeline()
  const open = useApp((s) => s.sections['tapered-tumbler.check'] ?? false)
  const setSection = useApp((s) => s.setSection)
  const warnings = warningCount(check)
  if (warnings === 0) return null
  return (
    <Note tone="warn">
      <span data-check-summary={warnings}>
        The artwork check found {warnings === 1 ? 'one thing' : `${warnings} things`} that will not engrave the way {warnings === 1 ? 'it looks' : 'they look'}.{' '}
      </span>
      {!open && (
        <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-inherit underline" onClick={() => setSection('tapered-tumbler.check', true)}>
          Show the check
        </button>
      )}
    </Note>
  )
}

const PHOTO_CHOICES = [{ value: 'none' as const, label: 'Greys, as they are' }, ...DITHERS.map((d) => ({ value: d.value, label: `Dots: ${d.label}` }))]

/**
 * How the photos in the artwork are saved. Shown only when there is one: dots
 * are made last, on the pixels of the saved file.
 */
function PhotoDots(): ReactNode {
  const dots = useSettings((s) => s.imageDots)
  const pngDpi = useSettings((s) => s.output.pngDpi)
  const patch = useSettings((s) => s.patchImageDots)
  const u = useUnits()
  const lines = +(pngDpi / 2.54).toFixed(1)
  return (
    <>
      <Field
        label="Photos"
        hint={
          dots.kind === 'none'
            ? 'A coating is burned away or left, with nothing in between. Choose dots for a photo on a coated tumbler.'
            : `The dots are made when the file is saved, one row of them for each engraved line. In xTool Studio, set ${lines} lines per cm and the bitmap mode Grayscale, so that it does not make dots of its own.`
        }
      >
        <Select ariaLabel="Photos" width={200} value={dots.kind} onChange={(kind) => patch({ kind })} options={PHOTO_CHOICES} />
      </Field>
      {dots.kind === 'halftone' && (
        <Field label="Halftone dots" hint="From the middle of one dot to the next.">
          <NumberInput ariaLabel="Halftone dot spacing" value={dots.spacing} onChange={(spacing) => patch({ spacing })} min={0.2} max={5} factor={u.factor} unit={u.unit} decimals={u.unit === 'in' ? 3 : 2} step={u.unit === 'in' ? 0.005 : 0.1} />
        </Field>
      )}
    </>
  )
}

export function ExportPanel(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const pipeline = usePipeline()
  const saver = useSaver()
  const { layout, usingTestPattern, warped, error, names } = pipeline
  const isPattern = layout?.variant === 'pattern'
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const shownName = names.on ? names.rows[names.shown]?.name : undefined
  // An envelope can only reproduce the level mapping, and only where each side is one smooth curve.
  // In a pattern every row would need its own.
  const hasFrame = layout ? !isPattern && layout.mapping === 'level' && envelopeFrame(layout.map) !== null : false
  // A laser program measures an SVG by what is drawn in it; a pattern rarely fills its file to the edges.
  const drawn = useMemo(() => {
    if (!layout || !isPattern || !warped) return null
    const box = contentBox(warped)
    if (boxIsEmpty(box)) return null
    return orient({ uMin: box.minX, uMax: box.maxX, vMin: box.minY, vMax: box.maxY }, s.output.rim, s.output.mirror)
  }, [layout, isPattern, warped, s.output.rim, s.output.mirror])
  const disabled = !layout || saver.busy !== null
  const d = u.unit === 'in' ? 3 : 1
  const fine = u.unit === 'in' ? 3 : 2

  return (
    <>
      {!layout && error && <Note tone="bad">Nothing to save yet. {error}</Note>}
      {layout && usingTestPattern && (
        <Note>
          {isPattern
            ? 'No shapes are loaded, so the pattern is saved with the test shape.'
            : 'No artwork is loaded, so the test grid is saved.'}{' '}
          Engrave it once on a spare tumbler: it settles the rim direction and mirror setting, and its squares and
          circles show whether the correction is right.
        </Note>
      )}
      <LayoutWarnings />
      <CheckSummary />

      <RimPoints />
      <MirrorToggle />
      <ImageResolution />
      {pipeline.pending.length > 0 && <PhotoDots />}

      {names.on && (
        <>
          <Button
            variant="primary"
            full
            disabled={disabled || !names.placed}
            onClick={() => {
              setProgress(null)
              saver.run('names', () => exportNames(pipeline, s, (done, total) => setProgress({ done, total })))
            }}
          >
            <Download size={14} />{' '}
            {saver.busy === 'names' ? (progress ? `Saving ${progress.done} of ${progress.total}…` : 'Choosing a folder…') : `Save a file for every name (${names.rows.length})`}
          </Button>
          <p className="m-0 text-[12px] leading-snug text-faint">
            You choose a folder, and each file is named after its name. Files of the same name already in the folder are
            replaced.
          </p>
          {!names.placed && <Note tone="warn">{names.fontError ?? names.error ?? 'Choose a font under Names first.'}</Note>}
        </>
      )}
      <Button variant={names.on ? undefined : 'primary'} full disabled={disabled} onClick={() => saver.run('svg', () => exportSvg(pipeline, s))}>
        <Download size={14} /> {saver.busy === 'svg' ? 'Saving…' : shownName ? `Save only “${shownName}”` : 'Save distorted SVG'}
      </Button>
      <Button full disabled={disabled} onClick={() => saver.run('png', () => exportPng(pipeline, s))}>
        <Download size={14} /> {saver.busy === 'png' ? 'Saving…' : shownName ? `Save “${shownName}” as PNG` : 'Save as PNG'}
      </Button>
      <SaveStatus status={saver.status} />

      <SizeSetPanel />

      {layout && (
        <Group title="At the laser">
          <div className="flex flex-col gap-1">
            <Readout
              label={s.rotary === 'chuck' ? 'Rotary diameter to type in' : 'Effective rotary diameter'}
              value={`⌀ ${u.fmt(layout.dRef, fine)}`}
              strong
            />
            <Readout label="or as perimeter" value={u.fmt(Math.PI * layout.dRef, fine)} />
            <Readout
              label="Tilt the tumbler"
              value={Math.abs(layout.tilt) < 1e-6 ? 'none' : degrees(Math.abs(layout.tilt))}
              title="Angle between the tumbler axis and horizontal. The lift for your rotary is under Rotary."
            />
            {layout.focus.deviation >= 0.05 && <Readout label="Focus at, from rim" value={u.fmt(layout.focus.focusS)} />}
            {drawn && <Readout label="SVG size after import" value={`${u.num(drawn.width, d)} × ${u.fmt(drawn.height, d)}`} strong />}
            <Readout
              label={isPattern ? 'PNG size after import' : 'Size after import'}
              value={(() => {
                const o = orient(layout.bounds, s.output.rim, s.output.mirror)
                return `${u.num(o.width, d)} × ${u.fmt(o.height, d)}`
              })()}
              strong
              title={
                !isPattern
                  ? undefined
                  : s.pattern.arc >= 360
                    ? 'The whole file: one turn of the tumbler by the height of the band.'
                    : 'The whole file: the part of the tumbler the pattern covers by the height of the band.'
              }
            />
          </div>
          <p className="m-0 text-[12px] leading-snug text-faint">
            Check the size after importing. If it differs, the import scale is wrong and the engraving will not fit.
          </p>
        </Group>
      )}

      <details className="mt-1.5 border-t border-line pt-3 text-[12px]">
        <summary className="cursor-pointer text-muted hover:text-text">Distort it in Illustrator instead</summary>
        <div className="mt-2.5 flex flex-col gap-2.5 text-[13px]">
          <p className="m-0 text-[12px] leading-snug text-faint">
            The envelope frame is the distorted outline of the artwork rectangle. Put it on top of your artwork and use
            Object &gt; Envelope Distort &gt; Make with Top Object.
          </p>
          <DrawingProgram />
          <Button full disabled={disabled || !hasFrame} onClick={() => saver.run('frame', () => exportFrame(pipeline, s))}>
            <Download size={14} /> {saver.busy === 'frame' ? 'Saving…' : 'Save envelope frame'}
          </Button>
          {layout && !hasFrame && (
            <p className="m-0 text-[12px] leading-snug text-faint">
              Only for a level logo on one section of the tumbler. Everything else is distorted by this app instead.
            </p>
          )}
          {layout && hasFrame && (
            <div className="flex flex-col gap-1">
              <Readout label="Frame width at top edge" value={u.fmt(layout.frameTopWidth, d)} />
              <Readout label="Frame width at bottom edge" value={u.fmt(layout.frameBottomWidth, d)} />
            </div>
          )}
          {layout && <EmbraceComparison layout={layout} u={u} />}
        </div>
      </details>
    </>
  )
}
