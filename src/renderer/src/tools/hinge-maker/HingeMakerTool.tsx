import { Download, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useMaterials } from '../../app/materials'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { type Hinge, type HingeOptions, flexLength, hingeFile, makeHinge, testSpacings, testStripsFile } from '../../core/hinge/hinge'
import { CUT_COLOR, CUT_LAST_COLOR } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, TextInput } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { useKeptHinges } from './kept'
import { useHingeMaker } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]

function mm(v: number): string {
  return String(+v.toFixed(2))
}

/** The panel from the side: flat, round the bend, flat again. */
function SideView(props: { radius: number; angle: number; thickness: number; before: number; after: number }): ReactNode {
  const { radius, thickness: t } = props
  const a = (Math.min(360, Math.max(1, props.angle)) * Math.PI) / 180
  const r = radius + t / 2
  // the bend's middle line: the first flat part along x, then round a centre above it
  const pts: [number, number][] = [[-props.before, 0]]
  const steps = Math.max(8, Math.ceil(props.angle / 5))
  for (let i = 0; i <= steps; i++) {
    const p = (a * i) / steps
    pts.push([r * Math.sin(p), r - r * Math.cos(p)])
  }
  const end = pts[pts.length - 1]
  pts.push([end[0] + props.after * Math.cos(a), end[1] + props.after * Math.sin(a)])
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const pad = Math.max(8, t * 3)
  const box = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad]
  return (
    <svg role="img" aria-label="The bend from the side" viewBox={box.join(' ')} className="h-28 w-full" style={{ transform: 'scaleY(-1)' }}>
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#d9b47e" strokeWidth={t} strokeLinejoin="round" />
      <circle cx={0} cy={r} r={Math.max(0.6, t / 3)} fill="currentColor" className="text-faint" />
    </svg>
  )
}

export function HingeMakerTool(): ReactNode {
  const s = useHingeMaker()
  const u = useAppUnits()
  const materials = useMaterials((m) => m.materials)
  const loadMaterials = useMaterials((m) => m.load)
  const kept = useKeptHinges()
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [keepName, setKeepName] = useState('')
  const [keepNote, setKeepNote] = useState('')

  useEffect(() => {
    void loadMaterials()
    void kept.load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadMaterials])

  const material = materials.find((m) => m.id === s.materialId) ?? null
  const thickness = material ? material.thickness : s.thickness
  const kerf = material ? (material.kerfX + material.kerfY) / 2 : s.kerf

  const options: HingeOptions = useMemo(
    () => ({
      material: { thickness, kerf },
      radius: s.radius,
      angle: s.angle,
      width: s.width,
      before: s.before,
      after: s.after,
      spacing: s.spacing,
      cut: s.cut,
      bridge: s.bridge
    }),
    [thickness, kerf, s.radius, s.angle, s.width, s.before, s.after, s.spacing, s.cut, s.bridge]
  )
  const built = useMemo((): { hinge: Hinge } | { error: string } => {
    try {
      return { hinge: makeHinge(options) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }, [options])
  const hinge = 'hinge' in built ? built.hinge : null
  const error = 'error' in built ? built.error : null
  const spacings = useMemo(() => testSpacings(s.spacing, kerf), [s.spacing, kerf])
  const file = useMemo(() => (hinge ? hingeFile(hinge) : null), [hinge])
  const strips = useMemo(() => (hinge ? testStripsFile(options, spacings) : null), [hinge, options, spacings])
  const shown = s.view === 'strips' ? strips : file

  const sizeNote = `${mm(hinge?.length ?? 0)} x ${mm(s.width)} mm, from material ${mm(thickness)} mm thick, to bend ${mm(s.angle)} degrees round a radius of ${mm(s.radius)} mm`
  const save = async (which: 'panel' | 'strips'): Promise<void> => {
    if (!hinge || !file || !strips) return
    setMessage(null)
    const pattern = `rows ${mm(s.spacing)} mm apart, cuts ${mm(s.cut)} mm long with ${mm(s.bridge)} mm bridges`
    const out =
      which === 'panel'
        ? {
            name: 'living hinge.svg',
            made: file,
            title: 'Living hinge',
            comment: `A panel ${sizeNote}: ${pattern}. The part that bends is ${mm(hinge.flex)} mm long. Cut the red lines first, then the purple outline.`
          }
        : {
            name: 'hinge test strips.svg',
            made: strips,
            title: 'Living hinge test strips',
            comment: `Test strips for ${pattern.replace(`rows ${mm(s.spacing)} mm apart`, `rows ${spacings.map(mm).join(', ')} mm apart`)}, one hole on the strip with the closest rows, two on the next and so on. Each bends ${mm(s.angle)} degrees round ${mm(s.radius)} mm.`
          }
    const data = serializeSvg(out.made.group, { widthMm: out.made.page.width, heightMm: out.made.page.height, toCanvas: IDENTITY, dpi: LASER_DPI, title: out.title, comment: out.comment })
    try {
      const name = await platform.saveFile({ title: which === 'panel' ? 'Save the hinge' : 'Save the test strips', defaultName: out.name, filters: SVG_FILTER, data })
      if (name) setMessage({ tone: 'good', text: `Saved ${name}` })
    } catch (e) {
      setMessage({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const keep = async (): Promise<void> => {
    const name = keepName.trim() || material?.name || ''
    if (!name) {
      setMessage({ tone: 'bad', text: 'Give the material a name to keep the hinge under.' })
      return
    }
    await kept.keep({ material: name, thickness, spacing: s.spacing, cut: s.cut, bridge: s.bridge, radius: s.radius, note: keepNote.trim(), saved: new Date().toISOString().slice(0, 10) })
    setKeepNote('')
    setMessage({ tone: 'good', text: `Kept the hinge for ${name}.` })
  }

  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const fine = { factor: u.factor, unit: u.unit, decimals: u.unit === 'in' ? 4 : 2, step: u.unit === 'in' ? 0.002 : 0.05 }
  const dd = u.unit === 'in' ? 2 : 1
  const small = (v: number): string => `${+(v * u.factor).toFixed(u.unit === 'in' ? 4 : 2)} ${u.unit}`
  const flex = flexLength(s.radius, s.angle, thickness)
  const forThis = kept.hinges.filter((h) => Math.abs(h.thickness - thickness) < 0.3)

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Hinge">
        <PanelSection id="hinge-maker.bend" title="1. The bend">
          <Field label="Radius" hint="Inside the bend.">
            <NumberInput ariaLabel="Bend radius" value={s.radius} onChange={(radius) => s.patch({ radius })} min={0} {...num} />
          </Field>
          <Field label="Angle">
            <NumberInput ariaLabel="Bend angle" value={s.angle} onChange={(angle) => s.patch({ angle })} min={1} max={360} step={5} decimals={0} unit="°" />
          </Field>
          <SideView radius={s.radius} angle={s.angle} thickness={thickness} before={s.before} after={s.after} />
          <p className="m-0 text-[12.5px] leading-snug text-muted">
            The part that bends is {u.fmt(flex, dd)} long: the arc along the middle of the material.
          </p>
        </PanelSection>

        <PanelSection id="hinge-maker.panel" title="2. The panel">
          <Field label="Width" hint="Across the bend, along the cuts.">
            <NumberInput ariaLabel="Panel width" value={s.width} onChange={(width) => s.patch({ width })} min={5} {...num} />
          </Field>
          <Field label="Flat before">
            <NumberInput ariaLabel="Flat before" value={s.before} onChange={(before) => s.patch({ before })} min={0} {...num} />
          </Field>
          <Field label="Flat after">
            <NumberInput ariaLabel="Flat after" value={s.after} onChange={(after) => s.patch({ after })} min={0} {...num} />
          </Field>
        </PanelSection>

        <PanelSection id="hinge-maker.material" title="3. Material">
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
              {u.fmt(material.thickness, dd)} thick, kerf {small(kerf)}, as measured.
            </p>
          ) : (
            <>
              <Field label="Thickness" hint="Thinner material bends rounder.">
                <NumberInput ariaLabel="Material thickness" value={s.thickness} onChange={(v) => s.patch({ thickness: v })} min={0.5} {...fine} />
              </Field>
              <Field label="Kerf" hint="How much the laser burns away along a cut.">
                <NumberInput ariaLabel="Kerf" value={s.kerf} onChange={(v) => s.patch({ kerf: v })} min={0} max={2} {...fine} />
              </Field>
            </>
          )}
        </PanelSection>

        <PanelSection id="hinge-maker.pattern" title="4. Cuts">
          <p className="m-0 text-[12.5px] leading-snug text-muted">
            Rows of straight cuts, every other row shifted half a step. Closer rows, longer cuts and shorter bridges bend tighter but are weaker.
          </p>
          <Field label="Row spacing" hint="From one row of cuts to the next.">
            <NumberInput ariaLabel="Row spacing" value={s.spacing} onChange={(spacing) => s.patch({ spacing })} min={0.3} {...fine} />
          </Field>
          <Field label="Cut length">
            <NumberInput ariaLabel="Cut length" value={s.cut} onChange={(cut) => s.patch({ cut })} min={1} {...num} />
          </Field>
          <Field label="Bridge" hint="The material left between two cuts in a row.">
            <NumberInput ariaLabel="Bridge" value={s.bridge} onChange={(bridge) => s.patch({ bridge })} min={0.3} {...fine} />
          </Field>
          {forThis.length > 0 && (
            <div data-kept-hinges className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-muted">Hinges that bent well in {u.fmt(thickness, dd)} material</span>
              {forThis.map((h) => (
                <div key={h.id} className="flex items-center gap-2 text-[12px]">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate rounded-md border border-line px-2 py-1 text-left hover:border-accent"
                    title={h.note || undefined}
                    onClick={() => s.patch({ spacing: h.spacing, cut: h.cut, bridge: h.bridge })}
                  >
                    {h.material}: rows {mm(h.spacing)}, cuts {mm(h.cut)}, bridges {mm(h.bridge)}, down to {mm(h.radius)} mm
                  </button>
                  <button type="button" aria-label={`Forget the hinge for ${h.material}`} className="text-faint hover:text-bad" onClick={() => void kept.remove(h.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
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
              { value: 'panel', label: 'Panel', title: 'The panel with its hinge' },
              { value: 'strips', label: 'Test strips', title: `${spacings.length} strips with the rows closer and wider apart, to find what bends in your material` }
            ]}
          />
          <div className="ml-auto">
            <PanelToggle side="right" />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {shown && (
            <FlatPreview
              group={shown.group}
              bounds={shown.page}
              ariaLabel={s.view === 'strips' ? 'The test strips' : 'The hinge'}
              caption={`${u.num(shown.page.width, dd)} × ${u.fmt(shown.page.height, dd)}`}
              legend={
                <>
                  <LegendItem color={CUT_COLOR}>cut first</LegendItem>
                  <LegendItem color={CUT_LAST_COLOR}>cut last</LegendItem>
                </>
              }
            />
          )}
          {error && <div className="flex h-full items-center justify-center px-8 text-center text-muted">{error}</div>}
        </div>
      </main>

      <ToolPanel side="right" label="Check and save">
        <PanelSection id="hinge-maker.save" title="5. Check and save" problem={!!error}>
          {error && <Note tone="bad">{error}</Note>}
          {hinge && (
            <div data-hinge className="flex flex-col gap-1">
              <Readout label="Bending part" value={u.fmt(hinge.flex, dd)} />
              <Readout label="Rows of cuts" value={`${hinge.rows}`} />
              <Readout label="Turn for each row" value={`${hinge.perRow.toFixed(1)}°`} />
              <Readout label="Panel" value={`${u.num(hinge.length, dd)} × ${u.fmt(hinge.width, dd)}`} />
            </div>
          )}
          {hinge?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          <Button full variant="primary" disabled={!hinge} onClick={() => void save('panel')}>
            <Download size={14} /> Save the hinge
          </Button>
          <Button full disabled={!hinge} onClick={() => void save('strips')}>
            <Download size={14} /> Save {spacings.length} test strips
          </Button>
          {hinge?.notes.map((n) => (
            <p key={n} className="m-0 text-[12px] leading-snug text-faint">
              {n}
            </p>
          ))}
          {message && (
            <p role="status" className={`m-0 text-[12px] ${message.tone === 'good' ? 'text-good' : 'text-bad'}`}>
              {message.text}
            </p>
          )}
        </PanelSection>

        <PanelSection id="hinge-maker.keep" title="6. Keep what bent well">
          <p className="m-0 text-[12.5px] leading-snug text-muted">
            When a strip or a panel bent without cracking, keep its cuts with the material, to use again. The radius is kept as the tightest it bent round.
          </p>
          <Field label="Material">
            <TextInput ariaLabel="Hinge material" value={keepName} placeholder={material?.name ?? 'Birch plywood'} onChange={setKeepName} />
          </Field>
          <Field label="Note">
            <TextInput ariaLabel="Hinge note" value={keepNote} placeholder="Bent dry, or after steaming" onChange={setKeepNote} />
          </Field>
          <Button full disabled={!hinge} onClick={() => void keep()}>
            Keep this hinge
          </Button>
        </PanelSection>
      </ToolPanel>
    </div>
  )
}
