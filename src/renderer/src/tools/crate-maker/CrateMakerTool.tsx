import { Download } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useMaterials } from '../../app/materials'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { type Crate, type CrateOptions, type HandlePlace, type SlatPlace, assemble, makeCrate, stackHeight } from '../../core/crate/crate'
import { type CrateSheets, crateFileNames, cratePieces, crateSheets, sheetsPreview } from '../../core/crate/sheets'
import { BED_PRESETS, type BedPreset } from '../../core/jig/layout'
import { CUT_COLOR } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, Stat, Toggle } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { Crate3D } from './Crate3D'
import { useCrate } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]
/** Kept free along the edges of a sheet, and between two parts. */
const MARGIN = 5
const GAP = 4
const MOST_CRATES = 20
/** The most crates shown stacked in 3D. */
const SHOWN = 4

const HANDLES: Record<HandlePlace, { label: string; about: string }> = {
  none: { label: 'None', about: 'No hand holes.' },
  ends: { label: 'Ends', about: 'A hand hole near the top of each end.' },
  all: { label: 'All four', about: 'A hand hole near the top of every wall.' }
}

const SLATS: Record<SlatPlace, { label: string; about: string }> = {
  none: { label: 'Solid', about: 'Solid walls.' },
  sides: { label: 'Sides', about: 'The two long sides are boards with gaps between them, as on a fruit crate. The ends stay solid.' },
  all: { label: 'All four', about: 'Every wall is boards with gaps between them.' }
}

function mm(v: number): string {
  return String(+v.toFixed(2))
}

export function CrateMakerTool(): ReactNode {
  const s = useCrate()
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
  const crates = Math.max(1, Math.min(MOST_CRATES, Math.round(s.crates)))

  const options: CrateOptions = useMemo(
    () => ({
      length: s.length,
      width: s.width,
      height: s.height,
      measure: s.measure,
      material: { thickness, kerf },
      fit: s.fit,
      finger: s.finger,
      stacking: s.stacking,
      lid: s.lid,
      handles: s.handles,
      handle: { width: s.handleWidth, height: s.handleHeight, fromTop: s.handleFromTop },
      slats: s.slats,
      slatCount: s.slatCount,
      slatGap: s.slatGap
    }),
    [s.length, s.width, s.height, s.measure, thickness, kerf, s.fit, s.finger, s.stacking, s.lid, s.handles, s.handleWidth, s.handleHeight, s.handleFromTop, s.slats, s.slatCount, s.slatGap]
  )

  const built = useMemo((): { crate: Crate } | { error: string } => {
    try {
      return { crate: makeCrate(options) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }, [options])
  const crate = 'crate' in built ? built.crate : null

  const laid = useMemo((): { made: CrateSheets } | { error: string } | null => {
    if (!crate) return null
    try {
      return { made: crateSheets(cratePieces(crate, crates, kerf, s.fit), { width: sheet.width, height: sheet.height, margin: MARGIN, gap: GAP }) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }, [crate, crates, kerf, s.fit, sheet.width, sheet.height])
  const made = laid && 'made' in laid ? laid.made : null
  const preview = useMemo(() => (made ? sheetsPreview(made) : null), [made])

  const show = s.show === 'stack' && !s.stacking ? 'one' : s.show
  const placed = useMemo(() => {
    if (!crate) return []
    const { length: L, width: W, height: H } = crate.outside
    if (show === 'apart') return assemble(crate, 1, s.lid, Math.max(20, 0.25 * Math.min(L, W)))
    if (show === 'stack') return assemble(crate, Math.max(2, Math.min(SHOWN, crates)), s.lid)
    return assemble(crate, 1, s.lid, 0, 0.35 * H)
  }, [crate, show, crates, s.lid])

  const error = 'error' in built ? built.error : laid && 'error' in laid ? laid.error : null

  const save = async (): Promise<void> => {
    if (!crate || !made) return
    setMessage(null)
    const o = crate.outside
    const i = crate.inside
    const names = crateFileNames(made.sheets.length)
    const files = made.sheets.map((sh, k) => ({
      name: names[k],
      data: serializeSvg(sh.group, {
        widthMm: sh.page.width,
        heightMm: sh.page.height,
        toCanvas: IDENTITY,
        dpi: LASER_DPI,
        title: made.sheets.length > 1 ? `Crate parts, sheet ${k + 1} of ${made.sheets.length}` : 'Crate parts',
        comment:
          `Parts for ${crates === 1 ? 'a stackable crate' : `${crates} stackable crates`}, ${mm(o.length)} x ${mm(o.width)} x ${mm(o.height)} mm outside ` +
          `(${mm(i.length)} x ${mm(i.width)} x ${mm(i.height)} mm inside), from material ${mm(thickness)} mm thick. ` +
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

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Crate">
        <PanelSection id="crate-maker.size" title="1. Size">
          <Field label="Measured" hint="Inside is what fits in it; outside is the room it takes.">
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
          <Field label="Width">
            <NumberInput ariaLabel="Width" value={s.width} onChange={(width) => s.patch({ width })} min={1} {...num} />
          </Field>
          <Field label="Height" hint={s.stacking ? 'Without the stacking tabs, which go into the crate above.' : undefined}>
            <NumberInput ariaLabel="Height" value={s.height} onChange={(height) => s.patch({ height })} min={1} {...num} />
          </Field>
          {crate && (
            <p className="m-0 text-[12px] leading-snug text-faint">
              {other === 'outside' ? 'Outside' : 'Inside'}: {size3(crate[other])}. Holds {crate.litres.toFixed(1)} litres.
            </p>
          )}
        </PanelSection>

        <PanelSection id="crate-maker.material" title="2. Material and joints">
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

        <PanelSection id="crate-maker.stacking" title="3. Stacking and lid">
          <Toggle checked={s.stacking} onChange={(stacking) => s.patch({ stacking })} label="Stacking tabs" />
          <p className="m-0 text-[12px] leading-snug text-faint">
            {s.stacking
              ? 'Tabs on top of the walls go up into pockets under the crate above, so a stack cannot slide apart. The walls stand on each other and carry the weight.'
              : 'Without tabs the crates still stand on each other, but can slide.'}
          </p>
          <Toggle checked={s.lid} onChange={(lid) => s.patch({ lid })} label="A lid for the top crate" />
          {s.lid && (
            <p className="m-0 text-[12px] leading-snug text-faint">
              {s.stacking
                ? 'Notches in its edges take the tabs of the crate it lies on.'
                : 'A plate glued under it drops inside the walls and keeps it in place.'}
              {s.handles !== 'none' ? ' It has a hand hole in the middle.' : ''}
            </p>
          )}
        </PanelSection>

        <PanelSection id="crate-maker.handles" title="4. Hand holes">
          <Segmented
            full
            ariaLabel="Hand holes"
            value={s.handles}
            onChange={(handles) => s.patch({ handles })}
            options={(Object.keys(HANDLES) as HandlePlace[]).map((value) => ({ value, label: HANDLES[value].label, title: HANDLES[value].about }))}
          />
          {s.handles !== 'none' && (
            <>
              <Field label="Width">
                <NumberInput ariaLabel="Hand hole width" value={s.handleWidth} onChange={(handleWidth) => s.patch({ handleWidth })} min={1} {...num} />
              </Field>
              <Field label="Height">
                <NumberInput ariaLabel="Hand hole height" value={s.handleHeight} onChange={(handleHeight) => s.patch({ handleHeight })} min={1} {...num} />
              </Field>
              <Field label="Below the top" hint="The material left above the hole, which carries the load.">
                <NumberInput ariaLabel="Hand hole below the top" value={s.handleFromTop} onChange={(handleFromTop) => s.patch({ handleFromTop })} min={1} {...num} />
              </Field>
            </>
          )}
        </PanelSection>

        <PanelSection id="crate-maker.slats" title="5. Slats">
          <Segmented
            full
            ariaLabel="Slats"
            value={s.slats}
            onChange={(slats) => s.patch({ slats })}
            options={(Object.keys(SLATS) as SlatPlace[]).map((value) => ({ value, label: SLATS[value].label, title: SLATS[value].about }))}
          />
          <p className="m-0 text-[12.5px] leading-snug text-muted">{SLATS[s.slats].about}</p>
          {s.slats !== 'none' && (
            <>
              <Field label="Boards">
                <NumberInput ariaLabel="Boards" value={s.slatCount} onChange={(slatCount) => s.patch({ slatCount: Math.round(slatCount) })} min={2} max={12} step={1} decimals={0} />
              </Field>
              <Field label="Gap between boards">
                <NumberInput ariaLabel="Gap between boards" value={s.slatGap} onChange={(slatGap) => s.patch({ slatGap })} min={2} {...num} />
              </Field>
              {s.handles !== 'none' && <p className="m-0 text-[12px] leading-snug text-faint">The top board is made high enough to hold the hand hole.</p>}
            </>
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
              { value: '3d', label: '3D', title: 'The crate put together' },
              { value: 'sheets', label: 'Sheets', title: 'The parts to cut, on sheets' }
            ]}
          />
          {s.view === '3d' && (
            <Segmented
              ariaLabel="Crates"
              value={show}
              onChange={(v) => s.patch({ show: v })}
              options={[
                { value: 'one' as const, label: 'One', title: 'One crate' },
                ...(s.stacking ? [{ value: 'stack' as const, label: 'Stacked', title: 'Crates on top of each other' }] : []),
                { value: 'apart' as const, label: 'Apart', title: 'The panels pulled apart, to show how they go together' }
              ]}
            />
          )}
          <div className="ml-auto">
            <PanelToggle side="right" />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {crate && s.view === '3d' && <Crate3D panels={placed} thickness={crate.thickness} label="The crate in 3D" />}
          {crate && s.view === 'sheets' && made && preview && (
            <FlatPreview
              group={preview.group}
              bounds={preview.bounds}
              paper="#d5d9df"
              ariaLabel="The parts on sheets"
              caption={`${made.sheets.length} ${made.sheets.length === 1 ? 'sheet' : 'sheets'} of ${u.num(sheet.width, d)} × ${u.fmt(sheet.height, d)}`}
              legend={<LegendItem color={CUT_COLOR}>cut</LegendItem>}
            />
          )}
          {error && (!crate || s.view === 'sheets') && <div className="flex h-full items-center justify-center px-8 text-center text-muted">{error}</div>}
        </div>
      </main>

      <ToolPanel side="right" label="Sheets and save">
        <PanelSection id="crate-maker.sheets" title="6. Crates and sheets">
          <Field label="Crates to cut">
            <NumberInput ariaLabel="Crates to cut" value={crates} onChange={(v) => s.patch({ crates: Math.round(v) })} min={1} max={MOST_CRATES} step={1} decimals={0} />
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
          <p className="m-0 text-[12px] leading-snug text-faint">
            Parts are kept {u.fmt(MARGIN, d)} from the edges and {u.fmt(GAP, d)} apart, and turned where that fits more on a sheet.
          </p>
        </PanelSection>

        <PanelSection id="crate-maker.save" title="7. Check and save" problem={!!error}>
          {error && <Note tone="bad">{error}</Note>}
          {crate && (
            <div className="flex flex-col gap-1">
              <Readout label="Outside" value={size3(crate.outside)} />
              <Readout label="Inside" value={size3(crate.inside)} />
              <Readout label="Holds" value={`${crate.litres.toFixed(1)} litres`} />
              {crates > 1 && <Readout label={`A stack of ${crates}`} value={`${u.fmt(stackHeight(crate, crates, s.lid), d)} high`} />}
              <Readout
                label="Fingers"
                value={crate.fingers.most - crate.fingers.least < 0.05 ? `${u.fmt(crate.fingers.least, d)} wide` : `${u.num(crate.fingers.least, d)} to ${u.fmt(crate.fingers.most, d)}`}
              />
            </div>
          )}
          {crate?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          {crate && (
            <div className="flex flex-col gap-1">
              {crate.panels.map((p) => (
                <Readout
                  key={p.name}
                  label={`${p.perCrate ? p.count * crates : p.count} × ${p.name.toLowerCase()}`}
                  value={`${u.num(p.width, d)} × ${u.fmt(p.height, d)}`}
                />
              ))}
            </div>
          )}
          {made && <Stat label="Sheets" value={`${made.sheets.length}`} sub={`The parts take ${Math.round(made.used * 100)}% of them.`} />}
          <Button full variant="primary" disabled={!made} onClick={() => void save()}>
            <Download size={14} /> {made && made.sheets.length > 1 ? `Save ${made.sheets.length} files…` : 'Save the parts'}
          </Button>
          <p className="m-0 text-[12px] leading-snug text-faint">
            Everything red is cut. Measure the material with the kerf tool first: a joint that comes out too tight or too loose is put right with Fit. Glue the base and the walls together; the tabs stay dry.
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
