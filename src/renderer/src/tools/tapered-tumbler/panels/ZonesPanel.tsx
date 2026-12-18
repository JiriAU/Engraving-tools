import { Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { MAX_ZONES, ZONE_KINDS, type Zone, zoneName, zoneSpan } from '../../../core/geometry/zones'
import { Button, Field, NumberInput, TextInput, Toggle } from '../../../ui/controls'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { useUnits } from '../units'
import { Lead } from './shared'

/** Where a zone is, in a few words, for the line under its name. */
function place(at: number): string {
  const a = Math.abs(at)
  if (a < 0.5) return 'at the front'
  if (a > 179.5) return 'at the back'
  return `${Math.round(a)}° to the ${at > 0 ? 'right' : 'left'} of the front`
}

/**
 * The parts of the tumbler that artwork must stay out of. They belong to the tumbler:
 * saving it as a preset saves them too, and so does the project.
 */
export function ZonesPanel(): ReactNode {
  const zones = useSettings((s) => s.profile.zones)
  const patchProfile = useSettings((s) => s.patchProfile)
  const { layout, zoneHits } = usePipeline()
  const u = useUnits()
  const set = (i: number, change: Partial<Zone>): void => patchProfile({ zones: zones.map((z, j) => (j === i ? { ...z, ...change } : z)) })
  const add = (kind: (typeof ZONE_KINDS)[number]): void => {
    const length = layout?.profile.length
    // a seam runs the whole way down this tumbler
    const zone = kind.value === 'seam' && length ? { ...kind.zone, height: Math.round(length) } : { ...kind.zone }
    patchProfile({ zones: [...zones, zone] })
  }

  return (
    <>
      <Lead>
        Parts of the tumbler the artwork must stay out of: a handle, a maker's logo plate, a weld seam. A pattern leaves its shapes
        out of them. A logo or a wrap gets a warning when it runs into one.
      </Lead>

      {zones.map((zone, i) => {
        const label = zoneName(zone, i)
        const offTumbler = layout ? zoneSpan(layout.profile, zone) === null : false
        return (
          <div key={i} data-zone-card={label} className="flex flex-col gap-2.5 border-t border-line pt-3">
            <div className="flex items-center gap-1.5">
              <TextInput ariaLabel={`Zone ${i + 1} name`} placeholder={`Zone ${i + 1}`} value={zone.name} onChange={(name) => set(i, { name })} />
              <button
                type="button"
                title={`Remove ${label}`}
                aria-label={`Remove ${label}`}
                onClick={() => patchProfile({ zones: zones.filter((_, j) => j !== i) })}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-faint hover:bg-raised hover:text-text"
              >
                <Trash2 size={13} />
              </button>
            </div>
            <Field label="Middle, from the front" hint={`Now ${place(zone.at)}. To the right is positive; 180° is the back.`}>
              <NumberInput ariaLabel={`${label}: middle, degrees from the front`} value={zone.at} onChange={(at) => set(i, { at })} unit="°" decimals={0} step={5} min={-180} max={180} />
            </Field>
            <Field label="Width" hint="Measured around the tumbler.">
              <NumberInput ariaLabel={`${label}: width`} value={zone.width} onChange={(width) => set(i, { width })} factor={u.factor} unit={u.unit} decimals={u.decimals} step={u.step} min={0.5} />
            </Field>
            <Field label="Starts below the rim">
              <NumberInput ariaLabel={`${label}: distance from the rim`} value={zone.top} onChange={(top) => set(i, { top })} factor={u.factor} unit={u.unit} decimals={u.decimals} step={u.step} min={0} />
            </Field>
            <Field label="Runs down for">
              <NumberInput ariaLabel={`${label}: height`} value={zone.height} onChange={(height) => set(i, { height })} factor={u.factor} unit={u.unit} decimals={u.decimals} step={u.step} min={0.5} />
            </Field>
            <Toggle checked={zone.turn > 0} onChange={(on) => set(i, { turn: on ? 270 : 0 })} label="It sticks out and limits the turn" />
            {zone.turn > 0 && (
              <Field label="The tumbler can turn" hint="How far the rotary can turn the tumbler before this is in the way. A design that needs more gets a warning.">
                <NumberInput ariaLabel={`${label}: turn it allows`} value={zone.turn} onChange={(turn) => set(i, { turn })} unit="°" decimals={0} step={5} min={10} max={360} />
              </Field>
            )}
            {offTumbler && <p className="m-0 text-[12px] leading-snug text-faint">This zone is not on the tumbler, so it does nothing.</p>}
            {zoneHits[i] && (
              <p className="m-0 text-[12px] leading-snug text-bad" role="status">
                The artwork runs into this zone.
              </p>
            )}
          </div>
        )
      })}

      {zones.length < MAX_ZONES && (
        <div className={`flex flex-wrap items-center gap-1.5 ${zones.length > 0 ? 'border-t border-line pt-3' : ''}`}>
          {ZONE_KINDS.map((kind) => (
            <Button key={kind.value} small onClick={() => add(kind)}>
              <Plus size={13} /> {kind.label}
            </Button>
          ))}
        </div>
      )}
      {zones.length > 0 && layout && layout.turnNeeded > 0 && (
        <p className="m-0 text-[12px] leading-snug text-faint">This design needs the tumbler to turn {Math.round(layout.turnNeeded)}°.</p>
      )}
      <p className="m-0 text-[12px] leading-snug text-faint">
        Zones are marked in red in both previews. They are saved with the project, and with the tumbler when you save it as a preset.
      </p>
    </>
  )
}
