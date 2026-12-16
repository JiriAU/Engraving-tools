import type { ReactNode } from 'react'
import { embraceTrapezoid } from '../../../core/geometry/embrace'
import type { Layout } from '../../../core/geometry/layout'
import { zAt } from '../../../core/geometry/profile'
import { orient } from '../../../core/svg/serialize'
import { Readout, Section } from '../../../ui/controls'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { type UnitInfo, useUnits } from '../units'

function Big(props: { label: string; value: ReactNode; sub?: ReactNode }): ReactNode {
  return (
    <div className="rounded-md border border-line bg-raised px-3 py-2">
      <div className="text-[11px] tracking-wide text-muted uppercase">{props.label}</div>
      <div className="tabular text-[17px] leading-tight font-semibold text-text">{props.value}</div>
      {props.sub && <div className="tabular mt-0.5 text-[12px] text-faint">{props.sub}</div>}
    </div>
  )
}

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

export function ResultsPanel(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const { layout } = usePipeline()
  if (!layout) return null
  const o = orient(layout.bounds, s.output.rim, s.output.mirror)
  const d = u.unit === 'in' ? 3 : 1
  const turn = Math.PI * layout.dRef

  return (
    <Section title="Results">
      <Big
        label={s.variant === 'logo' ? 'Artwork size' : 'Design your artwork at'}
        value={`${u.num(layout.designW, d)} × ${u.fmt(layout.designH, d)}`}
        sub={s.variant === 'logo' ? 'Width × height on the tumbler' : 'Width × height of the flat artwork'}
      />
      <Big
        label={s.rotary === 'chuck' ? 'Type into xTool Studio' : 'Effective rotary diameter'}
        value={`⌀ ${u.fmt(layout.dRef, u.unit === 'in' ? 3 : 2)}`}
        sub={`Perimeter ${u.fmt(turn, u.unit === 'in' ? 3 : 2)}`}
      />
      <Big
        label="Laser file size"
        value={`${u.num(o.width, d)} × ${u.fmt(o.height, d)}`}
        sub="Check this after importing. If it differs, the import scale is wrong."
      />

      <div className="flex flex-col gap-1">
        <Readout label="Output width at top edge" value={u.fmt(layout.frameTopWidth, d)} />
        <Readout label="Output width at bottom edge" value={u.fmt(layout.frameBottomWidth, d)} />
        <Readout label="Diameter at top edge" value={u.fmt(layout.dTop, d)} />
        <Readout label="Diameter at bottom edge" value={u.fmt(layout.dBottom, d)} />
        {s.variant === 'continuous' && (
          <Readout
            label="Engraved size vs drawn"
            value={`${(layout.sizeMin * 100).toFixed(0)}% – ${(layout.sizeMax * 100).toFixed(0)}%`}
          />
        )}
        {s.variant === 'wrap' && (
          <Readout
            label="Cut off or left open at seam"
            value={u.fmt(Math.PI * Math.abs(layout.dTop - layout.dBottom), d)}
            title="Difference between the circumference at the top and bottom of the band."
          />
        )}
      </div>

      <EmbraceComparison layout={layout} u={u} />
    </Section>
  )
}
