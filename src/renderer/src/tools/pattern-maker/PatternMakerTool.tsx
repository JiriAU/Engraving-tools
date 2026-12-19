import { runJob, useBackground } from '../../background/client'
import type { PatternJob } from '../../background/jobs'
import { ArrowRight, Dices, Download, RotateCcw } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { useApp } from '../../app/appStore'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { computeLayout, surfaceScale } from '../../core/geometry'
import { SHEET_PATTERN_USES, type SheetPattern, type SheetPatternKind } from '../../core/patterns'
import { ENGRAVE_COLOR, GUIDE_COLOR, SCORE_COLOR, guideStyle } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import type { FlatGroup } from '../../core/svg/types'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, SliderNumber, Toggle } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { useArtwork } from '../tapered-tumbler/artwork'
import { toLayoutInput, useSettings as useTumbler } from '../tapered-tumbler/store'
import { usePatternMaker } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]

interface KindWords {
  label: string
  about: string
  size: string
  sizeHint: string
  line: string
  gap?: string
  rise?: string
  variety?: string
  invert: string
}

const KINDS: Record<SheetPatternKind, KindWords> = {
  honeycomb: {
    label: 'Honeycomb',
    about: 'Six-sided cells, wall to wall.',
    size: 'Cell size',
    sizeHint: 'Across one cell, from the middle of one wall to the middle of the opposite one.',
    line: 'Wall thickness',
    invert: 'Engrave the cells, not the walls'
  },
  scales: {
    label: 'Scales',
    about: 'Rows of half circles, each hanging from the row above, like fish scales or roof tiles.',
    size: 'Scale width',
    sizeHint: 'Across one scale.',
    line: 'Line thickness',
    invert: 'Engrave the scales, not their edges'
  },
  waves: {
    label: 'Waves',
    about: 'Wavy lines that run round the tumbler.',
    size: 'Wave length',
    sizeHint: 'From one crest to the next.',
    line: 'Line thickness',
    gap: 'From line to line',
    rise: 'Wave height',
    variety: 'At 0 every line is the same. More lets each line swell and start where it likes.',
    invert: 'Engrave between the lines'
  },
  chevrons: {
    label: 'Chevrons',
    about: 'Zigzag lines that run round the tumbler.',
    size: 'Zigzag width',
    sizeHint: 'From one point to the next.',
    line: 'Line thickness',
    gap: 'From line to line',
    rise: 'Zigzag height',
    invert: 'Engrave between the lines'
  },
  contours: {
    label: 'Contour lines',
    about: 'The lines of a map of hills. No two patches are alike, and it still joins up at the seam.',
    size: 'Size of the hills',
    sizeHint: 'About how far it is from one hilltop to the next.',
    line: 'Line thickness',
    gap: 'From line to line',
    variety: 'Adds smaller bumps to the hills.',
    invert: 'Engrave between the lines'
  },
  cells: {
    label: 'Cells',
    about: 'Uneven cells, like dried mud, a giraffe or a dragonfly wing.',
    size: 'Cell size',
    sizeHint: 'About how far it is across one cell.',
    line: 'Wall thickness',
    variety: 'At 0 the cells are a regular honeycomb. More moves each one about.',
    invert: 'Engrave the cells, not the walls'
  },
  dots: {
    label: 'Dots',
    about: 'Rows of dots that shrink toward one end: a fade made of dots.',
    size: 'From dot to dot',
    sizeHint: 'Between the middles of two dots next to each other.',
    line: 'Largest dot',
    variety: 'At 0 the dots stand in rows. More moves each one about.',
    invert: 'Engrave around the dots'
  },
  guilloche: {
    label: 'Guilloche',
    about: 'Bands of woven wavy lines, as on banknotes and watch dials.',
    size: 'Wave length',
    sizeHint: 'From one crest of a line to its next.',
    line: 'Line thickness',
    gap: 'From band to band',
    rise: 'Band height',
    variety: 'How much each band swells and narrows on its way round.',
    invert: 'Engrave between the lines'
  }
}

const KIND_ORDER: SheetPatternKind[] = ['honeycomb', 'scales', 'waves', 'chevrons', 'contours', 'cells', 'dots', 'guilloche']

function mm(v: number): string {
  return String(+v.toFixed(1))
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** The pattern as a file. Its size is the sheet's, so it opens anywhere at the size it was made for. */
function patternFile(made: SheetPattern, kind: SheetPatternKind, output: 'fill' | 'lines'): string {
  return serializeSvg(made.group, {
    widthMm: made.bounds.width,
    heightMm: made.bounds.height,
    toCanvas: IDENTITY,
    dpi: LASER_DPI,
    title: `${KINDS[kind].label} pattern`,
    comment:
      `${KINDS[kind].label} pattern, ${mm(made.bounds.width)} x ${mm(made.bounds.height)} mm. Its left edge carries on at its right edge. ` +
      (output === 'fill' ? 'Black shapes are engraved.' : 'Blue lines are scored.')
  })
}

export function PatternMakerTool(): ReactNode {
  const s = usePatternMaker()
  const u = useAppUnits()
  const tumbler = useTumbler()
  const [status, setStatus] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [busy, setBusy] = useState<'save' | 'use' | null>(null)

  const style = s.styles[s.kind]
  const words = KINDS[s.kind]
  const uses = SHEET_PATTERN_USES[s.kind]

  // The sheet a Continuous wrap of the tumbler asks for: one turn wide and the band high. It is
  // worked out from the tumbler as it is set now, whichever design type is chosen there.
  const wrap = useMemo(() => {
    try {
      const layout = computeLayout({ ...toLayoutInput(tumbler), variant: 'continuous' })
      const middle = layout.designW / 2
      return { width: layout.designW, height: layout.designH, scaleAt: (y: number): number => surfaceScale(layout.map, layout.profile, middle, y), error: null }
    } catch (e) {
      return { width: 0, height: 0, scaleAt: undefined, error: message(e) }
    }
    // only what shapes the wrap is listed, so that other tumbler settings do not make the pattern again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tumbler.profile, tumbler.continuous, tumbler.machine])

  const forTumbler = s.sheet === 'tumbler' && !wrap.error
  const width = forTumbler ? wrap.width : s.width
  const height = forTumbler ? wrap.height : s.height
  const even = forTumbler && s.even

  // the tumbler the sheet wraps, for the job to work out how much its surface stretches the pattern
  const wrapsTumbler = useMemo(
    () => (forTumbler ? toLayoutInput(tumbler) : null),
    // only what shapes the wrap is listed, as above
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [forTumbler, tumbler.profile, tumbler.continuous, tumbler.machine]
  )
  // the pattern is made in the background: sliders send a value for every step, and the pattern
  // follows as fast as it can be made while the window keeps answering
  const job = useMemo(
    (): PatternJob => ({ input: { ...style, kind: s.kind, width, height, output: s.output, even, shift: s.showJoin ? width / 2 : 0 }, tumbler: wrapsTumbler }),
    [style, s.kind, width, height, s.output, even, s.showJoin, wrapsTumbler]
  )
  const worked = useBackground('pattern', job)
  const built = { made: worked.value, error: worked.error }
  const showJoin = worked.input ? (worked.input.input.shift ?? 0) > 0 : s.showJoin
  const made = built.made

  const preview = useMemo((): FlatGroup | null => {
    if (!made) return null
    if (!showJoin) return made.group
    // two ticks, above and below the sheet, show where the join has been moved to
    const x = made.bounds.width / 2
    const tick = Math.max(made.bounds.width, made.bounds.height) * 0.02
    const line = (y0: number, y1: number): FlatGroup['children'][number] => ({
      type: 'path',
      subpaths: [{ start: { x, y: y0 }, segs: [{ c1: { x, y: y0 + (y1 - y0) / 3 }, c2: { x, y: y0 + ((y1 - y0) * 2) / 3 }, p: { x, y: y1 } }], closed: false }],
      style: guideStyle()
    })
    return { type: 'group', children: [made.group, line(-tick * 1.4, -tick * 0.4), line(made.bounds.height + tick * 0.4, made.bounds.height + tick * 1.4)] }
  }, [made, showJoin])

  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const fine = { factor: u.factor, unit: u.unit, decimals: u.unit === 'in' ? 4 : 2, step: u.unit === 'in' ? 0.002 : 0.05 }
  const percent = { factor: 100, unit: '%', decimals: 0, step: 5, sliderStep: 1, width: 190 }
  const small = (v: number): string => u.fmt(v, u.unit === 'in' ? 3 : 2)
  const sizeText = `${u.num(width, u.unit === 'in' ? 2 : 1)} × ${u.fmt(height, u.unit === 'in' ? 2 : 1)}`

  // The thinnest a full line comes out on the tumbler, against what the laser can draw. A fade is
  // left out of this: it thins the lines to nothing on purpose.
  const minLine = tumbler.output.minLine
  const narrowest = forTumbler && wrap.scaleAt ? Math.min(wrap.scaleAt(0), wrap.scaleAt(height / 2), wrap.scaleAt(height)) : 1
  const onTumbler = style.line * (even ? 1 : narrowest)
  const tooThin = s.output === 'fill' && s.kind !== 'dots' && onTumbler < minLine - 1e-9

  /** The pattern as it is saved and handed over: with the join at the edges, wherever the preview shows it. */
  const finished = async (): Promise<SheetPattern> =>
    s.showJoin || !made || worked.input !== job ? runJob('pattern', { ...job, input: { ...job.input, shift: 0 } }) : made

  const save = async (): Promise<void> => {
    setStatus(null)
    setBusy('save')
    try {
      const pattern = await finished()
      const name = await platform.saveFile({
        title: 'Save the pattern',
        defaultName: `${words.label.toLowerCase()}-${mm(width)}x${mm(height)}mm.svg`,
        filters: SVG_FILTER,
        data: patternFile(pattern, s.kind, s.output)
      })
      if (name) setStatus({ tone: 'good', text: `Saved ${name}` })
    } catch (e) {
      setStatus({ tone: 'bad', text: message(e) })
    } finally {
      setBusy(null)
    }
  }

  const use = async (): Promise<void> => {
    setStatus(null)
    setBusy('use')
    try {
      const pattern = await finished()
      const artwork = useArtwork.getState()
      await artwork.load(`${words.label} pattern.svg`, new TextEncoder().encode(patternFile(pattern, s.kind, s.output)))
      const failed = useArtwork.getState().error
      if (failed) throw new Error(failed)
      // a wrap right round, with the sheet stretched to its edges so that the two ends meet
      useTumbler.getState().patch({ variant: 'continuous', artworkFit: 'stretch', artworkBox: 'artboard' })
      useApp.getState().setTool('tapered-tumbler')
    } catch (e) {
      setStatus({ tone: 'bad', text: message(e) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Pattern settings">
        <PanelSection id="pattern-maker.kind" title="1. Pattern">
          <div role="radiogroup" aria-label="Pattern" className="grid grid-cols-2 gap-1">
            {KIND_ORDER.map((kind) => {
              const active = kind === s.kind
              return (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={KINDS[kind].about}
                  onClick={() => s.patch({ kind })}
                  className={`h-7 rounded-md border px-2 text-left text-[12.5px] transition-colors ${active ? 'border-accent bg-accent font-semibold text-accent-ink' : 'border-line bg-field text-muted hover:text-text'}`}
                >
                  {KINDS[kind].label}
                </button>
              )
            })}
          </div>
          <p className="m-0 text-[12.5px] leading-snug text-muted">{words.about}</p>
        </PanelSection>

        <PanelSection id="pattern-maker.sheet" title="2. Size of the sheet">
          <Segmented
            full
            ariaLabel="Sheet"
            value={s.sheet}
            onChange={(sheet) => s.patch({ sheet })}
            options={[
              { value: 'tumbler', label: 'For the tumbler', title: 'One turn of the tumbler set in the tumbler tool, as wide and as high as a Continuous wrap of it' },
              { value: 'custom', label: 'Typed in', title: 'Any size, for flat work or another program' }
            ]}
          />
          {s.sheet === 'tumbler' ? (
            wrap.error ? (
              <Note tone="warn">The tumbler tool has no usable tumbler yet ({wrap.error}) The size typed in is used instead.</Note>
            ) : (
              <>
                <div className="flex flex-col gap-1">
                  <Readout label="One turn by the band" value={sizeText} strong />
                </div>
                <p className="m-0 text-[12px] leading-snug text-faint">
                  The size of a Continuous wrap of the tumbler in the tumbler tool. Change the tumbler or its margins there and the pattern follows.
                </p>
                <Toggle checked={s.even} onChange={(v) => s.patch({ even: v })} label="Keep it even down the tumbler" />
                <p className="m-0 text-[12px] leading-snug text-faint">
                  A wrap comes out smaller toward the narrow end.{' '}
                  {uses.strict
                    ? 'With this on, lines are drawn thicker there, so they are engraved the same thickness all the way down. The cells themselves still get smaller, as they must to fit round a whole number of times.'
                    : 'With this on, the pattern is drawn larger there, so its size and its lines come out the same all the way down.'}
                </p>
              </>
            )
          ) : null}
          {(s.sheet === 'custom' || wrap.error) && (
            <>
              <Field label="Width" hint="For a tumbler: once round it.">
                <NumberInput ariaLabel="Width" value={s.width} onChange={(v) => s.patch({ width: v })} min={5} max={3000} {...num} />
              </Field>
              <Field label="Height">
                <NumberInput ariaLabel="Height" value={s.height} onChange={(v) => s.patch({ height: v })} min={5} max={3000} {...num} />
              </Field>
            </>
          )}
        </PanelSection>

        <PanelSection id="pattern-maker.style" title="3. Sizes">
          <Field label={words.size} hint={words.sizeHint}>
            <NumberInput ariaLabel={words.size} value={style.size} onChange={(size) => s.patchStyle({ size })} min={0.5} max={1000} {...num} decimals={u.unit === 'in' ? 3 : 1} />
          </Field>
          {made && made.repeats > 0 && (
            <p className="m-0 text-[12px] leading-snug text-faint">
              {made.repeats} fit round, each {small(made.repeatWidth)} wide. The size is rounded so that a whole number does.
            </p>
          )}
          {uses.gap && words.gap && (
            <Field label={words.gap}>
              <NumberInput ariaLabel={words.gap} value={style.gap} onChange={(gap) => s.patchStyle({ gap })} min={0.5} max={1000} {...num} decimals={u.unit === 'in' ? 3 : 1} />
            </Field>
          )}
          {uses.rise && words.rise && (
            <Field label={words.rise}>
              <NumberInput ariaLabel={words.rise} value={style.rise} onChange={(rise) => s.patchStyle({ rise })} min={0} max={1000} {...num} decimals={u.unit === 'in' ? 3 : 1} />
            </Field>
          )}
          {uses.strands && (
            <Field label="Lines in a band">
              <NumberInput ariaLabel="Lines in a band" value={style.strands} onChange={(v) => s.patchStyle({ strands: Math.round(v) })} min={1} max={24} step={1} decimals={0} />
            </Field>
          )}
          <Field label={words.line} hint={s.output === 'lines' && s.kind !== 'dots' ? 'Lines to score have no thickness: the laser draws each one once.' : undefined}>
            <NumberInput ariaLabel={words.line} value={style.line} onChange={(line) => s.patchStyle({ line })} min={0.02} max={100} disabled={s.output === 'lines' && s.kind !== 'dots'} {...fine} />
          </Field>
          {tooThin && (
            <Note tone="warn">
              {even || !forTumbler
                ? `Lines ${small(style.line)} thick are thinner than the smallest line the laser draws (${small(minLine)}).`
                : `At the narrow end these lines come out ${small(onTumbler)} thick, thinner than the smallest line the laser draws (${small(minLine)}).`}{' '}
              They may not show, or come out patchy.
            </Note>
          )}
          {uses.round && s.output === 'fill' && (
            <Field label="Round corners">
              <SliderNumber ariaLabel="Round corners" value={style.round} onChange={(round) => s.patchStyle({ round })} min={0} max={1} {...percent} />
            </Field>
          )}
          {uses.round && (
            <>
              <Toggle checked={style.whole} onChange={(whole) => s.patchStyle({ whole })} label="Whole cells only" />
              <p className="m-0 text-[12px] leading-snug text-faint">
                {style.whole ? 'Cells that the top or the bottom edge would cut are left out, so the pattern ends in whole cells.' : 'The pattern runs to the top and bottom edges and is cut straight there.'}
              </p>
            </>
          )}
          {uses.variety && (
            <Field label="Variety" hint={words.variety}>
              <SliderNumber ariaLabel="Variety" value={style.variety} onChange={(variety) => s.patchStyle({ variety })} min={0} max={1} {...percent} />
            </Field>
          )}
          {uses.seed && (s.kind === 'contours' || style.variety > 0) && (
            <>
              <Field label="Pattern number" hint="The same number gives the same pattern again.">
                <NumberInput ariaLabel="Pattern number" value={style.seed} onChange={(seed) => s.patchStyle({ seed: Math.round(seed) })} min={0} max={999999} step={1} decimals={0} />
              </Field>
              <Button full onClick={() => s.patchStyle({ seed: Math.floor(Math.random() * 100000) })}>
                <Dices size={14} /> Another one
              </Button>
            </>
          )}
          {(s.output === 'fill' || s.kind === 'dots') && (
            <>
              <Field label="Fade" hint={s.kind === 'dots' ? 'How much smaller the dots get toward one end.' : 'How much thinner the lines get toward one end. At 100 % they fade to nothing.'}>
                <SliderNumber ariaLabel="Fade" value={style.fade} onChange={(fade) => s.patchStyle({ fade })} min={0} max={1} {...percent} />
              </Field>
              {style.fade > 0 && (
                <Field label="Fades toward">
                  <Segmented
                    ariaLabel="Fades toward"
                    value={style.fadeToward}
                    onChange={(fadeToward) => s.patchStyle({ fadeToward })}
                    options={[
                      { value: 'top', label: 'The top' },
                      { value: 'bottom', label: 'The bottom' }
                    ]}
                  />
                </Field>
              )}
            </>
          )}
          {s.output === 'fill' && <Toggle checked={style.invert} onChange={(invert) => s.patchStyle({ invert })} label={words.invert} />}
          <Button small onClick={() => s.resetStyle()} title={`Put the sizes of ${words.label.toLowerCase()} back to what they start as`}>
            <RotateCcw size={13} /> Start again
          </Button>
        </PanelSection>

        <PanelSection id="pattern-maker.output" title="4. Use it">
          <Segmented
            full
            ariaLabel="Made as"
            value={s.output}
            onChange={(output) => s.patch({ output })}
            options={[
              { value: 'fill', label: 'Shapes to engrave', title: 'Lines with a thickness, filled in. Takes as long as any engraving of that size.' },
              { value: 'lines', label: 'Lines to score', title: 'Each line drawn once, as thin as the beam. Much faster.' }
            ]}
          />
          {made && (
            <div className="flex flex-col gap-1">
              <Readout label="Sheet" value={sizeText} />
              {s.output === 'fill' && <Readout label="Engraved" value={`${Math.round(made.coverage * 100)} % of the sheet`} />}
              {s.output === 'fill' && made.thickest > 0 && (
                <Readout
                  label={s.kind === 'dots' ? 'Dots' : 'Lines drawn'}
                  value={made.thickest - made.thinnest < 0.005 ? small(made.thickest) : `${u.num(made.thinnest, u.unit === 'in' ? 3 : 2)} to ${small(made.thickest)}`}
                  title={even ? 'As drawn on the sheet. They are drawn thicker toward the narrow end, and come out even on the tumbler.' : undefined}
                />
              )}
            </div>
          )}
          {built.error && <Note tone="bad">{built.error}</Note>}
          <Button variant="primary" full disabled={!made || busy !== null} onClick={() => void use()}>
            <ArrowRight size={14} /> {busy === 'use' ? 'Handing over…' : 'Use on the tumbler'}
          </Button>
          <p className="m-0 text-[12px] leading-snug text-faint">
            The pattern becomes the artwork of the tumbler tool, as a Continuous wrap that fills one turn exactly.
            {!forTumbler && ' A sheet of another size is stretched to fit, so choose “For the tumbler” above to keep its shapes true.'}
          </p>
          <Button full disabled={!made || busy !== null} onClick={() => void save()}>
            <Download size={14} /> {busy === 'save' ? 'Saving…' : 'Save as SVG…'}
          </Button>
          {status && (
            <p role="status" className={`m-0 text-[12px] ${status.tone === 'good' ? 'text-good' : 'text-bad'}`}>
              {status.text}
            </p>
          )}
        </PanelSection>
      </ToolPanel>

      <main className="flex min-w-0 flex-1 flex-col bg-bg">
        <div className="flex min-h-11 shrink-0 items-center gap-3 border-b border-line px-2 py-1.5">
          <PanelToggle side="left" />
          <span className="text-muted">{words.label} pattern</span>
          <span className="ml-auto pr-2">
            <Toggle checked={s.showJoin} onChange={(v) => s.patch({ showJoin: v })} label="Show the join in the middle" />
          </span>
        </div>
        <div className="min-h-0 flex-1">
          {made && preview ? (
            <FlatPreview
              group={preview}
              bounds={made.bounds}
              ariaLabel="Pattern"
              caption={`${sizeText}${made.repeats > 0 ? `, repeats ${made.repeats} times` : ''}${showJoin ? ', with the join moved to the middle' : ''}`}
              legend={
                <>
                  {s.output === 'fill' ? <LegendItem color={ENGRAVE_COLOR}>engrave</LegendItem> : <LegendItem color={SCORE_COLOR}>score</LegendItem>}
                  {showJoin && <LegendItem color={GUIDE_COLOR}>where the edges meet</LegendItem>}
                </>
              }
            />
          ) : (
            <div className="flex h-full items-center justify-center px-8 text-center text-muted">{built.error}</div>
          )}
        </div>
      </main>
    </div>
  )
}
