/**
 * Controls for the settings that stay the same from one project to the next:
 * how sizes are shown, and how the laser is set up. Each is used in the
 * Settings window and, where it is needed while working, in a panel as well.
 */

import type { ReactNode } from 'react'
import { Field, NumberInput, Segmented, Select, Toggle } from '../../../ui/controls'
import { useSettings } from '../store'
import { useUnits } from '../units'

export function UnitsField(): ReactNode {
  const units = useSettings((s) => s.units)
  const patch = useSettings((s) => s.patch)
  return (
    <Field label="Units">
      <Segmented
        ariaLabel="Units"
        value={units}
        onChange={(u) => patch({ units: u })}
        options={[
          { value: 'mm', label: 'Millimetres' },
          { value: 'in', label: 'Inches' }
        ]}
      />
    </Field>
  )
}

/** Whether the tumbler is measured across or around. */
export function MeasureField(): ReactNode {
  const measure = useSettings((s) => s.measure)
  const patch = useSettings((s) => s.patch)
  return (
    <Field label="Sizes given as">
      <Segmented
        ariaLabel="Sizes given as"
        value={measure}
        onChange={(m) => patch({ measure: m })}
        options={[
          { value: 'diameter', label: 'Diameter', title: 'Measured across, with calipers' },
          { value: 'circumference', label: 'Circumference', title: 'Measured around the tumbler, with a tape' }
        ]}
      />
    </Field>
  )
}

/** Which program the template and the envelope frame are sized for. */
export function DrawingProgram(): ReactNode {
  const designDpi = useSettings((s) => s.output.designDpi)
  const patchOutput = useSettings((s) => s.patchOutput)
  return (
    <Field label="Drawing program" hint="Sets the scale of the design template and the envelope frame so they open at the right size.">
      <Segmented
        ariaLabel="Drawing program"
        value={String(designDpi) as '72' | '96'}
        onChange={(v) => patchOutput({ designDpi: v === '72' ? 72 : 96 })}
        options={[
          { value: '72', label: 'Illustrator' },
          { value: '96', label: 'Inkscape / other' }
        ]}
      />
    </Field>
  )
}

export function RimPoints(): ReactNode {
  const rim = useSettings((s) => s.output.rim)
  const patchOutput = useSettings((s) => s.patchOutput)
  return (
    <Field label="Rim points" hint="Which way the rim of the tumbler faces on the laser canvas. On the S1 the rotary lies along X, so the rim is left or right.">
      <Select
        ariaLabel="Rim points"
        width={120}
        value={rim}
        onChange={(r) => patchOutput({ rim: r })}
        options={[
          { value: 'left', label: 'Left' },
          { value: 'right', label: 'Right' },
          { value: 'up', label: 'Up' },
          { value: 'down', label: 'Down' }
        ]}
      />
    </Field>
  )
}

export function MirrorToggle(): ReactNode {
  const mirror = useSettings((s) => s.output.mirror)
  const patchOutput = useSettings((s) => s.patchOutput)
  return <Toggle checked={mirror} onChange={(m) => patchOutput({ mirror: m })} label="Mirror (if the engraving comes out reversed)" />
}

export function ImageResolution(): ReactNode {
  const pngDpi = useSettings((s) => s.output.pngDpi)
  const patchOutput = useSettings((s) => s.patchOutput)
  return (
    <Field label="Image resolution" hint="For images in the artwork and for PNG export. 254 DPI is 100 lines per cm.">
      <NumberInput value={pngDpi} onChange={(v) => patchOutput({ pngDpi: Math.round(v) })} unit="DPI" decimals={0} step={10} min={50} max={1200} />
    </Field>
  )
}

/** The width of the laser's spot: nothing narrower can be drawn. The artwork check measures against it. */
export function SmallestLine(): ReactNode {
  const minLine = useSettings((s) => s.output.minLine)
  const patchOutput = useSettings((s) => s.patchOutput)
  const u = useUnits()
  const inch = u.unit === 'in'
  return (
    <Field
      label="Smallest line the laser draws"
      hint="The width of the laser's spot. xTool gives 0.06 to 0.10 mm for the modules of the S1. The artwork check marks parts thinner than this."
    >
      <NumberInput
        ariaLabel="Smallest line the laser draws"
        value={minLine}
        onChange={(v) => patchOutput({ minLine: v })}
        min={0.01}
        max={2}
        factor={u.factor}
        unit={u.unit}
        decimals={inch ? 4 : 2}
        step={inch ? 0.0005 : 0.01}
      />
    </Field>
  )
}

/** The length the lift of a tilted tumbler is worked out over. */
export function SupportSpan(): ReactNode {
  const shimSpan = useSettings((s) => s.shimSpan)
  const patch = useSettings((s) => s.patch)
  const u = useUnits()
  return (
    <Field
      label="Rotary support span"
      hint="The distance between the point the rotary pivots on and the point you lift. The Rotary panel uses it to say how much lift a tilt needs."
    >
      <NumberInput ariaLabel="Rotary support span" value={shimSpan} onChange={(v) => patch({ shimSpan: v })} min={1} factor={u.factor} unit={u.unit} decimals={u.decimals} step={u.step} />
    </Field>
  )
}
