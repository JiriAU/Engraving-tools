import { ArrowLeftRight, Download } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useApp } from '../../app/appStore'
import { useChosenFont } from '../../app/fonts'
import { useMaterials } from '../../app/materials'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { type CrateSheets, crateSheets, sheetsPreview } from '../../core/crate/sheets'
import { type Frame, type FrameLines, type FrameOptions, type FrameShape, assembleFrame, framePieces, frontFile, makeFrame } from '../../core/frame/frame'
import { BED_PRESETS, type BedPreset } from '../../core/jig/layout'
import { CUT_COLOR, ENGRAVE_COLOR, SCORE_COLOR } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import { setLine } from '../../core/text/line'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, Stat, TextInput } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { FontPicker } from '../../ui/FontPicker'
import { Crate3D } from '../crate-maker/Crate3D'
import { useStand } from '../stand-maker/store'
import { PHOTO_SIZES, useFrameMaker } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
/** Kept free along the edges of a sheet, and between two parts. */
const MARGIN = 5
const GAP = 4
const MOST = 20

const SHAPES: Record<FrameShape, { label: string; about: string }> = {
  rectangle: { label: 'Square corners', about: 'A rectangular window and outside, with square corners.' },
  rounded: { label: 'Rounded', about: 'Rounded corners on the window, and rounder ones outside.' },
  oval: { label: 'Oval', about: 'An oval window and outside; round when the photo is square.' }
}

function mm(v: number): string {
  return String(+v.toFixed(2))
}

export function FrameMakerTool(): ReactNode {
  const s = useFrameMaker()
  const u = useAppUnits()
  const setTool = useApp((a) => a.setTool)
  const patchStand = useStand((st) => st.patch)
  const materials = useMaterials((m) => m.materials)
  const loadMaterials = useMaterials((m) => m.load)
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const chosen = useChosenFont(s.text.trim() ? s.fontId : '')

  useEffect(() => {
    void loadMaterials()
  }, [loadMaterials])

  const material = materials.find((m) => m.id === s.materialId) ?? null
  const thickness = material ? material.thickness : s.thickness
  const kerf = material ? (material.kerfX + material.kerfY) / 2 : s.kerf
  const sheet = s.bed === 'custom' ? { width: s.sheetWidth, height: s.sheetHeight } : BED_PRESETS[s.bed].bed
  const count = Math.max(1, Math.min(MOST, Math.round(s.count)))

  const text = useMemo(() => {
    const words = s.text.trim()
    if (!words || !chosen.font) return null
    return { subpaths: setLine(chosen.font, words, s.textHeight).subpaths, capHeight: s.textHeight }
  }, [s.text, s.textHeight, chosen.font])

  const options: FrameOptions = useMemo(
    () => ({
      photo: { width: s.photoWidth, height: s.photoHeight },
      shape: s.shape,
      border: s.border,
      corner: s.corner,
      overlap: s.overlap,
      play: s.play,
      material: { thickness, kerf },
      glass: s.glass,
      photoStack: s.photoStack,
      hang: s.hang,
      lines: s.lines,
      text
    }),
    [s.photoWidth, s.photoHeight, s.shape, s.border, s.corner, s.overlap, s.play, thickness, kerf, s.glass, s.photoStack, s.hang, s.lines, text]
  )
  const built = useMemo((): { frame: Frame } | { error: string } => {
    try {
      return { frame: makeFrame(options) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }, [options])
  const frame = 'frame' in built ? built.frame : null
  const front = useMemo(() => (frame ? frontFile(frame, kerf) : null), [frame, kerf])
  const laid = useMemo((): { made: CrateSheets } | { error: string } | null => {
    if (!frame) return null
    try {
      return { made: crateSheets(framePieces(frame, count, kerf), { width: sheet.width, height: sheet.height, margin: MARGIN, gap: GAP }) }
    } catch (e) {
      return { error: e instanceof Error ? e.message.replace('Make the crate smaller', 'Make the frame smaller') : String(e) }
    }
  }, [frame, count, kerf, sheet.width, sheet.height])
  const made = laid && 'made' in laid ? laid.made : null
  const preview = useMemo(() => (made ? sheetsPreview(made) : null), [made])
  const placed = useMemo(() => (frame ? assembleFrame(frame, s.apart ? Math.max(12, frame.outside.width * 0.12) : 0) : []), [frame, s.apart])
  const error = 'error' in built ? built.error : laid && 'error' in laid ? laid.error : null
  const preset = PHOTO_SIZES.find((p) => (p.width === s.photoWidth && p.height === s.photoHeight) || (p.width === s.photoHeight && p.height === s.photoWidth))

  const save = async (): Promise<void> => {
    if (!frame || !front || !made) return
    setMessage(null)
    const o = frame.outside
    const about = `a frame for a photo of ${mm(s.photoWidth)} x ${mm(s.photoHeight)} mm, ${mm(o.width)} x ${mm(o.height)} mm outside, from material ${mm(thickness)} mm thick`
    const files = [
      {
        name: 'frame front.svg',
        data: serializeSvg(front.group, {
          widthMm: front.page.width,
          heightMm: front.page.height,
          toCanvas: IDENTITY,
          dpi: LASER_DPI,
          title: 'Frame front',
          comment: `The front of ${about}. Engrave the black, score the blue, then cut the red. Drawn larger by half the kerf of ${mm(kerf)} mm.`
        })
      }
    ]
    const many = made.sheets.length
    made.sheets.forEach((sh, k) => {
      files.push({
        name: many === 1 ? 'frame layers.svg' : `frame layers ${k + 1} of ${many}.svg`,
        data: serializeSvg(sh.group, {
          widthMm: sh.page.width,
          heightMm: sh.page.height,
          toCanvas: IDENTITY,
          dpi: LASER_DPI,
          title: many > 1 ? `Frame layers, sheet ${k + 1} of ${many}` : 'Frame layers',
          comment: `The layers behind the front of ${count === 1 ? about : `${count} of ${about.replace('a frame', 'frames')}`}. On this sheet: ${sh.parts.map((p) => `${p.count} x ${p.name.toLowerCase()}`).join(', ')}. Drawn larger by half the kerf of ${mm(kerf)} mm.`
        })
      })
    })
    try {
      const folder = await platform.chooseFolder('Choose a folder for the files')
      if (!folder) return
      for (const f of files) await platform.writeToFolder(folder.id, f.name, f.data)
      setMessage({ tone: 'good', text: `Saved ${files.length} files in ${folder.name}${count > 1 ? `. Cut the front ${count} times.` : ''}` })
    } catch (e) {
      setMessage({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const standFor = (): void => {
    if (!frame) return
    patchStand({ signWidth: +frame.outside.width.toFixed(1), signHeight: +frame.outside.height.toFixed(1), signThickness: +(frame.layers * frame.thickness).toFixed(2) })
    setTool('stand-maker')
  }

  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const fine = { factor: u.factor, unit: u.unit, decimals: u.unit === 'in' ? 4 : 2, step: u.unit === 'in' ? 0.002 : 0.05 }
  const dd = u.unit === 'in' ? 2 : 1
  const small = (v: number): string => `${+(v * u.factor).toFixed(u.unit === 'in' ? 4 : 2)} ${u.unit}`
  const size2 = (v: { width: number; height: number }): string => `${u.num(v.width, dd)} × ${u.fmt(v.height, dd)}`

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Frame">
        <PanelSection id="frame-maker.photo" title="1. The photo">
          <Field label="Size">
            <Select
              ariaLabel="Photo size"
              width={190}
              value={preset?.id ?? ''}
              onChange={(id) => {
                const p = PHOTO_SIZES.find((q) => q.id === id)
                if (!p) return
                const wide = s.photoWidth > s.photoHeight
                s.patch(wide ? { photoWidth: p.height, photoHeight: p.width } : { photoWidth: p.width, photoHeight: p.height })
              }}
              options={[...PHOTO_SIZES.map((p) => ({ value: p.id, label: p.label })), ...(preset ? [] : [{ value: '', label: 'Other size' }])]}
            />
          </Field>
          <Field label="Width">
            <NumberInput ariaLabel="Photo width" value={s.photoWidth} onChange={(photoWidth) => s.patch({ photoWidth })} min={20} {...num} />
          </Field>
          <Field label="Height">
            <NumberInput ariaLabel="Photo height" value={s.photoHeight} onChange={(photoHeight) => s.patch({ photoHeight })} min={20} {...num} />
          </Field>
          <Button full onClick={() => s.patch({ photoWidth: s.photoHeight, photoHeight: s.photoWidth })}>
            <ArrowLeftRight size={14} /> {s.photoWidth > s.photoHeight ? 'Stand it up' : 'Lay it on its side'}
          </Button>
        </PanelSection>

        <PanelSection id="frame-maker.shape" title="2. The frame">
          <Segmented
            full
            ariaLabel="Frame shape"
            value={s.shape}
            onChange={(shape) => s.patch({ shape })}
            options={(Object.keys(SHAPES) as FrameShape[]).map((value) => ({ value, label: SHAPES[value].label, title: SHAPES[value].about }))}
          />
          <Field label="Width" hint="Of the frame round the window.">
            <NumberInput ariaLabel="Frame width" value={s.border} onChange={(border) => s.patch({ border })} min={5} {...num} />
          </Field>
          {s.shape === 'rounded' && (
            <Field label="Corners" hint="The radius of the window's corners.">
              <NumberInput ariaLabel="Corner radius" value={s.corner} onChange={(corner) => s.patch({ corner })} min={0} {...num} />
            </Field>
          )}
          <Field label="Overlap" hint="How much of the photo the front hides on each side, to hide its edge.">
            <NumberInput ariaLabel="Overlap" value={s.overlap} onChange={(overlap) => s.patch({ overlap })} min={0} {...fine} />
          </Field>
          <Field label="Play" hint="Room round the photo and the glass in the rebate, on each side.">
            <NumberInput ariaLabel="Play" value={s.play} onChange={(play) => s.patch({ play })} min={0} max={5} {...fine} />
          </Field>
          <Field label="Hang by">
            <Segmented
              ariaLabel="Hang by"
              value={s.hang}
              onChange={(hang) => s.patch({ hang })}
              options={[
                { value: 'keyhole', label: 'Keyhole', title: 'A keyhole slot in the back, for a nail or a screw' },
                { value: 'none', label: 'Nothing' }
              ]}
            />
          </Field>
        </PanelSection>

        <PanelSection id="frame-maker.material" title="3. Material and glass">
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
              <Field label="Thickness">
                <NumberInput ariaLabel="Material thickness" value={s.thickness} onChange={(v) => s.patch({ thickness: v })} min={0.5} {...fine} />
              </Field>
              <Field label="Kerf" hint="How much the laser burns away along a cut.">
                <NumberInput ariaLabel="Kerf" value={s.kerf} onChange={(v) => s.patch({ kerf: v })} min={0} max={2} {...fine} />
              </Field>
            </>
          )}
          <Field label="Glass" hint="Glass or acrylic in front of the photo; 0 for none.">
            <NumberInput ariaLabel="Glass thickness" value={s.glass} onChange={(glass) => s.patch({ glass })} min={0} {...fine} />
          </Field>
          <Field label="Photo" hint="The photo, with any mount behind it.">
            <NumberInput ariaLabel="Photo thickness" value={s.photoStack} onChange={(photoStack) => s.patch({ photoStack })} min={0} {...fine} />
          </Field>
        </PanelSection>

        <PanelSection id="frame-maker.front" title="4. On the front">
          <Field label="Lines" hint="Scored round the window.">
            <Segmented
              ariaLabel="Lines round the window"
              value={s.lines}
              onChange={(lines: FrameLines) => s.patch({ lines })}
              options={[
                { value: 'none', label: 'None' },
                { value: 'one', label: 'One' },
                { value: 'two', label: 'Two' }
              ]}
            />
          </Field>
          <Field label="Text" hint="Engraved in the bottom of the frame.">
            <TextInput ariaLabel="Frame text" value={s.text} placeholder="A name or a date" onChange={(t) => s.patch({ text: t })} />
          </Field>
          {s.text.trim() !== '' && (
            <>
              <FontPicker fontId={s.fontId} fontLabel={s.fontLabel} onChange={(fontId, fontLabel) => s.patch({ fontId, fontLabel })} onProblem={(p) => setMessage(p ? { tone: 'bad', text: p } : null)} />
              <Field label="Letter height" hint="Of the capitals.">
                <NumberInput ariaLabel="Letter height" value={s.textHeight} onChange={(textHeight) => s.patch({ textHeight })} min={2} {...num} />
              </Field>
              {!s.fontId && <Note tone="info">Choose a font for the text.</Note>}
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
              { value: 'front', label: 'Front', title: 'The front, with its engraving' },
              { value: '3d', label: '3D', title: 'The frame put together' },
              { value: 'sheets', label: 'Layers', title: 'The layers behind the front, on sheets' }
            ]}
          />
          {s.view === '3d' && (
            <Segmented
              ariaLabel="Parts"
              value={s.apart ? 'apart' : 'together'}
              onChange={(v) => s.patch({ apart: v === 'apart' })}
              options={[
                { value: 'together', label: 'Together' },
                { value: 'apart', label: 'Apart', title: 'The layers pulled apart, to show how they go together' }
              ]}
            />
          )}
          <div className="ml-auto">
            <PanelToggle side="right" />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {frame && front && s.view === 'front' && (
            <FlatPreview
              group={front.group}
              bounds={front.page}
              ariaLabel="The front of the frame"
              caption={size2(frame.outside)}
              legend={
                <>
                  {frame.text.length > 0 && <LegendItem color={ENGRAVE_COLOR}>engrave</LegendItem>}
                  {frame.lines.length > 0 && <LegendItem color={SCORE_COLOR}>score</LegendItem>}
                  <LegendItem color={CUT_COLOR}>cut</LegendItem>
                </>
              }
            />
          )}
          {frame && s.view === '3d' && <Crate3D panels={placed} thickness={frame.thickness} label="The frame in 3D" />}
          {frame && s.view === 'sheets' && preview && made && (
            <FlatPreview
              group={preview.group}
              bounds={preview.bounds}
              paper="#d5d9df"
              ariaLabel="The parts on sheets"
              caption={`${made.sheets.length} ${made.sheets.length === 1 ? 'sheet' : 'sheets'} of ${u.num(sheet.width, dd)} × ${u.fmt(sheet.height, dd)}`}
              legend={<LegendItem color={CUT_COLOR}>cut</LegendItem>}
            />
          )}
          {error && (!frame || s.view === 'sheets') && <div className="flex h-full items-center justify-center px-8 text-center text-muted">{error}</div>}
        </div>
      </main>

      <ToolPanel side="right" label="Sheets and save">
        <PanelSection id="frame-maker.sheets" title="5. How many and sheets">
          <Field label="Frames to cut">
            <NumberInput ariaLabel="Frames to cut" value={count} onChange={(v) => s.patch({ count: Math.round(v) })} min={1} max={MOST} step={1} decimals={0} />
          </Field>
          <Field label="Sheet" hint="The layers are laid out on sheets this size, one file a sheet.">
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

        <PanelSection id="frame-maker.save" title="6. Check and save" problem={!!error}>
          {error && <Note tone="bad">{error}</Note>}
          {frame && (
            <div data-frame className="flex flex-col gap-1">
              <Readout label="Outside" value={size2(frame.outside)} />
              <Readout label="Window" value={size2(frame.window)} />
              <Readout label="Rebate" value={size2(frame.rebate)} />
              <Readout label="Layers" value={`${frame.layers}, ${u.fmt(frame.layers * frame.thickness, dd)} deep`} />
            </div>
          )}
          {frame?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          {made && <Stat label="Sheets for the layers" value={`${made.sheets.length}`} sub="The front is a file of its own, with its engraving." />}
          <Button full variant="primary" disabled={!made} onClick={() => void save()}>
            <Download size={14} /> Save {made ? made.sheets.length + 1 : 2} files…
          </Button>
          <Button full disabled={!frame} onClick={standFor}>
            Make a stand for it
          </Button>
          {frame?.notes.map((n) => (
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
      </ToolPanel>
    </div>
  )
}
