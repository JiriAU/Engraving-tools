import { Shuffle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { PatternLayoutKind } from '../../../core/geometry/pattern'
import { Button, Field, NumberInput, Readout, Segmented, Select, SliderNumber, Stat, Toggle } from '../../../ui/controls'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { useUnits } from '../units'
import { Group } from './shared'

const LAYOUT_HELP: Record<PatternLayoutKind, string> = {
  grid: 'Straight rows and columns. One row gives a single band around the tumbler.',
  brick: 'Every other row is moved sideways, like bricks in a wall.',
  halfDrop: 'Every other column is moved down.',
  scatter: 'Shapes spread at random but evenly, with a minimum gap between them.',
  spiral: 'Shapes along a line that winds around the tumbler from the top of the band to the bottom.'
}

/** The settings of a pattern wrap: where the copies of the shapes go. */
export function PatternControls(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const { layout } = usePipeline()
  const p = s.pattern
  const pattern = layout?.pattern ?? null

  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const whole = { decimals: 0, step: 1, width: 76 }
  /** a length on a slider: half a millimetre, or a fiftieth of an inch, at a time */
  const slide = { ...num, sliderStep: u.unit === 'in' ? 0.02 : 0.5 }
  const d = u.unit === 'in' ? 3 : 1
  const rows = p.layout === 'grid' || p.layout === 'brick' || p.layout === 'halfDrop'
  const shifted = p.layout === 'brick' || p.layout === 'halfDrop'
  const allRound = p.arc >= 360
  const apart = p.layout === 'scatter' || p.keepApart
  const gap = (mm: number): string => (mm < 0 ? `overlap ${u.fmt(-mm, d)}` : u.fmt(mm, d))
  /** Said under a count that was too high for the shapes to keep their distance. */
  const fits = (n: number | undefined, where: string): string | undefined =>
    n === undefined ? undefined : `Only ${n} ${n === 1 ? 'fits' : 'fit'} ${where} ${p.minGap > 0 ? 'with this gap' : 'without overlapping'}.`
  const limited = (apart && pattern?.limited) || null

  return (
    <>
      <Field label="Margin below rim">
        <NumberInput value={p.top} onChange={(top) => s.patchPattern({ top })} min={0} {...num} />
      </Field>
      <Field label="Margin above base">
        <NumberInput value={p.bottom} onChange={(bottom) => s.patchPattern({ bottom })} min={0} {...num} />
      </Field>
      <Field
        label="Wrap"
        hint={
          allRound
            ? 'The pattern goes all the way round. Less than 360° covers only that much of the tumbler, centred on the front.'
            : 'The pattern covers this much of the tumbler, centred on the front. The file is as wide as that part.'
        }
      >
        <SliderNumber
          ariaLabel="Wrap"
          value={p.arc}
          onChange={(arc) => s.patchPattern({ arc: Math.round(arc) })}
          min={10}
          max={360}
          sliderMin={30}
          unit="°"
          decimals={0}
          step={5}
        />
      </Field>
      <Field label="Shape size" hint="The longest side of each shape on the tumbler. Every copy keeps this size, wherever it sits.">
        <NumberInput value={p.size} onChange={(size) => s.patchPattern({ size })} min={1} {...num} />
      </Field>
      <Field
        label="Placement"
        hint={
          p.mapping === 'level'
            ? 'Horizontal lines stay level around the tumbler. Best for text and most logos.'
            : 'Each shape lies like a flat sticker: no stretch at all, but horizontal lines arch slightly.'
        }
      >
        <Segmented
          ariaLabel="Placement"
          value={p.mapping}
          onChange={(mapping) => s.patchPattern({ mapping })}
          options={[
            { value: 'level', label: 'Level' },
            { value: 'sticker', label: 'Sticker' }
          ]}
        />
      </Field>

      <Group title="Layout">
        <Field label="Layout" hint={LAYOUT_HELP[p.layout]}>
          <Select
            ariaLabel="Layout"
            width={130}
            value={p.layout}
            onChange={(layout) => s.patchPattern({ layout })}
            options={[
              { value: 'grid', label: 'Grid' },
              { value: 'brick', label: 'Brick' },
              { value: 'halfDrop', label: 'Half-drop' },
              { value: 'scatter', label: 'Scatter' },
              { value: 'spiral', label: 'Spiral' }
            ]}
          />
        </Field>

        {rows && (
          <>
            <Field
              label="Shapes around"
              hint={
                fits(limited?.columns, p.rowFill === 'spacing' && p.layout !== 'halfDrop' ? 'in the widest row' : 'around') ??
                (p.layout === 'halfDrop' && allRound && p.columns % 2 === 1 && p.columns > 1
                  ? 'An even number is used, so the pattern also alternates across the seam.'
                  : undefined)
              }
            >
              <NumberInput value={p.columns} onChange={(columns) => s.patchPattern({ columns: Math.round(columns) })} min={1} max={400} {...whole} />
            </Field>
            <Field label="Rows" hint={fits(limited?.rows, 'one above the other')}>
              <NumberInput value={p.rows} onChange={(rows) => s.patchPattern({ rows: Math.round(rows) })} min={1} max={200} {...whole} />
            </Field>
          </>
        )}
        {shifted && (
          <Field label={p.layout === 'brick' ? 'Row shift' : 'Column drop'} hint="How far every other one is moved, as a share of the spacing.">
            <NumberInput value={p.shift} onChange={(shift) => s.patchPattern({ shift })} factor={100} unit="%" min={0} max={1} decimals={0} step={5} width={76} />
          </Field>
        )}
        {(p.layout === 'grid' || p.layout === 'brick') && (
          <Field
            label="Narrower rows"
            hint={
              p.rowFill === 'count'
                ? 'Every row has the same number of shapes, so the columns line up and the gaps close toward the narrow end.'
                : 'Rows hold fewer shapes where the tumbler is narrower, so the gaps stay about the same.'
            }
          >
            <Segmented
              ariaLabel="Narrower rows"
              value={p.rowFill}
              onChange={(rowFill) => s.patchPattern({ rowFill })}
              options={[
                { value: 'count', label: 'Same count' },
                { value: 'spacing', label: 'Same spacing' }
              ]}
            />
          </Field>
        )}

        {!rows && (
          <Field label="Number of shapes" hint={fits(limited?.count, 'along the line')}>
            <NumberInput value={p.count} onChange={(count) => s.patchPattern({ count: Math.round(count) })} min={1} max={2000} {...whole} />
          </Field>
        )}
        {p.layout === 'spiral' && (
          <>
            <Field
              label="Turns"
              hint={allRound ? 'How many times the line goes around the tumbler.' : 'How many times the line crosses the covered part.'}
            >
              <NumberInput value={p.turns} onChange={(turns) => s.patchPattern({ turns })} min={0} max={50} decimals={2} step={0.25} width={76} />
            </Field>
            <Field label="Runs down to the">
              <Segmented
                ariaLabel="Spiral direction"
                value={p.spiralDir}
                onChange={(spiralDir) => s.patchPattern({ spiralDir })}
                options={[
                  { value: 'left', label: 'Left' },
                  { value: 'right', label: 'Right' }
                ]}
              />
            </Field>
          </>
        )}

        <Field label="Rotation" hint="Turns every shape by the same angle, clockwise.">
          <NumberInput value={p.rotation} onChange={(rotation) => s.patchPattern({ rotation })} unit="°" min={-360} max={360} decimals={0} step={5} width={76} />
        </Field>
        <Toggle checked={p.shrink} onChange={(shrink) => s.patchPattern({ shrink })} label="Shrink shapes where the tumbler is narrower" />
        {allRound && (
          <Field
            label="At the back seam"
            hint={
              p.seam === 'split'
                ? 'A shape that crosses the seam is cut in two; the halves meet when the tumbler has turned once.'
                : 'A shape that would cross the seam is left out. Safer on a roller, where one turn is less exact.'
            }
          >
            <Segmented
              ariaLabel="At the back seam"
              value={p.seam}
              onChange={(seam) => s.patchPattern({ seam })}
              options={[
                { value: 'split', label: 'Split shapes' },
                { value: 'skip', label: 'Leave a gap' }
              ]}
            />
          </Field>
        )}
      </Group>

      <Group title="Spacing">
        {p.layout !== 'scatter' && (
          <Toggle checked={p.keepApart} onChange={(keepApart) => s.patchPattern({ keepApart })} label="Keep shapes apart" />
        )}
        {apart ? (
          <Field
            label="Minimum gap"
            hint={
              p.layout === 'scatter'
                ? 'The smallest distance between two shapes.'
                : 'The smallest distance between two shapes. No more shapes are placed than fit with it, and a shape gets less of its random changes where they would bring it closer to another.'
            }
          >
            <SliderNumber ariaLabel="Minimum gap" value={p.minGap} onChange={(minGap) => s.patchPattern({ minGap })} min={0} sliderMax={20} {...slide} />
          </Field>
        ) : (
          <p className="m-0 text-[12px] leading-snug text-faint">Shapes may overlap. Where they do, the laser engraves twice.</p>
        )}
      </Group>

      <Group title="Randomness">
        {p.layout !== 'scatter' && (
          <Field label="Position, up to" hint="Each shape is moved by up to this much, in any direction.">
            <SliderNumber
              ariaLabel="Random position"
              value={p.random.position}
              onChange={(position) => s.patchRandom({ position })}
              min={0}
              sliderMax={Math.max(p.size, 1)}
              {...slide}
            />
          </Field>
        )}
        <Field label="Rotation, up to" hint="Each shape is turned by up to this much, either way.">
          <SliderNumber ariaLabel="Random rotation" value={p.random.rotation} onChange={(rotation) => s.patchRandom({ rotation })} min={0} max={180} unit="°" decimals={0} step={5} />
        </Field>
        <Field label="Size, up to" hint="Each shape is made larger or smaller by up to this much.">
          <SliderNumber ariaLabel="Random size" value={p.random.size} onChange={(size) => s.patchRandom({ size })} min={0} max={90} unit="%" decimals={0} step={5} sliderStep={1} />
        </Field>
        <Field label="Leave out" hint="This share of the shapes is left out, at random.">
          <SliderNumber ariaLabel="Leave out" value={p.random.skip} onChange={(skip) => s.patchRandom({ skip })} min={0} max={95} unit="%" decimals={0} step={5} sliderStep={1} />
        </Field>
        <Field label="Seed" hint="The same seed always gives the same pattern. Reshuffle picks another one.">
          <div className="flex items-center gap-1.5">
            <Button small onClick={() => s.patchRandom({ seed: 1 + Math.floor(Math.random() * 99999) })}>
              <Shuffle size={13} /> Reshuffle
            </Button>
            <NumberInput value={p.random.seed} onChange={(seed) => s.patchRandom({ seed: Math.round(seed) })} min={0} max={999999} decimals={0} step={1} width={76} ariaLabel="Seed" />
          </div>
        </Field>
      </Group>

      {pattern && (
        <>
          <Stat
            label="Shapes on the tumbler"
            value={String(pattern.count)}
            sub={`Each ${u.fmt(p.size, d)} on its longest side. The shapes are opened under Artwork.`}
          />
          <div className="flex flex-col gap-1">
            {pattern.gaps && (
              <>
                <Readout label="Gap in the widest row" value={gap(pattern.gaps.aroundWide)} />
                <Readout label="Gap in the narrowest row" value={gap(pattern.gaps.aroundNarrow)} />
                {pattern.gaps.rows !== null && <Readout label="Gap between rows" value={gap(pattern.gaps.rows)} />}
              </>
            )}
            {pattern.split > 0 && <Readout label="Cut in two at the seam" value={String(pattern.split)} />}
            {pattern.leftAtSeam > 0 && <Readout label="Left out at the seam" value={String(pattern.leftAtSeam)} />}
            {pattern.heldBack > 0 && (
              <Readout
                label="Held back to keep the gap"
                value={String(pattern.heldBack)}
                title="These shapes move, turn or grow less than the random settings ask for, because a neighbour is in the way."
              />
            )}
            {pattern.blocked > 0 && <Readout label="Left out at a keep-out zone" value={String(pattern.blocked)} />}
            {pattern.unplaced > 0 && <Readout label="Left out, no room" value={String(pattern.unplaced)} />}
          </div>
        </>
      )}
    </>
  )
}
