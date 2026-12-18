import { Dices, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { useAppUnits } from '../../app/units'
import { LINE_ART_DEFAULTS, LINE_ART_USES, type LineArt, type LineArtStyle, MAX_MARKS, SAFELY } from '../../core/lineart'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, SliderNumber, Toggle } from '../../ui/controls'
import { usePhotoSettings } from './store'

interface Words {
  label: string
  about: string
  /** what the spacing is measured between */
  spacing?: string
  spacingHint?: string
  angle?: string
  /** what is as full as it gets where everything is engraved */
  fullness: string
  fullnessHint: string
  /** what its marks are called when they are counted */
  marks: (n: number) => string
}

const count = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

export const LINE_ART_WORDS: Record<LineArtStyle, Words> = {
  halftone: {
    label: 'Halftone dots',
    about: 'Round dots in rows, as in a newspaper: small where little is engraved, large where much is.',
    spacing: 'Dot spacing',
    spacingHint: 'From the middle of one dot to the next.',
    angle: 'Angle of the rows',
    fullness: 'Largest dot',
    fullnessHint: 'How much of the spacing a dot takes where everything is engraved.',
    marks: (n) => count(n, 'dot', 'dots')
  },
  hatch: {
    label: 'Hatch lines',
    about: 'Lines side by side that swell where much is engraved and stop where nothing is, like an engraving on a banknote.',
    spacing: 'Line spacing',
    spacingHint: 'From the middle of one line to the next.',
    angle: 'Angle of the lines',
    fullness: 'Thickest line',
    fullnessHint: 'How much of the spacing a line takes where everything is engraved.',
    marks: (n) => count(n, 'line', 'lines')
  },
  crosshatch: {
    label: 'Crosshatch',
    about: 'Lines in one direction for the light greys, a second direction across them for the darker ones, and so on, as in a pen drawing.',
    spacing: 'Line spacing',
    spacingHint: 'From the middle of one line to the next.',
    angle: 'Angle of the first lines',
    fullness: 'Thickest line',
    fullnessHint: 'How much of the spacing a line takes at its thickest.',
    marks: (n) => count(n, 'line', 'lines')
  },
  spiral: {
    label: 'Spiral',
    about: 'One line that winds outwards from the middle and swells where much is engraved. It is never broken.',
    spacing: 'From turn to turn',
    fullness: 'Thickest line',
    fullnessHint: 'How much of the way to the next turn the line takes where everything is engraved.',
    marks: (n) => (n === 1 ? 'one unbroken line' : count(n, 'piece', 'pieces'))
  },
  stipple: {
    label: 'Stipple',
    about: 'Dots of one size scattered by hand, as it were: close together where much is engraved, far apart where little is.',
    fullness: 'Darkest parts',
    fullnessHint: 'How much of the area the dots cover where everything is engraved.',
    marks: (n) => count(n, 'dot', 'dots')
  }
}

const STYLE_CHOICES = (Object.keys(LINE_ART_WORDS) as LineArtStyle[]).map((value) => ({ value, label: LINE_ART_WORDS[value].label }))

/** More curve segments than this are slow to warp and to open in a laser program. */
const HEAVY = 60000

/** The settings of line art: the kind of marks, their sizes, and how much there is of them. */
export function LineArtControls(props: { art: LineArt | null; minLine: number }): ReactNode {
  const s = usePhotoSettings()
  const u = useAppUnits()
  const look = s.looks[s.style]
  const uses = LINE_ART_USES[s.style]
  const words = LINE_ART_WORDS[s.style]
  const { art, minLine } = props
  const fine = { factor: u.factor, unit: u.unit, decimals: u.unit === 'in' ? 3 : 2, step: u.unit === 'in' ? 0.005 : 0.1 }
  const percent = { factor: 100, unit: '%', decimals: 0, step: 5, sliderStep: 1, width: 190 }
  const small = (v: number): string => u.fmt(v, u.unit === 'in' ? 4 : 2)
  const least = minLine * SAFELY
  const changed = JSON.stringify(look) !== JSON.stringify(LINE_ART_DEFAULTS[s.style])

  return (
    <>
      <Field label="Style" hint={words.about}>
        <Select ariaLabel="Style" width={170} value={s.style} onChange={(style) => s.patch({ style })} options={STYLE_CHOICES} />
      </Field>
      {uses.spacing && words.spacing && (
        <Field label={words.spacing} hint={words.spacingHint}>
          <NumberInput ariaLabel={words.spacing} value={look.spacing} onChange={(spacing) => s.patchLook({ spacing })} min={0.2} max={20} {...fine} />
        </Field>
      )}
      {uses.dot && (
        <Field label="Dot size" hint={`Across. No smaller than ${small(least)}, a little over the smallest line the laser draws.`}>
          <NumberInput ariaLabel="Dot size" value={Math.max(look.dot, least)} onChange={(dot) => s.patchLook({ dot })} min={least} max={5} {...fine} step={u.unit === 'in' ? 0.002 : 0.05} />
        </Field>
      )}
      {uses.angle && words.angle && (
        <Field label={words.angle}>
          <NumberInput ariaLabel={words.angle} value={look.angle} onChange={(angle) => s.patchLook({ angle })} min={-90} max={180} step={5} decimals={0} unit="°" />
        </Field>
      )}
      {uses.layers && (
        <Field label="Directions" hint="How many ways the lines run where the photo is darkest.">
          <Segmented
            ariaLabel="Directions"
            value={String(look.layers)}
            onChange={(v) => s.patchLook({ layers: Number(v) })}
            options={[
              { value: '2', label: '2' },
              { value: '3', label: '3' },
              { value: '4', label: '4' }
            ]}
          />
        </Field>
      )}
      <Field label={words.fullness} hint={words.fullnessHint}>
        <SliderNumber ariaLabel={words.fullness} value={look.fullness} onChange={(fullness) => s.patchLook({ fullness })} min={0.1} max={s.style === 'stipple' ? 0.7 : s.style === 'crosshatch' ? 0.9 : 0.98} {...percent} />
      </Field>
      {uses.corners && (
        <>
          <Toggle checked={look.corners} onChange={(corners) => s.patchLook({ corners })} label="Go on into the corners" />
          <p className="m-0 text-[12px] leading-snug text-faint">
            {look.corners ? 'The spiral fills the whole picture. The edge cuts its outer turns, so it is no longer one line.' : 'The spiral fills the circle that fits in the picture, as one line.'}
          </p>
        </>
      )}
      {uses.seed && (
        <>
          <Field label="Pattern number" hint="The same number scatters the dots the same way again.">
            <NumberInput ariaLabel="Pattern number" value={look.seed} onChange={(seed) => s.patchLook({ seed: Math.round(seed) })} min={0} max={999999} step={1} decimals={0} />
          </Field>
          <Button full onClick={() => s.patchLook({ seed: Math.floor(Math.random() * 100000) })}>
            <Dices size={14} /> Another one
          </Button>
        </>
      )}
      <Button small disabled={!changed} onClick={() => s.resetLook()} title={`Put the settings of ${words.label.toLowerCase()} back to what they start as`}>
        <RotateCcw size={13} /> Start again
      </Button>
      {art && (
        <div className="flex flex-col gap-1">
          <Readout label="Drawn" value={words.marks(art.marks)} strong />
          <Readout label="Curves in the file" value={art.segments.toLocaleString('en-US')} title="Every dot is four curves. This is what the tumbler tool has to warp and a laser program has to read." />
          <Readout label="Engraved" value={`${Math.round(art.coverage * 100)} % of the area`} />
        </div>
      )}
      {art?.capped && (
        <Note tone="warn">
          The photo asks for more than {MAX_MARKS.toLocaleString('en-US')} dots, and that many were made. The dark parts come out lighter than they should: make the dots larger, or the picture smaller.
        </Note>
      )}
      {art && !art.capped && art.segments > HEAVY && <Note tone="warn">A file with this many curves is slow to warp and may be slow to open in a laser program. Larger or fewer marks make it lighter.</Note>}
      <p className="m-0 text-[12px] leading-snug text-faint">
        Every mark is a filled shape, at least {small(least)} across: a little over the smallest line the laser draws, which is set to {small(minLine)} in Settings. Where the photo asks for less, nothing is drawn
        {s.style === 'spiral' ? ', except that the spiral stays whole' : ''}.
      </p>
    </>
  )
}
