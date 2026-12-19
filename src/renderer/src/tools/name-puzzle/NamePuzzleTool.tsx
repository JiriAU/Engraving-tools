import { Download } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useChosenFont } from '../../app/fonts'
import { useMaterials } from '../../app/materials'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { BED_PRESETS, type BedPreset } from '../../core/jig/layout'
import { type BoardShape, type LetterSpacing, type Lift, type LoosePart, NAME_PUZZLE_DEFAULTS, type NamePuzzle, makeNamePuzzle, nameLetters } from '../../core/namepuzzle/namePuzzle'
import { regionToCurves } from '../../core/shape/fitCurves'
import { type Region, circle } from '../../core/shape/region'
import { CUT_COLOR, CUT_LAST_COLOR, SCORE_COLOR, cutStyle, engraveStyle, scoreStyle } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import type { FlatGroup, FlatNode, PathStyle } from '../../core/svg/types'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, TextInput, Toggle } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { FontPicker } from '../../ui/FontPicker'
import { useNamePuzzle } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
/** Kept free round the board on its page, and along the edges of the bed. */
const PAGE = 2
const BED_MARGIN = 5
const WOOD = '#e9c896'

function mm(v: number): string {
  return String(+v.toFixed(2))
}

const path = (region: Region, style: PathStyle): FlatNode => ({ type: 'path', subpaths: regionToCurves(region), style })

/** The three files: the board with its pocket, the letters, and the base under the board. */
function puzzleFiles(p: NamePuzzle, engraveBase: boolean, knob: number): { name: string; group: FlatGroup }[] {
  const knobs = p.pieces.filter((q) => q.knob).map((q) => [circle(q.knob!.x, q.knob!.y, knob / 2, 0.05)])
  return [
    {
      name: 'board',
      group: {
        type: 'group',
        children: [
          { type: 'group', id: 'cut', label: 'Pocket', children: [path(p.pocket, cutStyle())] },
          { type: 'group', id: 'cut-last', label: 'Outline, cut last', children: [path(p.boardCut, cutStyle(CUT_LAST_COLOR))] }
        ]
      }
    },
    {
      name: 'letters',
      group: {
        type: 'group',
        children: [
          ...(knobs.length ? [{ type: 'group' as const, id: 'score', label: 'Knobs', children: [{ type: 'path' as const, subpaths: knobs.flatMap((k) => regionToCurves(k)), style: scoreStyle() }] }] : []),
          { type: 'group', id: 'cut', label: 'Letters', children: p.pieces.map((q) => path(q.cut, cutStyle())) }
        ]
      }
    },
    {
      name: 'base',
      group: {
        type: 'group',
        children: [
          ...(engraveBase ? [{ type: 'group' as const, id: 'engrave', label: 'Letters to match', children: [path(p.letters, engraveStyle())] }] : []),
          { type: 'group', id: 'cut', label: 'Outline', children: [path(p.boardCut, cutStyle())] }
        ]
      }
    }
  ]
}

export function NamePuzzleTool(): ReactNode {
  const s = useNamePuzzle()
  const u = useAppUnits()
  const materials = useMaterials((m) => m.materials)
  const loadMaterials = useMaterials((m) => m.load)
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  useEffect(() => {
    void loadMaterials()
  }, [loadMaterials])

  const chosen = useChosenFont(s.fontId)
  const font = chosen.font
  const material = materials.find((m) => m.id === s.materialId) ?? null
  const kerf = material ? (material.kerfX + material.kerfY) / 2 : s.kerf
  const bed = s.bed === 'custom' ? { width: s.sheetWidth, height: s.sheetHeight } : BED_PRESETS[s.bed].bed

  const built = useMemo((): { puzzle: NamePuzzle; missing: string[] } | { error: string } | null => {
    if (!font) return null
    try {
      const missing = font.missing(s.name)
      const letters = nameLetters(font, s.name, s.height)
      const puzzle = makeNamePuzzle(letters, {
        ...NAME_PUZZLE_DEFAULTS,
        spacing: s.spacing,
        overlap: s.overlap,
        gap: s.gap,
        board: s.board,
        margin: s.margin,
        corner: s.corner,
        lift: s.lift,
        notch: s.notch,
        knob: s.knob,
        loose: s.loose,
        bridge: s.bridge,
        kerf,
        fit: s.fit
      })
      return { puzzle, missing }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }, [font, s.name, s.height, s.spacing, s.overlap, s.gap, s.board, s.margin, s.corner, s.lift, s.notch, s.knob, s.loose, s.bridge, kerf, s.fit])
  const puzzle = built && 'puzzle' in built ? built.puzzle : null
  const error = built && 'error' in built ? built.error : chosen.error
  const b = puzzle?.bounds
  const fits = b ? (b.width + 2 * BED_MARGIN <= bed.width && b.height + 2 * BED_MARGIN <= bed.height) || (b.height + 2 * BED_MARGIN <= bed.width && b.width + 2 * BED_MARGIN <= bed.height) : true

  const picture = useMemo((): FlatGroup | null => {
    if (!puzzle) return null
    const children: FlatNode[] = [path(puzzle.boardCut, { ...cutStyle(CUT_LAST_COLOR), strokeWidth: 1 }), path(puzzle.pocket, { ...cutStyle(), strokeWidth: 1 })]
    for (const q of puzzle.pieces) {
      children.push(path(q.cut, { ...cutStyle(), fill: WOOD, strokeWidth: 1 }))
      if (q.knob) children.push(path([circle(q.knob.x, q.knob.y, s.knob / 2, 0.05)], { ...scoreStyle(), strokeWidth: 1 }))
    }
    return { type: 'group', children }
  }, [puzzle, s.knob])

  const save = async (): Promise<void> => {
    if (!puzzle || !b) return
    setMessage(null)
    const base = (s.name.trim() || 'name').replace(/[\\/:*?"<>|]/g, '')
    const files = puzzleFiles(puzzle, s.engraveBase, s.knob).map((f) => ({
      name: `${base} ${f.name}.svg`,
      data: serializeSvg(
        { type: 'group', children: f.group.children },
        {
          widthMm: b.width + 2 * PAGE,
          heightMm: b.height + 2 * PAGE,
          toCanvas: [1, 0, 0, 1, PAGE - b.x, PAGE - b.y],
          dpi: LASER_DPI,
          title: `${s.name} name puzzle, ${f.name}`,
          comment:
            `A name puzzle for "${s.name}", letters ${mm(s.height)} mm tall, ${mm(b.width)} x ${mm(b.height)} mm. ` +
            `Kerf ${mm(kerf)} mm; each letter ${mm(s.fit)} mm smaller all round than its pocket. ` +
            'The three files lie on one another: glue the board on the base, with the middles of letters such as O in their places.'
        }
      )
    }))
    try {
      const folder = await platform.chooseFolder('Choose a folder for the files')
      if (!folder) return
      for (const f of files) await platform.writeToFolder(folder.id, f.name, f.data)
      setMessage({ tone: 'good', text: `Saved ${files.length} files in ${folder.name}` })
    } catch (e) {
      setMessage({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const fine = { factor: u.factor, unit: u.unit, decimals: u.unit === 'in' ? 4 : 2, step: u.unit === 'in' ? 0.002 : 0.05 }
  const dd = u.unit === 'in' ? 2 : 1
  const small = (v: number): string => `${+(v * u.factor).toFixed(u.unit === 'in' ? 4 : 2)} ${u.unit}`
  const problem = (p: string | null): void => setMessage(p ? { tone: 'bad', text: p } : null)

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Name puzzle">
        <PanelSection id="name-puzzle.name" title="1. The name" problem={!!chosen.error}>
          <Field label="Name">
            <TextInput ariaLabel="Name" value={s.name} onChange={(name) => s.patch({ name })} placeholder="A name" />
          </Field>
          <FontPicker fontId={s.fontId} fontLabel={s.fontLabel} onChange={(fontId, fontLabel) => s.patch({ fontId, fontLabel })} onProblem={problem} />
          <p className="m-0 text-[12px] leading-snug text-faint">A bold, rounded font makes letters that last: thin parts break off in small hands.</p>
          <Field label="Letter height" hint="Of the capitals.">
            <NumberInput ariaLabel="Letter height" value={s.height} onChange={(height) => s.patch({ height })} min={15} max={300} {...num} />
          </Field>
          <Segmented
            ariaLabel="Letters"
            value={s.spacing}
            onChange={(spacing: LetterSpacing) => s.patch({ spacing })}
            options={[
              { value: 'touching', label: 'Touching', title: 'The letters run into each other, so the name reads as one shape' },
              { value: 'apart', label: 'Apart', title: 'Board between the letters, each in its own pocket' }
            ]}
          />
          {s.spacing === 'touching' ? (
            <Field label="Into each other" hint="How far each letter runs into the next. Where they overlap, the later letter is whole.">
              <NumberInput ariaLabel="Overlap" value={s.overlap} onChange={(overlap) => s.patch({ overlap })} min={0.5} max={20} {...num} />
            </Field>
          ) : (
            <Field label="Between" hint="Board left between the letters.">
              <NumberInput ariaLabel="Gap" value={s.gap} onChange={(gap) => s.patch({ gap })} min={1} max={50} {...num} />
            </Field>
          )}
          <Field label="Loose parts" hint="Of a letter that stands apart, such as the dot of an i.">
            <Segmented
              ariaLabel="Loose parts"
              value={s.loose}
              onChange={(loose: LoosePart) => s.patch({ loose })}
              options={[
                { value: 'join', label: 'Join them' },
                { value: 'drop', label: 'Leave out' }
              ]}
            />
          </Field>
          {s.loose === 'join' && (
            <Field label="Bar" hint="Width of the bar that joins them.">
              <NumberInput ariaLabel="Bar width" value={s.bridge} onChange={(bridge) => s.patch({ bridge })} min={2} max={20} {...num} />
            </Field>
          )}
        </PanelSection>

        <PanelSection id="name-puzzle.board" title="2. Board">
          <Segmented
            ariaLabel="Board"
            value={s.board}
            onChange={(board: BoardShape) => s.patch({ board })}
            options={[
              { value: 'rectangle', label: 'Rectangle' },
              { value: 'shaped', label: 'Round the name' }
            ]}
          />
          <Field label="Round the letters" hint="Board left round the name.">
            <NumberInput ariaLabel="Board margin" value={s.margin} onChange={(margin) => s.patch({ margin })} min={5} max={80} {...num} />
          </Field>
          {s.board === 'rectangle' && (
            <Field label="Corners">
              <NumberInput ariaLabel="Board corners" value={s.corner} onChange={(corner) => s.patch({ corner })} min={0} {...num} />
            </Field>
          )}
          <Field label="Lifting out">
            <Segmented
              ariaLabel="Lifting out"
              value={s.lift}
              onChange={(lift: Lift) => s.patch({ lift })}
              options={[
                { value: 'notches', label: 'Finger notches', title: 'A notch in the board under each letter' },
                { value: 'knobs', label: 'Knobs', title: 'A place marked on each letter for a knob to glue on' },
                { value: 'none', label: 'None' }
              ]}
            />
          </Field>
          {s.lift === 'notches' && (
            <Field label="Notch" hint="Its radius.">
              <NumberInput ariaLabel="Notch radius" value={s.notch} onChange={(notch) => s.patch({ notch })} min={3} max={30} {...num} />
            </Field>
          )}
          {s.lift === 'knobs' && (
            <Field label="Knob" hint="Its diameter, scored on each letter where it goes.">
              <NumberInput ariaLabel="Knob diameter" value={s.knob} onChange={(knob) => s.patch({ knob })} min={4} max={40} {...num} />
            </Field>
          )}
          <Toggle checked={s.engraveBase} onChange={(engraveBase) => s.patch({ engraveBase })} label="The letters engraved on the base, to match them to" />
        </PanelSection>

        <PanelSection id="name-puzzle.material" title="3. Material">
          <Field label="Material" hint="A material measured with the kerf tool brings its kerf.">
            <Select
              ariaLabel="Material"
              width={150}
              value={material ? material.id : ''}
              onChange={(materialId) => s.patch({ materialId })}
              options={[{ value: '', label: 'Typed in' }, ...materials.map((m) => ({ value: m.id, label: `${m.name}, ${mm(m.thickness)} mm` }))]}
            />
          </Field>
          {material ? (
            <p className="m-0 text-[12px] text-faint">Kerf {small(kerf)}, as measured.</p>
          ) : (
            <Field label="Kerf" hint="How much the laser burns away along a cut.">
              <NumberInput ariaLabel="Kerf" value={s.kerf} onChange={(v) => s.patch({ kerf: v })} min={0} max={2} {...fine} />
            </Field>
          )}
          <Field label="Room" hint="Round each letter in its pocket, so small hands can put it back.">
            <NumberInput ariaLabel="Room" value={s.fit} onChange={(fit) => s.patch({ fit })} min={0} max={2} {...fine} />
          </Field>
        </PanelSection>
      </ToolPanel>

      <main className="flex min-w-0 flex-1 flex-col bg-bg">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-2 py-1.5">
          <PanelToggle side="left" />
          <span className="text-[12.5px] text-muted">{puzzle ? `${puzzle.pieces.length} letters` : ''}</span>
          <div className="ml-auto">
            <PanelToggle side="right" />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {puzzle && picture && b && (
            <FlatPreview
              group={picture}
              bounds={b}
              ariaLabel="The name puzzle"
              caption={`${u.num(b.width, dd)} × ${u.fmt(b.height, dd)}`}
              legend={
                <>
                  <LegendItem color={CUT_COLOR}>letters and pocket</LegendItem>
                  <LegendItem color={CUT_LAST_COLOR}>board, cut last</LegendItem>
                  {s.lift === 'knobs' && <LegendItem color={SCORE_COLOR}>knobs</LegendItem>}
                </>
              }
            />
          )}
          {!puzzle && <div className="flex h-full items-center justify-center px-8 text-center text-muted">{error ?? (chosen.loading || !s.fontId ? 'Opening the font…' : 'Type a name.')}</div>}
        </div>
      </main>

      <ToolPanel side="right" label="Bed and save">
        <PanelSection id="name-puzzle.bed" title="4. Bed">
          <Field label="Bed" hint="The board is checked against it.">
            <Select
              ariaLabel="Bed"
              value={s.bed}
              onChange={(v: BedPreset) => s.patch({ bed: v })}
              options={[
                ...Object.entries(BED_PRESETS).map(([value, p]) => ({ value: value as BedPreset, label: `${p.label} (${p.bed.width} × ${p.bed.height} mm)` })),
                { value: 'custom' as BedPreset, label: 'Other size' }
              ]}
              width={210}
            />
          </Field>
          {s.bed === 'custom' && (
            <>
              <Field label="Bed width">
                <NumberInput ariaLabel="Bed width" value={s.sheetWidth} onChange={(sheetWidth) => s.patch({ sheetWidth })} min={20} {...num} />
              </Field>
              <Field label="Bed depth">
                <NumberInput ariaLabel="Bed depth" value={s.sheetHeight} onChange={(sheetHeight) => s.patch({ sheetHeight })} min={20} {...num} />
              </Field>
            </>
          )}
        </PanelSection>

        <PanelSection id="name-puzzle.save" title="5. Check and save" problem={!!error || !fits}>
          {error && <Note tone="bad">{error}</Note>}
          {built && 'missing' in built && built.missing.length > 0 && <Note tone="warn">The font has no {built.missing.join(' ')}: left out.</Note>}
          {puzzle && b && (
            <div data-name-puzzle={puzzle.pieces.length} className="flex flex-col gap-1">
              <Readout label="Board" value={`${u.num(b.width, dd)} × ${u.fmt(b.height, dd)}`} />
              <Readout label="Letters" value={puzzle.pieces.map((q) => q.char).join(' ')} />
            </div>
          )}
          {!fits && <Note tone="bad">The board does not fit the bed, either way round. Make the letters smaller or choose a larger bed.</Note>}
          {[...new Set(puzzle?.warnings ?? [])].map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          <Button full variant="primary" disabled={!puzzle} onClick={() => void save()}>
            <Download size={14} /> Save 3 files…
          </Button>
          <p className="m-0 text-[12px] leading-snug text-faint">
            The board with the pocket cut through, the letters (from the same or another colour of wood) and the base under the board. Glue the board on the base, with the middles of letters such as O
            and A in their places, and sand the letters' edges smooth.
          </p>
          {message && (
            <p role="status" className={`m-0 text-[12px] ${message.tone === 'good' ? 'text-good' : 'text-bad'}`}>
              {message.text}
            </p>
          )}
        </PanelSection>
      </ToolPanel>
    </div>
  )
}
