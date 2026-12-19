import { Download } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useMaterials } from '../../app/materials'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { useBackground } from '../../background/client'
import type { BoxJob } from '../../background/jobs'
import { type BoxKind, type BoxOptions, type LanternPattern, type LidKind, type MadeBox, assembleBox } from '../../core/box/box'
import { BED_PRESETS, type BedPreset } from '../../core/jig/layout'
import { CUT_COLOR } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, Stat } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { Crate3D } from '../crate-maker/Crate3D'
import { switchKind, useBoxMaker } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]
/** Kept free along the edges of a sheet, and between two parts. */
const MARGIN = 5
const GAP = 4
const MOST = 20

const KINDS: Record<BoxKind, { label: string; one: string; many: string; about: string }> = {
  box: { label: 'Box', one: 'box', many: 'boxes', about: 'A closed box: a base and four walls with finger joints, and a lid.' },
  drawers: { label: 'Drawers', one: 'set of drawers', many: 'sets of drawers', about: 'A carcass open at the front, with drawers that slide into it one above the other.' },
  lantern: { label: 'Lantern', one: 'lantern', many: 'lanterns', about: 'A box with a pattern cut through its walls, and a holder for a tea light on the bottom.' }
}

const LIDS: Record<LidKind, { label: string; about: string }> = {
  none: { label: 'None', about: 'An open box, a tray.' },
  lift: { label: 'Lift-off', about: 'A plate on top with a smaller one glued under it, which drops inside the walls and keeps the lid in place.' },
  slide: {
    label: 'Sliding',
    about: 'The lid slides in grooves made of strips glued inside the walls: a rail under it and a lip over it. The front is lower, so the lid slides out over it.'
  }
}

const PATTERNS: Record<LanternPattern, string> = { honeycomb: 'Honeycomb', cells: 'Cells', scales: 'Scales', dots: 'Round holes' }

function mm(v: number): string {
  return String(+v.toFixed(2))
}

export function BoxMakerTool(): ReactNode {
  const s = useBoxMaker()
  const u = useAppUnits()
  const materials = useMaterials((m) => m.materials)
  const loadMaterials = useMaterials((m) => m.load)
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)

  useEffect(() => {
    void loadMaterials()
  }, [loadMaterials])

  const material = materials.find((m) => m.id === s.materialId) ?? null
  const thickness = material ? material.thickness : s.thickness
  const kerf = material ? (material.kerfX + material.kerfY) / 2 : s.kerf
  const sheet = s.bed === 'custom' ? { width: s.sheetWidth, height: s.sheetHeight } : BED_PRESETS[s.bed].bed
  const count = Math.max(1, Math.min(MOST, Math.round(s.count)))
  const words = KINDS[s.kind]

  const options: BoxOptions = useMemo(
    () => ({
      kind: s.kind,
      length: s.length,
      width: s.width,
      height: s.height,
      measure: s.measure,
      material: { thickness, kerf },
      fit: s.fit,
      finger: s.finger,
      lid: s.lid,
      play: s.kind === 'drawers' ? s.drawerPlay : s.lidPlay,
      drawers: s.drawers,
      pull: { width: s.pullWidth, height: s.pullHeight },
      lantern: { pattern: s.pattern, size: s.patternSize, bar: s.bar, border: s.border, top: s.lanternTop, light: s.light }
    }),
    [s.kind, s.length, s.width, s.height, s.measure, thickness, kerf, s.fit, s.finger, s.lid, s.drawerPlay, s.lidPlay, s.drawers, s.pullWidth, s.pullHeight, s.pattern, s.patternSize, s.bar, s.border, s.lanternTop, s.light]
  )
  // a lantern's pattern takes a moment: it is worked out in the background
  const job = useMemo((): BoxJob => ({ options, count, sheet: { width: sheet.width, height: sheet.height, margin: MARGIN, gap: GAP } }), [options, count, sheet.width, sheet.height])
  const worked = useBackground('box', job)
  const box: MadeBox | null = worked.value?.made ?? null
  const laid = worked.value?.sheets ?? null
  const sheets = laid && 'made' in laid ? laid : null
  const error = worked.error ?? (laid && 'error' in laid ? laid.error : null)

  const placed = useMemo(() => {
    if (!box) return []
    const { length: L, width: W } = box.outside
    return assembleBox(box, s.apart ? Math.max(20, 0.3 * Math.min(L, W)) : 0)
  }, [box, s.apart])

  const save = async (): Promise<void> => {
    if (!box || !sheets) return
    setMessage(null)
    const o = box.outside
    const many = sheets.made.sheets.length
    const digits = String(many).length
    const base = s.kind === 'drawers' ? 'drawers' : s.kind
    const names = many <= 1 ? [`${base} parts.svg`] : Array.from({ length: many }, (_, i) => `${base} sheet ${String(i + 1).padStart(digits, '0')} of ${many}.svg`)
    const files = sheets.made.sheets.map((sh, k) => ({
      name: names[k],
      data: serializeSvg(sh.group, {
        widthMm: sh.page.width,
        heightMm: sh.page.height,
        toCanvas: IDENTITY,
        dpi: LASER_DPI,
        title: many > 1 ? `${KINDS[s.kind].label} parts, sheet ${k + 1} of ${many}` : `${KINDS[s.kind].label} parts`,
        comment:
          `Parts for ${count === 1 ? `a ${words.one}` : `${count} ${words.many}`}, ${mm(o.length)} x ${mm(o.width)} x ${mm(o.height)} mm outside, from material ${mm(thickness)} mm thick. ` +
          `On this sheet: ${sh.parts.map((p) => `${p.count} x ${p.name.toLowerCase()}`).join(', ')}. The red lines are cut. ` +
          `Every part is drawn larger all round by half the kerf of ${mm(kerf)} mm${s.fit !== 0 ? `, and smaller by a quarter of the fit of ${mm(s.fit)} mm` : ''}.`
      })
    }))
    try {
      if (files.length === 1) {
        const name = await platform.saveFile({ title: 'Save the parts', defaultName: files[0].name, filters: SVG_FILTER, data: files[0].data })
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
  const d = u.unit === 'in' ? 2 : 1
  const small = (v: number): string => `${+(v * u.factor).toFixed(u.unit === 'in' ? 4 : 2)} ${u.unit}`
  const size3 = (v: { length: number; width: number; height: number }): string => `${u.num(v.length, d)} × ${u.num(v.width, d)} × ${u.fmt(v.height, d)}`
  const other = s.measure === 'inside' ? 'outside' : 'inside'
  const insideIs = s.kind === 'drawers' ? 'the room for the drawers in the carcass' : s.kind === 'box' && s.lid === 'slide' ? 'the room under the lid' : 'what fits in it'

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Box">
        <PanelSection id="box-maker.kind" title="1. What to make">
          <Segmented
            full
            ariaLabel="What to make"
            value={s.kind}
            onChange={(kind) => s.patch(switchKind(s, kind))}
            options={(Object.keys(KINDS) as BoxKind[]).map((value) => ({ value, label: KINDS[value].label, title: KINDS[value].about }))}
          />
          <p className="m-0 text-[12.5px] leading-snug text-muted">{words.about}</p>
        </PanelSection>

        <PanelSection id="box-maker.size" title="2. Size">
          <Field label="Measured" hint={`Inside is ${insideIs}; outside is the room it takes.`}>
            <Segmented
              ariaLabel="Measured"
              value={s.measure}
              onChange={(measure) => s.patch({ measure })}
              options={[
                { value: 'inside', label: 'Inside' },
                { value: 'outside', label: 'Outside' }
              ]}
            />
          </Field>
          <Field label="Length">
            <NumberInput ariaLabel="Length" value={s.length} onChange={(length) => s.patch({ length })} min={1} {...num} />
          </Field>
          <Field label="Width" hint={s.kind === 'drawers' ? 'From the front to the back.' : undefined}>
            <NumberInput ariaLabel="Width" value={s.width} onChange={(width) => s.patch({ width })} min={1} {...num} />
          </Field>
          <Field label="Height">
            <NumberInput ariaLabel="Height" value={s.height} onChange={(height) => s.patch({ height })} min={1} {...num} />
          </Field>
          {box && (
            <p className="m-0 text-[12px] leading-snug text-faint">
              {other === 'outside' ? 'Outside' : 'Inside'}: {size3(box[other])}.
            </p>
          )}
        </PanelSection>

        <PanelSection id="box-maker.material" title="3. Material and joints">
          <Field label="Material" hint="A material measured with the kerf tool brings its thickness and kerf.">
            <Select
              ariaLabel="Material"
              width={150}
              value={material ? material.id : ''}
              onChange={(materialId) => s.patch({ materialId })}
              options={[{ value: '', label: 'Typed in' }, ...materials.map((m) => ({ value: m.id, label: `${m.name}, ${mm(m.thickness)} mm` }))]}
            />
          </Field>
          {material ? (
            <p className="m-0 text-[12px] text-faint">
              {u.fmt(material.thickness, d)} thick, kerf {small(kerf)}, as measured.
            </p>
          ) : (
            <>
              <Field label="Thickness" hint="Measure it: a sheet sold as 3 mm is seldom exactly that.">
                <NumberInput ariaLabel="Material thickness" value={s.thickness} onChange={(v) => s.patch({ thickness: v })} min={0.5} {...fine} />
              </Field>
              <Field label="Kerf" hint="How much the laser burns away along a cut.">
                <NumberInput ariaLabel="Kerf" value={s.kerf} onChange={(v) => s.patch({ kerf: v })} min={0} max={2} {...fine} />
              </Field>
            </>
          )}
          <Field label="Fit" hint="0 makes the joints snug. A little more makes them looser; less than 0 tighter.">
            <NumberInput ariaLabel="Fit" value={s.fit} onChange={(fit) => s.patch({ fit })} min={-1} max={1} {...fine} />
          </Field>
          <Field label="Finger width" hint="About how wide each finger of a joint is. They are evened out along every edge.">
            <NumberInput ariaLabel="Finger width" value={s.finger} onChange={(finger) => s.patch({ finger })} min={1} {...num} />
          </Field>
        </PanelSection>

        {s.kind === 'box' && (
          <PanelSection id="box-maker.lid" title="4. Lid">
            <Segmented
              full
              ariaLabel="Lid"
              value={s.lid}
              onChange={(lid) => s.patch({ lid })}
              options={(Object.keys(LIDS) as LidKind[]).map((value) => ({ value, label: LIDS[value].label, title: LIDS[value].about }))}
            />
            <p className="m-0 text-[12.5px] leading-snug text-muted">{LIDS[s.lid].about}</p>
            {s.lid === 'slide' && (
              <>
                <Field label="Play" hint="Room for the lid in its grooves, so it slides.">
                  <NumberInput ariaLabel="Lid play" value={s.lidPlay} onChange={(lidPlay) => s.patch({ lidPlay })} min={0} max={5} {...fine} />
                </Field>
                <Field label="Finger hole" hint="Width and height of the hole to slide the lid by.">
                  <div className="flex gap-1.5">
                    <NumberInput ariaLabel="Finger hole width" width={86} value={s.pullWidth} onChange={(pullWidth) => s.patch({ pullWidth })} min={1} {...num} />
                    <NumberInput ariaLabel="Finger hole height" width={86} value={s.pullHeight} onChange={(pullHeight) => s.patch({ pullHeight })} min={1} {...num} />
                  </div>
                </Field>
              </>
            )}
          </PanelSection>
        )}

        {s.kind === 'drawers' && (
          <PanelSection id="box-maker.drawers" title="4. Drawers">
            <Field label="Drawers">
              <NumberInput ariaLabel="Drawers" value={s.drawers} onChange={(drawers) => s.patch({ drawers: Math.round(drawers) })} min={1} max={8} step={1} decimals={0} />
            </Field>
            <Field label="Play" hint="Room round each drawer, so it slides. About 1 mm slides well.">
              <NumberInput ariaLabel="Drawer play" value={s.drawerPlay} onChange={(drawerPlay) => s.patch({ drawerPlay })} min={0} max={5} {...fine} />
            </Field>
            <Field label="Finger hole" hint="Width and height of the hole near the top of each front.">
              <div className="flex gap-1.5">
                <NumberInput ariaLabel="Finger hole width" width={86} value={s.pullWidth} onChange={(pullWidth) => s.patch({ pullWidth })} min={1} {...num} />
                <NumberInput ariaLabel="Finger hole height" width={86} value={s.pullHeight} onChange={(pullHeight) => s.patch({ pullHeight })} min={1} {...num} />
              </div>
            </Field>
            {box?.drawer && <p className="m-0 text-[12px] leading-snug text-faint">Each drawer: {size3(box.drawer)} outside.</p>}
          </PanelSection>
        )}

        {s.kind === 'lantern' && (
          <PanelSection id="box-maker.lantern" title="4. Lantern">
            <Field label="Pattern">
              <Select ariaLabel="Pattern" width={150} value={s.pattern} onChange={(pattern: LanternPattern) => s.patch({ pattern })} options={(Object.keys(PATTERNS) as LanternPattern[]).map((value) => ({ value, label: PATTERNS[value] }))} />
            </Field>
            <Field label="Pattern size" hint={s.pattern === 'dots' ? 'From one hole to the next.' : 'How large one cell is.'}>
              <NumberInput ariaLabel="Pattern size" value={s.patternSize} onChange={(patternSize) => s.patch({ patternSize })} min={2} {...num} />
            </Field>
            <Field label="Bars" hint="The material left between two holes.">
              <NumberInput ariaLabel="Bars" value={s.bar} onChange={(bar) => s.patch({ bar })} min={0.5} {...fine} />
            </Field>
            <Field label="Frame" hint="Solid material round the pattern on each wall.">
              <NumberInput ariaLabel="Frame" value={s.border} onChange={(border) => s.patch({ border })} min={1} {...num} />
            </Field>
            <Field label="Top">
              <Segmented
                ariaLabel="Top"
                value={s.lanternTop}
                onChange={(lanternTop) => s.patch({ lanternTop })}
                options={[
                  { value: 'open', label: 'Open' },
                  { value: 'vent', label: 'With a vent', title: 'A top with a round hole to let the heat out' }
                ]}
              />
            </Field>
            <Field label="Tea light hole" hint="A tea light in its cup is about 38 mm across.">
              <NumberInput ariaLabel="Tea light hole" value={s.light} onChange={(light) => s.patch({ light })} min={10} {...num} />
            </Field>
          </PanelSection>
        )}
      </ToolPanel>

      <main className="flex min-w-0 flex-1 flex-col bg-bg">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-2 py-1.5">
          <PanelToggle side="left" />
          <Segmented
            ariaLabel="Show"
            value={s.view}
            onChange={(view) => s.patch({ view })}
            options={[
              { value: '3d', label: '3D', title: `The ${words.one} put together` },
              { value: 'sheets', label: 'Sheets', title: 'The parts to cut, on sheets' }
            ]}
          />
          {s.view === '3d' && (
            <Segmented
              ariaLabel="Parts"
              value={s.apart ? 'apart' : 'together'}
              onChange={(v) => s.patch({ apart: v === 'apart' })}
              options={[
                { value: 'together', label: 'Together' },
                { value: 'apart', label: 'Apart', title: 'The parts pulled apart, to show how they go together' }
              ]}
            />
          )}
          {worked.busy && <span className="text-[12px] text-faint">Working…</span>}
          <div className="ml-auto">
            <PanelToggle side="right" />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {box && s.view === '3d' && <Crate3D panels={placed} thickness={box.thickness} label={`The ${words.one} in 3D`} />}
          {box && s.view === 'sheets' && sheets && (
            <FlatPreview
              group={sheets.preview.group}
              bounds={sheets.preview.bounds}
              paper="#d5d9df"
              ariaLabel="The parts on sheets"
              caption={`${sheets.made.sheets.length} ${sheets.made.sheets.length === 1 ? 'sheet' : 'sheets'} of ${u.num(sheet.width, d)} × ${u.fmt(sheet.height, d)}`}
              legend={<LegendItem color={CUT_COLOR}>cut</LegendItem>}
            />
          )}
          {error && (!box || s.view === 'sheets') && <div className="flex h-full items-center justify-center px-8 text-center text-muted">{error}</div>}
        </div>
      </main>

      <ToolPanel side="right" label="Sheets and save">
        <PanelSection id="box-maker.sheets" title="5. How many and sheets">
          <Field label={`${KINDS[s.kind].label} to cut`}>
            <NumberInput ariaLabel="How many to cut" value={count} onChange={(v) => s.patch({ count: Math.round(v) })} min={1} max={MOST} step={1} decimals={0} />
          </Field>
          <Field label="Sheet" hint="Parts are laid out on sheets this size, one file a sheet.">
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

        <PanelSection id="box-maker.save" title="6. Check and save" problem={!!error}>
          {error && <Note tone="bad">{error}</Note>}
          {box && (
            <div className="flex flex-col gap-1">
              <Readout label="Outside" value={size3(box.outside)} />
              <Readout label="Inside" value={size3(box.inside)} />
              <Readout
                label="Fingers"
                value={box.fingers.most - box.fingers.least < 0.05 ? `${u.fmt(box.fingers.least, d)} wide` : `${u.num(box.fingers.least, d)} to ${u.fmt(box.fingers.most, d)}`}
              />
            </div>
          )}
          {box?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          {box && (
            <div data-box-parts className="flex flex-col gap-1">
              {box.parts.map((p) => (
                <Readout key={p.name} label={`${p.places.length * count} × ${p.name.toLowerCase()}`} value={`${u.num(p.width, d)} × ${u.fmt(p.height, d)}`} />
              ))}
            </div>
          )}
          {sheets && <Stat label="Sheets" value={`${sheets.made.sheets.length}`} sub={`The parts take ${Math.round(sheets.made.used * 100)}% of them.`} />}
          <Button full variant="primary" disabled={!sheets || worked.busy} onClick={() => void save()}>
            <Download size={14} /> {sheets && sheets.made.sheets.length > 1 ? `Save ${sheets.made.sheets.length} files…` : 'Save the parts'}
          </Button>
          {box?.notes.map((n) => (
            <p key={n} className="m-0 text-[12px] leading-snug text-faint">
              {n}
            </p>
          ))}
          <p className="m-0 text-[12px] leading-snug text-faint">
            Everything red is cut. Measure the material with the kerf tool first: a joint that comes out too tight or too loose is put right with Fit.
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
