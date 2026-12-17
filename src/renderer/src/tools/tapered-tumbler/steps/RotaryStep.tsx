import { type ReactNode, useState } from 'react'
import { dRefFromClosure } from '../../../core/geometry/machine'
import { diameterAt } from '../../../core/geometry/profile'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, Stat } from '../../../ui/controls'
import { exportCalibrationLine } from '../exports'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { degrees, useUnits } from '../units'
import { LayoutWarnings, Lead } from './shared'

function Calibration(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const { layout } = usePipeline()
  const [open, setOpen] = useState(false)
  const [lineAt, setLineAt] = useState(30)
  const [gap, setGap] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  if (!layout) return null

  // A line a little shorter than one turn, so its two ends leave a gap that can be measured.
  const length = Math.max(10, Math.floor((Math.PI * layout.dRef * 0.9) / 10) * 10)
  const dThere = diameterAt(layout.profile, Math.min(Math.max(lineAt, 0), layout.profile.length))
  const result = dRefFromClosure(length, dThere, gap)
  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }

  if (!open) {
    return (
      <Button small onClick={() => setOpen(true)}>
        Measure it with a test line…
      </Button>
    )
  }
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-raised p-2.5">
      <p className="m-0 text-[12px] leading-snug text-muted">
        1. Save the line and engrave it around the tumbler with the current settings. 2. Measure the gap left between
        its two ends, and how far from the rim the line is.
      </p>
      <Button
        small
        onClick={() => {
          void exportCalibrationLine(length, s).then((name) => setMessage(name ? `Saved ${name}` : null))
        }}
      >
        Save {u.fmt(length, u.unit === 'in' ? 2 : 0)} test line
      </Button>
      <Field label="Line is from rim">
        <NumberInput value={lineAt} onChange={setLineAt} min={0} {...num} />
      </Field>
      <Field label="Gap between ends" hint="Use a negative number if the ends overlap.">
        <NumberInput value={gap} onChange={setGap} {...num} />
      </Field>
      <Readout label="Effective diameter" value={Number.isFinite(result) && result > 0 ? u.fmt(result, 2) : '–'} strong />
      <div className="flex gap-1.5">
        <Button
          small
          variant="primary"
          disabled={!(result > 0) || !Number.isFinite(result)}
          onClick={() => {
            s.patchMachine({ dRefMode: 'custom', dRefCustom: +result.toFixed(3) })
            setOpen(false)
          }}
        >
          Use this diameter
        </Button>
        <Button small variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
      {message && <p className="m-0 text-[12px] text-good">{message}</p>}
    </div>
  )
}

export function RotaryStep(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const { layout } = usePipeline()
  const m = s.machine
  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const lift = layout ? s.shimSpan * Math.sin(layout.tilt) : 0

  return (
    <>
      <Lead>Tell the app how the tumbler sits in the machine. These settings change the file, so set them before saving it.</Lead>
      <Segmented
        full
        ariaLabel="Rotary type"
        value={s.rotary}
        onChange={s.setRotary}
        options={[
          { value: 'chuck', label: 'Chuck' },
          { value: 'roller', label: 'Roller' }
        ]}
      />

      {s.rotary === 'chuck' ? (
        <>
          <Field
            label="Diameter in software"
            hint="The diameter (or perimeter) you type into xTool Studio. Any choice works as long as it matches what you type."
          >
            <Select
              ariaLabel="Diameter in software"
              value={m.dRefMode === 'at' ? 'centre' : m.dRefMode}
              onChange={(dRefMode) => s.patchMachine({ dRefMode })}
              options={[
                { value: 'centre', label: 'At graphic centre' },
                { value: 'large', label: 'Largest diameter' },
                { value: 'small', label: 'Smallest diameter' },
                { value: 'custom', label: 'Custom' }
              ]}
            />
          </Field>
          {m.dRefMode === 'custom' && (
            <Field label="Custom diameter">
              <NumberInput value={m.dRefCustom} onChange={(dRefCustom) => s.patchMachine({ dRefCustom })} min={1} {...num} />
            </Field>
          )}
        </>
      ) : (
        <>
          <Note>
            On rollers the tumbler turns at the speed of the place where it sits on the driven wheels. A tapered tumbler
            also slips a little, so measure it once with a test line for the best result.
          </Note>
          <Field label="Diameter from">
            <Select
              ariaLabel="Diameter from"
              value={m.dRefMode === 'custom' ? 'custom' : 'at'}
              onChange={(dRefMode) => s.patchMachine({ dRefMode })}
              options={[
                { value: 'at', label: 'Where the wheels touch' },
                { value: 'custom', label: 'Measured value' }
              ]}
            />
          </Field>
          {m.dRefMode === 'custom' ? (
            <Field label="Effective diameter">
              <NumberInput value={m.dRefCustom} onChange={(dRefCustom) => s.patchMachine({ dRefCustom })} min={1} {...num} />
            </Field>
          ) : (
            <Field label="Wheels touch, from rim" hint="Measured along the surface to the driven wheels.">
              <NumberInput value={m.dRefAt} onChange={(dRefAt) => s.patchMachine({ dRefAt })} min={0} {...num} />
            </Field>
          )}
          <Calibration />
        </>
      )}

      <Field
        label="Tilt"
        hint={
          m.tiltMode === 'auto'
            ? 'The tumbler is tilted so the engraved surface is level under the laser.'
            : m.tiltMode === 'none'
              ? 'The tumbler axis stays horizontal. The surface slopes, so focus changes along it.'
              : undefined
        }
      >
        <Segmented
          ariaLabel="Tilt"
          value={m.tiltMode}
          onChange={(tiltMode) => s.patchMachine({ tiltMode })}
          options={[
            { value: 'auto', label: 'Level it' },
            { value: 'none', label: 'None' },
            { value: 'custom', label: 'Custom' }
          ]}
        />
      </Field>
      {m.tiltMode === 'custom' && (
        <Field label="Tilt angle">
          <NumberInput value={m.tiltCustomDeg} onChange={(tiltCustomDeg) => s.patchMachine({ tiltCustomDeg })} unit="°" step={0.1} decimals={2} min={-45} max={45} />
        </Field>
      )}

      {layout && (
        <div className="mt-1 flex flex-col gap-1 border-t border-line pt-2.5">
          <Readout label="Tilt angle" value={degrees(layout.tilt)} title="Angle between the tumbler axis and horizontal. Positive lifts the base end." />
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Lift over a span of</span>
            <NumberInput ariaLabel="Support span" width={92} value={s.shimSpan} onChange={(shimSpan) => s.patch({ shimSpan })} min={1} {...num} />
          </div>
          <Readout label="Lift needed" value={u.fmt(Math.abs(lift), u.unit === 'in' ? 3 : 1)} title="How much higher one end of the span must sit to reach the tilt angle." />
          <Readout
            label="Focus variation"
            value={layout.focus.deviation < 0.005 ? 'none' : `± ${u.fmt(layout.focus.deviation, u.unit === 'in' ? 3 : 2)}`}
            title="How far the engraved surface moves above and below the focus height."
          />
          {layout.focus.deviation >= 0.05 && <Readout label="Focus at, from rim" value={u.fmt(layout.focus.focusS)} />}
        </div>
      )}
      <LayoutWarnings />

      {layout && (
        <Stat
          label={s.rotary === 'chuck' ? 'Type into xTool Studio' : 'Effective rotary diameter'}
          value={`⌀ ${u.fmt(layout.dRef, u.unit === 'in' ? 3 : 2)}`}
          sub={`Perimeter ${u.fmt(Math.PI * layout.dRef, u.unit === 'in' ? 3 : 2)}`}
        />
      )}
    </>
  )
}
