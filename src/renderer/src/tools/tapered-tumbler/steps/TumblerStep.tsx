import { Plus, Save, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, TextInput } from '../../../ui/controls'
import { usePipeline } from '../pipeline'
import { usePresets } from '../presets'
import { useSettings } from '../store'
import { degrees, useUnits } from '../units'
import { Lead } from './shared'

function Presets(): ReactNode {
  const { presets, load, save, remove } = usePresets()
  const profile = useSettings((s) => s.profile)
  const patchProfile = useSettings((s) => s.patchProfile)
  const [selected, setSelected] = useState('')
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')

  useEffect(() => {
    void load()
  }, [load])

  const current = presets.find((p) => p.id === selected)

  const commit = (): void => {
    if (!name.trim()) return
    void save(name, profile)
    setNaming(false)
    setName('')
  }

  if (naming) {
    return (
      <div className="flex items-center gap-1.5">
        <TextInput ariaLabel="Preset name" placeholder="Name, e.g. 20 oz skinny" value={name} onChange={setName} onEnter={commit} />
        <Button small variant="primary" onClick={commit} disabled={!name.trim()}>
          Save
        </Button>
        <Button small variant="ghost" onClick={() => setNaming(false)}>
          Cancel
        </Button>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-1.5">
      <Select
        ariaLabel="Saved tumblers"
        width="100%"
        value={selected}
        onChange={(id) => {
          setSelected(id)
          const p = presets.find((x) => x.id === id)
          if (p) patchProfile({ ...p.profile, rows: p.profile.rows.map((r) => ({ ...r })) })
        }}
        options={[
          { value: '', label: presets.length > 0 ? 'Saved tumblers…' : 'No saved tumblers yet' },
          ...presets.map((p) => ({ value: p.id, label: p.name }))
        ]}
      />
      <Button
        small
        title="Save these dimensions as a preset"
        onClick={() => {
          setName(current?.name ?? '')
          setNaming(true)
        }}
      >
        <Save size={13} />
      </Button>
      <Button
        small
        variant="ghost"
        title="Delete the selected preset"
        disabled={!current}
        onClick={() => {
          if (current) void remove(current.id)
          setSelected('')
        }}
      >
        <Trash2 size={13} />
      </Button>
    </div>
  )
}

export function TumblerStep(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const { layout, error, errorStep } = usePipeline()
  const p = s.profile
  const circ = s.measure === 'circumference'
  const dFactor = u.factor * (circ ? Math.PI : 1)
  const dLabel = circ ? 'circumference' : 'diameter'

  const setRow = (i: number, patch: Partial<{ dist: number; d: number }>): void => {
    s.patchProfile({ rows: p.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  }

  return (
    <>
      <Lead>
        Enter the shape of the tumbler. Measure across with calipers, or switch to circumference and use a tape. Pick a
        saved tumbler to fill everything in.
      </Lead>
      <Presets />

      <Segmented
        full
        ariaLabel="Shape"
        value={p.mode}
        onChange={(mode) => s.patchProfile({ mode })}
        options={[
          { value: 'cone', label: 'Single taper' },
          { value: 'sections', label: 'Sections', title: 'For example a straight body with a tapered base' }
        ]}
      />
      <Field label="Sizes given as">
        <Segmented
          ariaLabel="Sizes given as"
          value={s.measure}
          onChange={(measure) => s.patch({ measure })}
          options={[
            { value: 'diameter', label: 'Diameter', title: 'Measured across, with calipers' },
            { value: 'circumference', label: 'Circumference', title: 'Measured around the tumbler, with a tape' }
          ]}
        />
      </Field>

      {p.mode === 'cone' ? (
        <>
          <Field label={`Rim ${dLabel}`}>
            <NumberInput value={p.rimD} onChange={(rimD) => s.patchProfile({ rimD })} factor={dFactor} unit={u.unit} decimals={u.decimals} step={u.step} min={1} />
          </Field>
          <Field label={`Base ${dLabel}`}>
            <NumberInput value={p.baseD} onChange={(baseD) => s.patchProfile({ baseD })} factor={dFactor} unit={u.unit} decimals={u.decimals} step={u.step} min={1} />
          </Field>
          <Field label="Height">
            <NumberInput value={p.height} onChange={(height) => s.patchProfile({ height })} factor={u.factor} unit={u.unit} decimals={u.decimals} step={u.step} min={1} />
          </Field>
          <Field label="Height measured">
            <Segmented
              ariaLabel="Height measured"
              value={p.heightKind}
              onChange={(heightKind) => s.patchProfile({ heightKind })}
              options={[
                { value: 'vertical', label: 'Vertically', title: 'Straight up, as with calipers or standing on a table' },
                { value: 'slant', label: 'Along surface', title: 'With a tape laid on the side of the tumbler' }
              ]}
            />
          </Field>
        </>
      ) : (
        <>
          <div className="grid grid-cols-[1fr_1fr_24px] items-center gap-x-2 gap-y-1.5">
            <span className="text-[12px] text-faint">From rim</span>
            <span className="text-[12px] text-faint capitalize">{dLabel}</span>
            <span />
            {p.rows.map((row, i) => (
              <div key={i} className="contents">
                <NumberInput ariaLabel={`Row ${i + 1} distance from rim`} width={120} value={row.dist} onChange={(dist) => setRow(i, { dist })} factor={u.factor} unit={u.unit} decimals={u.decimals} step={u.step} min={0} />
                <NumberInput ariaLabel={`Row ${i + 1} ${dLabel}`} width={120} value={row.d} onChange={(d) => setRow(i, { d })} factor={dFactor} unit={u.unit} decimals={u.decimals} step={u.step} min={1} />
                <button
                  type="button"
                  title="Remove this row"
                  disabled={p.rows.length <= 2}
                  onClick={() => s.patchProfile({ rows: p.rows.filter((_, j) => j !== i) })}
                  className="flex h-6 w-6 items-center justify-center rounded text-faint hover:bg-raised hover:text-text disabled:opacity-30"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            <Button
              small
              onClick={() => {
                const last = p.rows[p.rows.length - 1]
                s.patchProfile({ rows: [...p.rows, { dist: last.dist + 20, d: last.d }] })
              }}
            >
              <Plus size={13} /> Add row
            </Button>
            <Segmented
              ariaLabel="Distances measured"
              value={p.rowsKind}
              onChange={(rowsKind) => s.patchProfile({ rowsKind })}
              options={[
                { value: 'vertical', label: 'Vertically' },
                { value: 'slant', label: 'Along surface' }
              ]}
            />
          </div>
          <p className="m-0 text-[12px] text-faint">One row at the rim, one at every change of shape, one at the base.</p>
        </>
      )}

      {error && errorStep === 'tumbler' && <Note tone="bad">{error}</Note>}

      {layout && (
        <div className="mt-1 flex flex-col gap-1 border-t border-line pt-2.5">
          <Readout label="Length along surface" value={u.fmt(layout.profile.length)} />
          {layout.profile.sections.map((sec) => (
            <Readout
              key={sec.index}
              label={layout.profile.sections.length > 1 ? `Section ${sec.index + 1} taper` : 'Taper (half-angle)'}
              value={Math.abs(sec.beta) < 1e-6 ? 'straight' : degrees(Math.abs(sec.beta))}
            />
          ))}
        </div>
      )}
    </>
  )
}
