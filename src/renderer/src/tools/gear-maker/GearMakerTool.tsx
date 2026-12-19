import { Download, Plus, X } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useMaterials } from '../../app/materials'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { type CrateSheets, crateSheets, sheetsPreview } from '../../core/crate/sheets'
import { type GearOptions, type Gears, gearPieces, makeGears, meshTurns } from '../../core/gears/gears'
import { BED_PRESETS, type BedPreset } from '../../core/jig/layout'
import { regionToCurves } from '../../core/shape/fitCurves'
import type { Region } from '../../core/shape/region'
import { CUT_COLOR, GUIDE_COLOR, cutStyle, guideStyle } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import type { FlatGroup, FlatNode, Rect } from '../../core/svg/types'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, Slider, Stat, Toggle } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { MOST_GEARS, useGearMaker } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]
/** Kept free along the edges of a sheet, and between two parts. */
const MARGIN = 5
const GAP = 4

function mm(v: number): string {
  return String(+v.toFixed(2))
}

/** A region turned and moved, y upward to the picture's y downward. */
function placedPath(region: Region, turn: number, dx: number, dy: number, style: ReturnType<typeof cutStyle>): FlatNode {
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  const moved = region.map((ring) => ring.map((p) => ({ x: dx + p.x * c - p.y * s, y: -(dy + p.x * s + p.y * c) })))
  return { type: 'path', subpaths: regionToCurves(moved), style }
}

/** The train meshing, the first gear turned `turnDeg`, with the plate behind and the rack under the first gear. */
function meshPicture(g: Gears, turnDeg: number): { group: FlatGroup; bounds: Rect } {
  const { turns, rack } = meshTurns(g, (turnDeg * Math.PI) / 180)
  const children: FlatNode[] = []
  if (g.plate) children.push(placedPath(g.plate, 0, 0, 0, guideStyle()))
  g.gears.forEach((gear, i) => children.push(placedPath(gear.face, turns[i], gear.x, 0, cutStyle())))
  if (g.rack) {
    const p = Math.PI * g.module
    const first = g.gears[0]
    // centred under the first gear, its pitch line on the gear's pitch circle
    const x0 = first.x + rack - Math.floor(g.rack.teeth / 2) * p
    children.push(placedPath(g.rack.face, 0, x0, -first.pitch / 2, cutStyle()))
  }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const gear of g.gears) {
    minX = Math.min(minX, gear.x - gear.outside / 2)
    maxX = Math.max(maxX, gear.x + gear.outside / 2)
    minY = Math.min(minY, -gear.outside / 2)
    maxY = Math.max(maxY, gear.outside / 2)
  }
  if (g.rack) {
    const p = Math.PI * g.module
    const first = g.gears[0]
    const x0 = first.x + rack - Math.floor(g.rack.teeth / 2) * p
    minX = Math.min(minX, x0)
    maxX = Math.max(maxX, x0 + g.rack.length)
    maxY = Math.max(maxY, first.pitch / 2 + 1.25 * g.module + g.rack.height)
  }
  const pad = 6
  return { group: { type: 'group', children }, bounds: { x: minX - pad, y: minY - pad, width: maxX - minX + 2 * pad, height: maxY - minY + 2 * pad } }
}

export function GearMakerTool(): ReactNode {
  const s = useGearMaker()
  const u = useAppUnits()
  const materials = useMaterials((m) => m.materials)
  const loadMaterials = useMaterials((m) => m.load)
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)

  useEffect(() => {
    void loadMaterials()
  }, [loadMaterials])

  const material = materials.find((m) => m.id === s.materialId) ?? null
  const kerf = material ? (material.kerfX + material.kerfY) / 2 : s.kerf
  const sheet = s.bed === 'custom' ? { width: s.sheetWidth, height: s.sheetHeight } : BED_PRESETS[s.bed].bed

  const options: GearOptions = useMemo(
    () => ({
      module: s.module,
      pressure: s.pressure,
      backlash: s.backlash,
      gears: s.teeth.map((teeth) => ({ teeth })),
      hole: s.hole,
      rack: s.rack ? { teeth: s.rackTeeth, height: s.rackHeight } : null,
      plateHole: s.plate ? s.plateHole : 0
    }),
    [s.module, s.pressure, s.backlash, s.teeth, s.hole, s.rack, s.rackTeeth, s.rackHeight, s.plate, s.plateHole]
  )
  const built = useMemo((): { gears: Gears } | { error: string } => {
    try {
      return { gears: makeGears(options) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }, [options])
  const gears = 'gears' in built ? built.gears : null
  const picture = useMemo(() => (gears ? meshPicture(gears, s.turn) : null), [gears, s.turn])
  const laid = useMemo((): { made: CrateSheets } | { error: string } | null => {
    if (!gears) return null
    try {
      return { made: crateSheets(gearPieces(gears, kerf), { width: sheet.width, height: sheet.height, margin: MARGIN, gap: GAP }) }
    } catch (e) {
      return { error: e instanceof Error ? e.message.replace('Make the crate smaller', 'Make the gears smaller') : String(e) }
    }
  }, [gears, kerf, sheet.width, sheet.height])
  const made = laid && 'made' in laid ? laid.made : null
  const preview = useMemo(() => (made ? sheetsPreview(made) : null), [made])
  const error = 'error' in built ? built.error : laid && 'error' in laid ? laid.error : null

  const save = async (): Promise<void> => {
    if (!gears || !made) return
    setMessage(null)
    const many = made.sheets.length
    const train = gears.gears.map((g) => g.teeth).join(', ')
    const files = made.sheets.map((sh, k) => ({
      name: many === 1 ? 'gears.svg' : `gears ${k + 1} of ${many}.svg`,
      data: serializeSvg(sh.group, {
        widthMm: sh.page.width,
        heightMm: sh.page.height,
        toCanvas: IDENTITY,
        dpi: LASER_DPI,
        title: many > 1 ? `Gears, sheet ${k + 1} of ${many}` : 'Gears',
        comment:
          `Gears of module ${mm(s.module)} at ${mm(s.pressure)} degrees with ${mm(s.backlash)} mm backlash; teeth ${train}` +
          `${gears.distances.length ? `; centres ${gears.distances.map(mm).join(', ')} mm apart` : ''}. ` +
          `On this sheet: ${sh.parts.map((p) => `${p.count} x ${p.name.toLowerCase()}`).join(', ')}. Drawn larger by half the kerf of ${mm(kerf)} mm.`
      })
    }))
    try {
      if (files.length === 1) {
        const name = await platform.saveFile({ title: 'Save the gears', defaultName: files[0].name, filters: SVG_FILTER, data: files[0].data })
        if (name) setMessage({ tone: 'good', text: `Saved ${name}` })
        return
      }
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
  const setTeeth = (i: number, v: number): void => s.patch({ teeth: s.teeth.map((t, j) => (j === i ? Math.round(v) : t)) })

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Gears">
        <PanelSection id="gear-maker.teeth" title="1. Teeth">
          <Field label="Module" hint="The size of the teeth: the pitch diameter over the number of teeth. Gears that mesh share it.">
            <NumberInput ariaLabel="Module" value={s.module} onChange={(module) => s.patch({ module })} min={0.5} max={20} decimals={2} step={0.25} unit="mm" />
          </Field>
          <Field label="Pressure angle" hint="20° is usual; 25° makes stronger teeth for gears with few of them.">
            <NumberInput ariaLabel="Pressure angle" value={s.pressure} onChange={(pressure) => s.patch({ pressure })} min={14} max={30} decimals={1} step={0.5} unit="°" />
          </Field>
          <Field label="Backlash" hint="Play between the teeth of two gears, so wood gears turn freely.">
            <NumberInput ariaLabel="Backlash" value={s.backlash} onChange={(backlash) => s.patch({ backlash })} min={0} max={2} {...fine} />
          </Field>
        </PanelSection>

        <PanelSection id="gear-maker.train" title="2. Gears">
          <p className="m-0 text-[12.5px] leading-snug text-muted">The gears mesh one after the other, in a row.</p>
          {s.teeth.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Field label={`Gear ${i + 1}`}>
                  <NumberInput ariaLabel={`Gear ${i + 1} teeth`} value={t} onChange={(v) => setTeeth(i, v)} min={6} max={200} step={1} decimals={0} unit="teeth" />
                </Field>
              </div>
              {s.teeth.length > 1 && (
                <button type="button" aria-label={`Take gear ${i + 1} away`} className="text-faint hover:text-bad" onClick={() => s.patch({ teeth: s.teeth.filter((_, j) => j !== i) })}>
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          <Button full disabled={s.teeth.length >= MOST_GEARS} onClick={() => s.patch({ teeth: [...s.teeth, s.teeth[s.teeth.length - 1] ?? 18] })}>
            <Plus size={14} /> Add a gear
          </Button>
          <Field label="Hole" hint="In each gear, for a dowel or a bearing; 0 for none.">
            <NumberInput ariaLabel="Gear hole" value={s.hole} onChange={(hole) => s.patch({ hole })} min={0} {...fine} />
          </Field>
        </PanelSection>

        <PanelSection id="gear-maker.extras" title="3. Plate and rack">
          <Toggle checked={s.plate} onChange={(plate) => s.patch({ plate })} label="A plate with holes for the dowels" />
          {s.plate && (
            <Field label="Plate holes" hint="A little smaller than the gears' holes, so the dowels sit tight in the plate and the gears turn on them.">
              <NumberInput ariaLabel="Plate hole" value={s.plateHole} onChange={(plateHole) => s.patch({ plateHole })} min={1} {...fine} />
            </Field>
          )}
          <Toggle checked={s.rack} onChange={(rack) => s.patch({ rack })} label="A rack for the first gear" />
          {s.rack && (
            <>
              <Field label="Rack teeth">
                <NumberInput ariaLabel="Rack teeth" value={s.rackTeeth} onChange={(v) => s.patch({ rackTeeth: Math.round(v) })} min={2} max={200} step={1} decimals={0} />
              </Field>
              <Field label="Under the teeth" hint="Solid material under the roots.">
                <NumberInput ariaLabel="Rack height" value={s.rackHeight} onChange={(rackHeight) => s.patch({ rackHeight })} min={4} {...num} />
              </Field>
            </>
          )}
        </PanelSection>

        <PanelSection id="gear-maker.material" title="4. Material">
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
            <Field label="Kerf" hint="How much the laser burns away along a cut. Every part is drawn larger by half of it.">
              <NumberInput ariaLabel="Kerf" value={s.kerf} onChange={(v) => s.patch({ kerf: v })} min={0} max={2} {...fine} />
            </Field>
          )}
        </PanelSection>
      </ToolPanel>

      <main className="flex min-w-0 flex-1 flex-col bg-bg">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-2 py-1.5">
          <PanelToggle side="left" />
          <Segmented
            ariaLabel="Show"
            value={s.view}
            onChange={(view) => s.patch({ view })}
            options={[
              { value: 'mesh', label: 'Meshing', title: 'The gears in their places, meshing' },
              { value: 'sheets', label: 'Sheets', title: 'The parts to cut, on sheets' }
            ]}
          />
          {s.view === 'mesh' && (
            <div className="flex w-56 items-center gap-2 text-[12px] text-muted">
              <span>Turn</span>
              <div className="flex-1">
                <Slider ariaLabel="Turn the gears" value={s.turn} min={0} max={360} step={1} onChange={(turn) => s.patch({ turn })} />
              </div>
            </div>
          )}
          <div className="ml-auto">
            <PanelToggle side="right" />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {gears && picture && s.view === 'mesh' && (
            <FlatPreview
              group={picture.group}
              bounds={picture.bounds}
              ariaLabel="The gears meshing"
              caption={gears.gears.length > 1 ? `${gears.gears.map((g) => g.teeth).join(' : ')} teeth` : `${gears.gears[0].teeth} teeth`}
              legend={
                <>
                  <LegendItem color={CUT_COLOR}>cut</LegendItem>
                  {gears.plate && <LegendItem color={GUIDE_COLOR}>plate</LegendItem>}
                </>
              }
            />
          )}
          {gears && s.view === 'sheets' && preview && made && (
            <FlatPreview
              group={preview.group}
              bounds={preview.bounds}
              paper="#d5d9df"
              ariaLabel="The parts on sheets"
              caption={`${made.sheets.length} ${made.sheets.length === 1 ? 'sheet' : 'sheets'} of ${u.num(sheet.width, dd)} × ${u.fmt(sheet.height, dd)}`}
              legend={<LegendItem color={CUT_COLOR}>cut</LegendItem>}
            />
          )}
          {error && (!gears || s.view === 'sheets') && <div className="flex h-full items-center justify-center px-8 text-center text-muted">{error}</div>}
        </div>
      </main>

      <ToolPanel side="right" label="Sheets and save">
        <PanelSection id="gear-maker.sheets" title="5. Sheets">
          <Field label="Sheet" hint="The parts are laid out on sheets this size, one file a sheet.">
            <Select
              ariaLabel="Sheet"
              value={s.bed}
              onChange={(bed: BedPreset) => s.patch({ bed })}
              options={[
                ...Object.entries(BED_PRESETS).map(([value, p]) => ({ value: value as BedPreset, label: `${p.label} (${p.bed.width} × ${p.bed.height} mm)` })),
                { value: 'custom' as BedPreset, label: 'Other size' }
              ]}
              width={210}
            />
          </Field>
          {s.bed === 'custom' && (
            <>
              <Field label="Sheet width">
                <NumberInput ariaLabel="Sheet width" value={s.sheetWidth} onChange={(sheetWidth) => s.patch({ sheetWidth })} min={20} {...num} />
              </Field>
              <Field label="Sheet depth">
                <NumberInput ariaLabel="Sheet depth" value={s.sheetHeight} onChange={(sheetHeight) => s.patch({ sheetHeight })} min={20} {...num} />
              </Field>
            </>
          )}
        </PanelSection>

        <PanelSection id="gear-maker.save" title="6. Check and save" problem={!!error}>
          {error && <Note tone="bad">{error}</Note>}
          {gears && (
            <div data-gears className="flex flex-col gap-1">
              {gears.gears.map((g, i) => (
                <Readout key={i} label={`Gear ${i + 1}, ${g.teeth} teeth`} value={`${u.num(g.pitch, dd)} pitch, ${u.fmt(g.outside, dd)} across`} />
              ))}
              {gears.distances.map((d, i) => (
                <Readout key={`d${i}`} label={`Centres ${i + 1} to ${i + 2}`} value={u.fmt(d, dd)} />
              ))}
              {gears.gears.length > 1 && <Readout label="Ratio" value={`1 : ${+gears.ratio.toFixed(3)}`} title="Turns of the first gear to one of the last" />}
              {gears.rack && <Readout label="Rack" value={`${u.num(gears.rack.length, dd)} long, moves ${u.fmt(Math.PI * gears.gears[0].pitch, dd)} a turn`} />}
            </div>
          )}
          {gears?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          {made && <Stat label="Sheets" value={`${made.sheets.length}`} sub={`The parts take ${Math.round(made.used * 100)}% of them.`} />}
          <Button full variant="primary" disabled={!made} onClick={() => void save()}>
            <Download size={14} /> {made && made.sheets.length > 1 ? `Save ${made.sheets.length} files…` : 'Save the gears'}
          </Button>
          <p className="m-0 text-[12px] leading-snug text-faint">
            Every part is drawn larger by half the kerf, so the teeth come out at their size; the backlash is the play between them. Sand the faces of the teeth lightly where the laser left them
            charred.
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
