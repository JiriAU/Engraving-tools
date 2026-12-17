import { Download } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'
import { boxIsEmpty } from '../../../core/bezier/cubic'
import { embraceTrapezoid } from '../../../core/geometry/embrace'
import type { Layout } from '../../../core/geometry/layout'
import { zAt } from '../../../core/geometry/profile'
import { contentBox } from '../../../core/svg/flatten'
import { orient } from '../../../core/svg/serialize'
import { envelopeFrame } from '../../../core/svg/template'
import { Button, Field, Note, NumberInput, Readout, Select, Toggle } from '../../../ui/controls'
import { exportFrame, exportPng, exportSvg } from '../exports'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { type UnitInfo, degrees, useUnits } from '../units'
import { Group, LayoutWarnings, Lead, SaveStatus, useSaver } from './shared'
import { DrawingProgram } from './TemplateStep'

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

export function ExportStep(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const pipeline = usePipeline()
  const saver = useSaver()
  const { layout, usingTestPattern, warped } = pipeline
  const isPattern = layout?.variant === 'pattern'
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
      <Lead>Save the distorted file, then open it in xTool Studio.</Lead>
      {usingTestPattern && (
        <Note>
          {isPattern
            ? 'No shapes are loaded, so the pattern is saved with the test shape.'
            : 'No artwork is loaded, so the test grid is saved.'}{' '}
          Engrave it once on a spare tumbler: it settles the rim direction and mirror setting, and its squares and
          circles show whether the correction is right.
        </Note>
      )}
      <LayoutWarnings />

      <Field label="Rim points" hint="Which way the rim of the tumbler faces on the laser canvas. On the S1 the rotary lies along X, so the rim is left or right.">
        <Select
          ariaLabel="Rim points"
          width={120}
          value={s.output.rim}
          onChange={(rim) => s.patchOutput({ rim })}
          options={[
            { value: 'left', label: 'Left' },
            { value: 'right', label: 'Right' },
            { value: 'up', label: 'Up' },
            { value: 'down', label: 'Down' }
          ]}
        />
      </Field>
      <Toggle checked={s.output.mirror} onChange={(mirror) => s.patchOutput({ mirror })} label="Mirror (if the engraving comes out reversed)" />
      <Field label="Image resolution" hint="For images in the artwork and for PNG export. 254 DPI is 100 lines per cm.">
        <NumberInput value={s.output.pngDpi} onChange={(pngDpi) => s.patchOutput({ pngDpi: Math.round(pngDpi) })} unit="DPI" decimals={0} step={10} min={50} max={1200} />
      </Field>

      <Button variant="primary" full disabled={disabled} onClick={() => saver.run('svg', () => exportSvg(pipeline, s))}>
        <Download size={14} /> {saver.busy === 'svg' ? 'Saving…' : 'Save distorted SVG'}
      </Button>
      <Button full disabled={disabled} onClick={() => saver.run('png', () => exportPng(pipeline, s))}>
        <Download size={14} /> {saver.busy === 'png' ? 'Saving…' : 'Save as PNG'}
      </Button>
      <SaveStatus status={saver.status} />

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
              title="Angle between the tumbler axis and horizontal. The lift for your rotary is in the Rotary step."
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
