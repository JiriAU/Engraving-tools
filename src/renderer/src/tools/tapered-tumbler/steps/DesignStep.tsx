import { Link2, Link2Off } from 'lucide-react'
import type { ReactNode } from 'react'
import { Field, Note, NumberInput, Readout, Segmented, Slider, Stat } from '../../../ui/controls'
import { artworkAspect, useArtwork } from '../artwork'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { useUnits } from '../units'
import { LayoutWarnings } from './shared'

const VARIANT_HELP: Record<string, string> = {
  logo: 'One logo or a few separate graphics. Each keeps its true shape.',
  wrap: 'Artwork all the way round at true width. It cannot also meet itself, so it is cut at the back seam.',
  continuous: 'A pattern that joins seamlessly at the back. Shapes stay correct; their size follows the diameter.'
}

export function DesignStep(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const { layout, error, errorStep } = usePipeline()
  const artwork = useArtwork((a) => a.artwork)
  const aspect = artworkAspect(artwork, s.artworkBox)
  const locked = s.logo.lockAspect && aspect !== null

  const setLogoWidth = (width: number): void => {
    s.patchLogo(locked && aspect ? { width, height: width / aspect } : { width })
  }
  const setLogoHeight = (height: number): void => {
    s.patchLogo(locked && aspect ? { height, width: height * aspect } : { height })
  }

  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const d = u.unit === 'in' ? 3 : 1

  return (
    <>
      <Segmented
        full
        ariaLabel="Design type"
        value={s.variant}
        onChange={(variant) => s.patch({ variant })}
        options={[
          { value: 'logo', label: 'Logo' },
          { value: 'wrap', label: 'Simple wrap' },
          { value: 'continuous', label: 'Continuous wrap' }
        ]}
      />
      <p className="m-0 text-[12px] leading-snug text-faint">{VARIANT_HELP[s.variant]}</p>

      {s.variant === 'logo' && (
        <>
          <Field label="Width on tumbler">
            <NumberInput value={s.logo.width} onChange={setLogoWidth} min={0.1} {...num} />
          </Field>
          <Field label="Height on tumbler">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                title={
                  aspect === null
                    ? 'Load artwork to lock the proportions to it'
                    : locked
                      ? 'Proportions follow the artwork. Click to unlock.'
                      : 'Click to keep the artwork proportions'
                }
                disabled={aspect === null}
                aria-pressed={locked}
                onClick={() => {
                  const lockAspect = !s.logo.lockAspect
                  s.patchLogo(lockAspect && aspect ? { lockAspect, height: s.logo.width / aspect } : { lockAspect })
                }}
                className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-raised hover:text-text disabled:opacity-30"
              >
                {locked ? <Link2 size={14} /> : <Link2Off size={14} />}
              </button>
              <NumberInput value={s.logo.height} onChange={setLogoHeight} min={0.1} {...num} />
            </div>
          </Field>
          <Field label="Rim to top of logo" hint="Measured along the surface of the tumbler.">
            <NumberInput value={s.logo.top} onChange={(top) => s.patchLogo({ top })} {...num} />
          </Field>
          <Field
            label="Placement"
            hint={
              s.logo.mapping === 'level'
                ? 'Horizontal lines stay level around the tumbler. Best for text and most logos.'
                : 'Lies like a flat sticker: no stretch at all, but horizontal lines arch slightly.'
            }
          >
            <Segmented
              ariaLabel="Placement"
              value={s.logo.mapping}
              onChange={(mapping) => s.patchLogo({ mapping })}
              options={[
                { value: 'level', label: 'Level' },
                { value: 'sticker', label: 'Sticker' }
              ]}
            />
          </Field>
        </>
      )}

      {s.variant === 'wrap' && (
        <>
          <Field label="Margin below rim">
            <NumberInput value={s.wrap.top} onChange={(top) => s.patchWrap({ top })} min={0} {...num} />
          </Field>
          <Field label="Margin above base">
            <NumberInput value={s.wrap.bottom} onChange={(bottom) => s.patchWrap({ bottom })} min={0} {...num} />
          </Field>
          <div className="flex flex-col gap-1.5">
            <span>Artwork width fits</span>
            <Slider
              ariaLabel="Artwork width fits"
              value={s.wrap.fit}
              onChange={(fit) => s.patchWrap({ fit })}
              leftLabel="Smallest diameter"
              rightLabel="Largest diameter"
            />
            <p className="m-0 text-[12px] leading-snug text-faint">
              At the largest diameter the artwork covers the whole tumbler and the extra is cut off at the seam where it
              is narrower. At the smallest nothing is cut, and a wedge-shaped gap is left at the back.
            </p>
          </div>
        </>
      )}

      {s.variant === 'continuous' && (
        <>
          <Field label="Margin below rim">
            <NumberInput value={s.continuous.top} onChange={(top) => s.patchContinuous({ top })} min={0} {...num} />
          </Field>
          <Field label="Margin above base">
            <NumberInput value={s.continuous.bottom} onChange={(bottom) => s.patchContinuous({ bottom })} min={0} {...num} />
          </Field>
          <Field
            label="Method"
            hint={
              s.continuous.mapping === 'conformal'
                ? 'Height is adjusted to match the width at every level, so circles stay circles.'
                : 'No correction. Elements are wider where the tumbler is wider and keep their height.'
            }
          >
            <Segmented
              ariaLabel="Method"
              value={s.continuous.mapping}
              onChange={(mapping) => s.patchContinuous({ mapping })}
              options={[
                { value: 'conformal', label: 'Keep proportions' },
                { value: 'angular', label: 'Plain stretch' }
              ]}
            />
          </Field>
          <div className="flex flex-col gap-1.5">
            <span>True size at</span>
            <Slider
              ariaLabel="True size at"
              value={s.continuous.trueAt}
              onChange={(trueAt) => s.patchContinuous({ trueAt })}
              leftLabel="Smallest diameter"
              rightLabel="Largest diameter"
            />
            {layout && (
              <p className="tabular m-0 text-[12px] leading-snug text-faint">
                The pattern is engraved between {(layout.sizeMin * 100).toFixed(0)}% and {(layout.sizeMax * 100).toFixed(0)}%
                of its drawn size.
              </p>
            )}
          </div>
          <Field label="Seam adjustment" hint="Add or remove a little rotation if the ends do not quite meet on your machine.">
            <NumberInput value={s.continuous.seamAdjust} onChange={(seamAdjust) => s.patchContinuous({ seamAdjust })} {...num} step={u.unit === 'in' ? 0.01 : 0.1} />
          </Field>
        </>
      )}

      {error && errorStep === 'design' && <Note tone="bad">{error}</Note>}
      <LayoutWarnings />

      {layout && (
        <>
          <Stat
            label={s.variant === 'logo' ? 'Artwork size' : 'Design your artwork at'}
            value={`${u.num(layout.designW, d)} × ${u.fmt(layout.designH, d)}`}
            sub={
              s.variant === 'logo'
                ? 'Width × height on the tumbler. Artwork of any size is scaled to fit.'
                : 'Width × height of the flat artwork. The next step saves a blank file at this size.'
            }
          />
          <div className="flex flex-col gap-1">
            <Readout label="Diameter at top edge" value={u.fmt(layout.dTop, d)} />
            <Readout label="Diameter at bottom edge" value={u.fmt(layout.dBottom, d)} />
            {s.variant === 'wrap' && (
              <Readout
                label="Cut off or left open at seam"
                value={u.fmt(Math.PI * Math.abs(layout.dTop - layout.dBottom), d)}
                title="Difference between the circumference at the top and bottom of the band."
              />
            )}
          </div>
        </>
      )}
    </>
  )
}
