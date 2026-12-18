import { Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MandalaRing, MotifShape } from '../../core/genart/mandala'
import { Button, Field, NumberInput, Select, Toggle } from '../../ui/controls'

const SHAPES: { value: MotifShape; label: string }[] = [
  { value: 'petal', label: 'Petal' },
  { value: 'leaf', label: 'Leaf' },
  { value: 'drop', label: 'Drop' },
  { value: 'dot', label: 'Dot' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'circle', label: 'Circle' },
  { value: 'own', label: 'My motif' }
]

/** The most rings a mandala is given. */
export const MOST_RINGS = 8

const percent = (value: number, set: (v: number) => void, label: string, min: number, max: number): ReactNode => (
  <NumberInput ariaLabel={label} value={value * 100} onChange={(v) => set(Math.min(max, Math.max(min, v)) / 100)} min={min} max={max} step={1} decimals={0} unit="%" width={74} />
)

/** The rings of a mandala, from the middle out, each with its own shape, count and place. */
export function RingList(props: { rings: MandalaRing[]; onChange: (rings: MandalaRing[]) => void }): ReactNode {
  const { rings, onChange } = props
  const change = (i: number, p: Partial<MandalaRing>): void => onChange(rings.map((r, j) => (j === i ? { ...r, ...p } : r)))
  const add = (): void => {
    const last = rings[rings.length - 1]
    const at = last ? Math.min(0.9, last.at + last.length * 0.8) : 0.2
    onChange([...rings, { shape: 'petal', count: last?.count ?? 12, at, length: Math.min(0.25, 1 - at), width: 0.4, turn: last && last.turn === 0 ? 0.5 : 0, tilt: 0, mirror: false }])
  }
  return (
    <div className="flex flex-col gap-2">
      {rings.map((ring, i) => {
        const circle = ring.shape === 'circle'
        return (
          <div key={i} data-mandala-ring className="flex flex-col gap-1.5 rounded-md border border-line bg-raised p-2">
            <div className="flex items-center gap-2">
              <span className="text-[12px] text-muted">Ring {i + 1}</span>
              <span className="flex-1" />
              <Select ariaLabel={`Ring ${i + 1} shape`} width={120} value={ring.shape} onChange={(shape) => change(i, { shape })} options={SHAPES} />
              <button type="button" title="Take this ring away" aria-label={`Take ring ${i + 1} away`} className="cursor-pointer border-0 bg-transparent p-1 text-faint hover:text-bad" onClick={() => onChange(rings.filter((_, j) => j !== i))}>
                <Trash2 size={14} />
              </button>
            </div>
            {!circle && (
              <Field label="Copies">
                <NumberInput ariaLabel={`Ring ${i + 1} copies`} value={ring.count} onChange={(count) => change(i, { count: Math.max(1, Math.min(200, Math.round(count))) })} min={1} max={200} step={1} decimals={0} width={74} />
              </Field>
            )}
            <Field label="From the middle" hint={i === 0 ? 'Where it starts, and how long it is, as shares of the way out.' : undefined}>
              {percent(ring.at, (at) => change(i, { at }), `Ring ${i + 1} from the middle`, 0, 100)}
            </Field>
            <Field label={circle ? 'Thickness' : 'Length'}>{percent(ring.length, (length) => change(i, { length }), `Ring ${i + 1} length`, 1, 100)}</Field>
            {!circle && (
              <>
                <Field label="Width" hint={ring.shape === 'own' && i === rings.findIndex((r) => r.shape === 'own') ? '100 % keeps a motif of your own as drawn.' : undefined}>
                  {percent(ring.width, (width) => change(i, { width }), `Ring ${i + 1} width`, 2, 300)}
                </Field>
                <Field label="Lean">
                  <NumberInput ariaLabel={`Ring ${i + 1} lean`} value={ring.tilt} onChange={(tilt) => change(i, { tilt: Math.max(-90, Math.min(90, tilt)) })} min={-90} max={90} step={5} decimals={0} unit="°" width={74} />
                </Field>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <Toggle checked={ring.turn !== 0} onChange={(on) => change(i, { turn: on ? 0.5 : 0 })} label="Between" />
                  <Toggle checked={ring.mirror} onChange={(mirror) => change(i, { mirror })} label="Mirrored pairs" />
                </div>
              </>
            )}
          </div>
        )
      })}
      <Button small onClick={add} disabled={rings.length >= MOST_RINGS}>
        <Plus size={13} /> Add a ring
      </Button>
    </div>
  )
}
