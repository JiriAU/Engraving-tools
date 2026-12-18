import { Download } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useMaterials } from '../../app/materials'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { PART_GAP, STAND_COLORS, STEADY_DEGREES, type Stand, type StandOptions, type StandSheet, type StandStyle, makeStand, sideViewDrawing, standSheets } from '../../core/stands/stand'
import { transformGroup } from '../../core/svg/document'
import { CUT_COLOR } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import { translate } from '../../core/svg/transform'
import type { FlatGroup, Rect } from '../../core/svg/types'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, Stat, Toggle } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { useStand } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]

const STYLES: Record<StandStyle, { label: string; about: string; file: string }> = {
  base: { label: 'Base', about: 'A flat base with a slot. The sign stands upright in it, whole or by a tongue.', file: 'slotted base' },
  feet: { label: 'Feet', about: 'Two feet that the sign drops into, crosswise. The slots can lean back.', file: 'feet' },
  easel: { label: 'Easel', about: 'Two sides joined by a bar. The sign stands on a shelf and leans against the back rests, so it needs no slot.', file: 'easel' },
  tongue: { label: 'Bought base', about: 'For a base that was bought, such as a lit one for acrylic: the sign as a blank with a tongue that fits its slot.', file: 'sign' }
}

function mm(v: number): string {
  return String(+v.toFixed(2))
}

interface Built {
  stand: Stand
  sheets: StandSheet[]
  /** every sheet in one drawing, one under the other */
  parts: { group: FlatGroup; bounds: Rect }
  side: { group: FlatGroup; bounds: Rect } | null
}

export function StandMakerTool(): ReactNode {
  const s = useStand()
  const u = useAppUnits()
  const materials = useMaterials((m) => m.materials)
  const loadMaterials = useMaterials((m) => m.load)
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [view, setView] = useState<'parts' | 'side'>('side')

  useEffect(() => {
    void loadMaterials()
  }, [loadMaterials])

  const material = materials.find((m) => m.id === s.materialId) ?? null
  const thickness = material ? material.thickness : s.thickness
  const kerf = material ? (material.kerfX + material.kerfY) / 2 : s.kerf

  const options: StandOptions = useMemo(
    () => ({
      style: s.style,
      sign: { width: s.signWidth, height: s.signHeight, thickness: s.signThickness },
      lean: s.lean,
      material: { thickness, kerf },
      fit: s.fit,
      base: { margin: s.baseMargin, depth: s.baseDepth, radius: s.baseRadius, tongue: s.tongue, tongueLength: s.tongueLength, layers: s.layers },
      feet: { depth: s.footDepth, height: s.footHeight, slotDepth: s.slotDepth },
      easel: { depth: s.easelDepth, restHeight: s.restHeight, spacing: s.spacing },
      bought: { slotLength: s.boughtLength, slotWidth: s.boughtWidth, slotDepth: s.boughtDepth, clearance: s.clearance, radius: s.cornerRadius }
    }),
    // every setting takes part
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(s), thickness, kerf]
  )

  const built = useMemo((): Built | { error: string } => {
    try {
      const stand = makeStand(options)
      const sheets = standSheets(stand)
      let y = 0
      let width = 0
      const children = sheets.map((sheet) => {
        const moved = transformGroup(sheet.group, translate(0, y))
        y += sheet.page.height + PART_GAP
        width = Math.max(width, sheet.page.width)
        return moved
      })
      return { stand, sheets, parts: { group: { type: 'group', children }, bounds: { x: 0, y: 0, width, height: y - PART_GAP } }, side: stand.side ? sideViewDrawing(stand.side) : null }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }, [options])
  const ok = 'error' in built ? null : built
  const showSide = view === 'side' && !!ok?.side

  const save = async (): Promise<void> => {
    if (!ok) return
    setMessage(null)
    const file = (sheet: StandSheet): { name: string; data: string } => {
      const parts = ok.stand.parts.filter((p) => p.of === sheet.of)
      const list = parts.map((p) => `${p.count} x ${p.name.toLowerCase()}`).join(', ')
      const slot = sheet.of === 'stand' && ok.stand.slot !== null ? ` Slots are drawn ${mm(ok.stand.slot)} mm wide, for a kerf of ${mm(kerf)} mm.` : ''
      return {
        name: sheet.of === 'stand' ? `stand ${STYLES[s.style].file}.svg` : 'sign with tongue.svg',
        data: serializeSvg(sheet.group, {
          widthMm: sheet.page.width,
          heightMm: sheet.page.height,
          toCanvas: translate(-sheet.page.x, -sheet.page.y),
          dpi: LASER_DPI,
          title: sheet.of === 'stand' ? `Stand: ${STYLES[s.style].label.toLowerCase()}` : 'Sign with a tongue',
          comment:
            sheet.of === 'stand'
              ? `A stand for a sign ${mm(s.signWidth)} x ${mm(s.signHeight)} mm, ${mm(s.signThickness)} mm thick: ${list}. The red lines are cut from material ${mm(thickness)} mm thick.${slot}`
              : `The outline of the sign, ${mm(s.signWidth)} x ${mm(s.signHeight)} mm, with the tongue that goes into the base. The red line is cut. Put the artwork on it in your drawing program.`
        })
      }
    }
    try {
      const files = ok.sheets.map(file)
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
  const leans = s.style === 'feet' || s.style === 'easel'
  const tip = ok?.stand.tip ?? null

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Stand, sign and sizes">
        <PanelSection id="stand-maker.style" title="1. Stand">
          <Segmented
            full
            ariaLabel="Stand"
            value={s.style}
            onChange={(style) => s.patch({ style })}
            options={(Object.keys(STYLES) as StandStyle[]).map((value) => ({ value, label: STYLES[value].label, title: STYLES[value].about }))}
          />
          <p className="m-0 text-[12.5px] leading-snug text-muted">{STYLES[s.style].about}</p>
        </PanelSection>

        <PanelSection id="stand-maker.sign" title="2. Sign">
          <Field label="Width">
            <NumberInput ariaLabel="Sign width" value={s.signWidth} onChange={(signWidth) => s.patch({ signWidth })} min={1} {...num} />
          </Field>
          <Field label="Height">
            <NumberInput ariaLabel="Sign height" value={s.signHeight} onChange={(signHeight) => s.patch({ signHeight })} min={1} {...num} />
          </Field>
          <Field label="Thickness" hint="Measure it: a sheet sold as 3 mm is seldom exactly that.">
            <NumberInput ariaLabel="Sign thickness" value={s.signThickness} onChange={(signThickness) => s.patch({ signThickness })} min={0.1} {...fine} />
          </Field>
          {leans && (
            <Field label="Lean" hint={s.style === 'easel' ? 'How far the sign leans back from upright. An easel needs 5° or more.' : 'How far the sign leans back from upright. 0 stands it straight.'}>
              <NumberInput ariaLabel="Lean" value={s.lean} onChange={(lean) => s.patch({ lean })} min={0} max={35} step={1} decimals={0} unit="°" />
            </Field>
          )}
        </PanelSection>

        <PanelSection id="stand-maker.material" title={s.style === 'tongue' ? '3. Material of the sign' : '3. Material of the stand'}>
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
              {s.style === 'tongue' ? '' : `${u.fmt(material.thickness, d)} thick, `}kerf {small(kerf)}, as measured.
            </p>
          ) : (
            <>
              {s.style !== 'tongue' && (
                <Field label="Thickness">
                  <NumberInput ariaLabel="Material thickness" value={s.thickness} onChange={(v) => s.patch({ thickness: v })} min={0.1} {...fine} />
                </Field>
              )}
              <Field label="Kerf" hint="How much wider a cut slot comes out than it is drawn.">
                <NumberInput ariaLabel="Kerf" value={s.kerf} onChange={(v) => s.patch({ kerf: v })} min={0} max={2} {...fine} />
              </Field>
            </>
          )}
          {s.style !== 'tongue' && (
            <Field label="Fit" hint="0 makes the slots snug. A little more makes them looser; less than 0 tighter.">
              <NumberInput ariaLabel="Fit" value={s.fit} onChange={(fit) => s.patch({ fit })} min={-1} max={1} {...fine} />
            </Field>
          )}
        </PanelSection>

        <PanelSection id="stand-maker.sizes" title="4. Sizes">
          {s.style === 'base' && (
            <>
              <Field label="Depth" hint="Front to back.">
                <NumberInput ariaLabel="Base depth" value={s.baseDepth} onChange={(baseDepth) => s.patch({ baseDepth })} min={5} {...num} />
              </Field>
              <Field label="Base beyond the slot" hint="At each end.">
                <NumberInput ariaLabel="Base beyond the slot" value={s.baseMargin} onChange={(baseMargin) => s.patch({ baseMargin })} min={0} {...num} />
              </Field>
              <Field label="Corner radius">
                <NumberInput ariaLabel="Corner radius" value={s.baseRadius} onChange={(baseRadius) => s.patch({ baseRadius })} min={0} {...num} />
              </Field>
              <Field label="Bases glued together" hint="Each one makes the slot deeper by its thickness.">
                <Segmented
                  ariaLabel="Bases glued together"
                  value={String(s.layers)}
                  onChange={(n) => s.patch({ layers: Number(n) })}
                  options={[
                    { value: '1', label: '1' },
                    { value: '2', label: '2' },
                    { value: '3', label: '3' }
                  ]}
                />
              </Field>
              <Toggle checked={s.tongue} onChange={(tongue) => s.patch({ tongue })} label="The sign has a tongue" />
              {s.tongue ? (
                <Field label="Tongue length" hint="The slot is this long, so the base can be shorter than the sign. The sign is saved as a blank with its tongue.">
                  <NumberInput ariaLabel="Tongue length" value={s.tongueLength} onChange={(tongueLength) => s.patch({ tongueLength })} min={1} {...num} />
                </Field>
              ) : (
                <p className="m-0 text-[12px] leading-snug text-faint">The whole sign stands in the slot, which is as long as the sign is wide.</p>
              )}
            </>
          )}
          {s.style === 'feet' && (
            <>
              <Field label="Depth" hint="Front to back.">
                <NumberInput ariaLabel="Foot depth" value={s.footDepth} onChange={(footDepth) => s.patch({ footDepth })} min={5} {...num} />
              </Field>
              <Field label="Height">
                <NumberInput ariaLabel="Foot height" value={s.footHeight} onChange={(footHeight) => s.patch({ footHeight })} min={5} {...num} />
              </Field>
              <Field label="Slot depth" hint="How deep the sign sits in a foot.">
                <NumberInput ariaLabel="Slot depth" value={s.slotDepth} onChange={(slotDepth) => s.patch({ slotDepth })} min={1} {...num} />
              </Field>
              <p className="m-0 text-[12px] leading-snug text-faint">Put the feet about a fifth of the sign's width in from each end.</p>
            </>
          )}
          {s.style === 'easel' && (
            <>
              <Field label="Depth" hint="Front to back.">
                <NumberInput ariaLabel="Easel depth" value={s.easelDepth} onChange={(easelDepth) => s.patch({ easelDepth })} min={5} {...num} />
              </Field>
              <Field label="Back rest height" hint="Its top above the table.">
                <NumberInput ariaLabel="Back rest height" value={s.restHeight} onChange={(restHeight) => s.patch({ restHeight })} min={5} {...num} />
              </Field>
              <Field label="Sides apart" hint="The bar that joins them is this long and a little more.">
                <NumberInput ariaLabel="Sides apart" value={s.spacing} onChange={(spacing) => s.patch({ spacing })} min={5} {...num} />
              </Field>
            </>
          )}
          {s.style === 'tongue' && (
            <>
              <Field label="Slot length">
                <NumberInput ariaLabel="Slot length" value={s.boughtLength} onChange={(boughtLength) => s.patch({ boughtLength })} min={1} {...num} />
              </Field>
              <Field label="Slot width" hint="Across the slot. It is checked against the thickness of the sign.">
                <NumberInput ariaLabel="Slot width" value={s.boughtWidth} onChange={(boughtWidth) => s.patch({ boughtWidth })} min={0.1} {...fine} />
              </Field>
              <Field label="Slot depth" hint="How far the sign goes down into the base.">
                <NumberInput ariaLabel="Slot depth" value={s.boughtDepth} onChange={(boughtDepth) => s.patch({ boughtDepth })} min={0.5} {...num} />
              </Field>
              <Field label="Play at the ends" hint="The tongue is shorter than the slot by this much.">
                <NumberInput ariaLabel="Play at the ends" value={s.clearance} onChange={(clearance) => s.patch({ clearance })} min={0} {...fine} />
              </Field>
              <Field label="Top corners" hint="Radius of the sign's top corners.">
                <NumberInput ariaLabel="Top corners" value={s.cornerRadius} onChange={(cornerRadius) => s.patch({ cornerRadius })} min={0} {...num} />
              </Field>
            </>
          )}
        </PanelSection>

        <PanelSection id="stand-maker.save" title="5. Check and save" problem={!ok}>
          {'error' in built && <Note tone="bad">{built.error}</Note>}
          {ok && tip && (
            <Stat
              label="Tilt before it falls"
              value={`${Math.max(0, tip.forward).toFixed(0)}° forward, ${Math.max(0, tip.back).toFixed(0)}° back`}
              sub={Math.min(tip.forward, tip.back) >= STEADY_DEGREES ? 'Stands steadily.' : `Under ${STEADY_DEGREES}° it falls over easily.`}
            />
          )}
          {ok?.stand.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          {ok && (
            <div className="flex flex-col gap-1">
              {ok.stand.parts.map((p) => (
                <Readout key={p.name} label={`${p.count} × ${p.name.toLowerCase()}`} value={`${u.num(p.width, d)} × ${u.fmt(p.height, d)}`} />
              ))}
              {ok.stand.slot !== null && <Readout label="Slots drawn" value={`${small(ok.stand.slot)} wide`} />}
            </div>
          )}
          <Button full variant="primary" disabled={!ok} onClick={() => void save()}>
            <Download size={14} /> {ok && ok.sheets.length > 1 ? `Save ${ok.sheets.length} files…` : 'Save the parts'}
          </Button>
          <p className="m-0 text-[12px] leading-snug text-faint">
            {s.style === 'tongue'
              ? 'The file holds the outline of the sign in red, to cut. Put your artwork on it in your drawing program.'
              : 'Everything red is cut. Try the fit on one part before cutting the rest: a slot that is too tight or too loose is put right with Fit.'}
          </p>
          {message && (
            <p role="status" className={`m-0 text-[12px] ${message.tone === 'good' ? 'text-good' : 'text-bad'}`}>
              {message.text}
            </p>
          )}
        </PanelSection>
      </ToolPanel>

      <main className="flex min-w-0 flex-1 flex-col bg-bg">
        <div className="flex min-h-11 shrink-0 items-center gap-3 border-b border-line px-2 py-1.5">
          <PanelToggle side="left" />
          {ok?.side ? (
            <Segmented
              ariaLabel="Show"
              value={view}
              onChange={setView}
              options={[
                { value: 'side', label: 'From the side', title: 'The stand with the sign in it' },
                { value: 'parts', label: 'Parts', title: 'The lines to cut' }
              ]}
            />
          ) : (
            <span className="text-muted">The parts to cut</span>
          )}
        </div>
        <div className="min-h-0 flex-1">
          {ok && showSide && ok.side && (
            <FlatPreview
              group={ok.side.group}
              bounds={ok.side.bounds}
              ariaLabel="The stand from the side"
              caption={`Sign ${u.num(s.signWidth, d)} × ${u.fmt(s.signHeight, d)}${leans ? `, leaning ${s.lean}°` : ''}`}
              legend={
                <>
                  <LegendItem color={STAND_COLORS.stand}>stand</LegendItem>
                  <LegendItem color={STAND_COLORS.sign}>sign</LegendItem>
                  <LegendItem color={STAND_COLORS.balance}>where its weight comes down</LegendItem>
                </>
              }
            />
          )}
          {ok && !showSide && (
            <FlatPreview
              group={ok.parts.group}
              bounds={ok.parts.bounds}
              ariaLabel="The parts to cut"
              caption={ok.stand.parts.map((p) => `${p.count} × ${p.name.toLowerCase()}`).join(', ')}
              legend={<LegendItem color={CUT_COLOR}>cut</LegendItem>}
            />
          )}
          {!ok && <div className="flex h-full items-center justify-center px-8 text-center text-muted">{'error' in built ? built.error : ''}</div>}
        </div>
      </main>
    </div>
  )
}
