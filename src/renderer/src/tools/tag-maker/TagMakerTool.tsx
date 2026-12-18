import { Download } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useChosenFont } from '../../app/fonts'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import type { Subpath } from '../../core/bezier/cubic'
import { BED_PRESETS, type BedPreset } from '../../core/jig/layout'
import { placeArtwork } from '../../core/shape/cutOutline'
import { flattenSvg } from '../../core/svg/flatten'
import { CUT_COLOR, ENGRAVE_COLOR, GUIDE_COLOR, SCORE_COLOR, usesColor } from '../../core/svg/laser'
import { parseSvg } from '../../core/svg/parse'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import type { FlatNode } from '../../core/svg/types'
import { type ColumnMap, FIELDS, guessColumns, parseTable, parseTagList, tableToList, tagRows } from '../../core/tags/list'
import { SHAPE_LABELS, type TagShapeKind, tagOutline } from '../../core/tags/shapes'
import { type SheetLayout, type SheetOptions, layoutSheets, sheetFile, sheetFileNames, tagPreview } from '../../core/tags/sheet'
import { type BorderKind, type HoleLayout, type LinePath, type Place, SMALLEST_SQUARE, type TagFrame, drawTag, summarizeTags, tagFrame } from '../../core/tags/tag'
import { MAX_ASSET_CHARS } from '../../core/tags/templates'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Segmented, Select, Stat, TextArea, TextInput, Toggle } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { FontPicker } from '../../ui/FontPicker'
import { useTagMaker, useTagTemplates } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]
const LIST_FILES = [{ name: 'Lists', extensions: ['txt', 'csv'] }]

const PLACES: { value: Place; label: string }[] = [
  { value: 'left', label: 'Left of the text' },
  { value: 'right', label: 'Right of the text' },
  { value: 'top', label: 'Above the text' },
  { value: 'bottom', label: 'Below the text' },
  { value: 'centre', label: 'In the middle' }
]

function allSubpaths(node: FlatNode, out: Subpath[] = []): Subpath[] {
  if (node.type === 'group') node.children.forEach((c) => allSubpaths(c, out))
  else if (node.type === 'path') out.push(...node.subpaths)
  return out
}

function mm(v: number): string {
  return String(+v.toFixed(2))
}

function words(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** "3, 7, 12 and 4 more" for a list of tag numbers. */
function listed(tags: number[]): string {
  const shown = tags.slice(0, 5).join(', ')
  return tags.length > 5 ? `${shown} and ${tags.length - 5} more` : shown
}

/** A spreadsheet that was opened, waiting for the user to say which column is which. */
interface OpenTable {
  file: string
  rows: string[][]
  map: ColumnMap
}

export function TagMakerTool(): ReactNode {
  const s = useTagMaker()
  const d = s.design
  const u = useAppUnits()
  const saved = useTagTemplates()
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [table, setTable] = useState<OpenTable | null>(null)

  const loadSaved = saved.load
  useEffect(() => {
    void loadSaved()
  }, [loadSaved])

  const own = useMemo(() => {
    if (!s.outline) return null
    try {
      return allSubpaths(flattenSvg(parseSvg(s.outline.svg)).root)
    } catch {
      return null
    }
  }, [s.outline])
  const logoDoc = useMemo(() => {
    if (!s.logo) return null
    try {
      return flattenSvg(parseSvg(s.logo.svg))
    } catch {
      return null
    }
  }, [s.logo])

  const frame = useMemo((): TagFrame | { error: string } => {
    try {
      return tagFrame(d, { outline: own, logo: logoDoc })
    } catch (e) {
      return { error: words(e) }
    }
  }, [d, own, logoDoc])
  const ok = 'error' in frame ? null : frame

  const fromList = useMemo(() => parseTagList(s.list), [s.list])
  const rows = useMemo(() => (fromList.length > 0 ? fromList : tagRows('', s.count)), [fromList, s.count])
  const needsFont = d.lines.some((l) => l.text.trim() !== '' && l.height > 0)
  const chosen = useChosenFont(needsFont ? s.fontId : '')
  const font = chosen.font

  const sheet: SheetOptions = useMemo(() => {
    const size = s.sheetPreset === 'custom' ? { width: s.sheetW, height: s.sheetH } : BED_PRESETS[s.sheetPreset].bed
    return { width: size.width, height: size.height, margin: s.sheetMargin, gap: s.sheetGap }
  }, [s.sheetPreset, s.sheetW, s.sheetH, s.sheetMargin, s.sheetGap])
  const layout = useMemo((): SheetLayout | { error: string } | null => {
    if (!ok) return null
    try {
      return layoutSheets(ok, rows.length, sheet)
    } catch (e) {
      return { error: words(e) }
    }
  }, [ok, rows.length, sheet])
  const okLayout = layout && !('error' in layout) ? layout : null

  const summary = useMemo(() => (ok ? summarizeTags(ok, d, font, rows) : null), [ok, d, font, rows])
  const shown = Math.min(Math.max(0, s.shown), rows.length - 1)
  const sheetShown = okLayout ? Math.min(Math.max(0, s.sheetShown), okLayout.sheets - 1) : 0
  const shownTag = useMemo(() => (ok ? drawTag(ok, d, font, rows[shown], shown, true) : null), [ok, d, font, rows, shown])

  const preview = useMemo(() => {
    if (!ok || !shownTag) return null
    if (s.view === 'tag' || !okLayout) return tagPreview(ok, shownTag, d.cut)
    const from = sheetShown * okLayout.perSheet
    const tags = rows.slice(from, from + okLayout.perSheet).map((row, i) => drawTag(ok, d, font, row, from + i))
    return sheetFile(ok, tags, okLayout, sheet, d.cut)
  }, [ok, shownTag, s.view, okLayout, sheetShown, rows, d, font, sheet])

  const waitingForFont = needsFont && !font
  const logoClash = useMemo(() => (logoDoc && d.logo.on ? [CUT_COLOR, SCORE_COLOR].some((c) => usesColor(logoDoc.root, c)) : false), [logoDoc, d.logo.on])

  const fail = (e: unknown): void => setMessage({ tone: 'bad', text: words(e) })

  const openDrawing = async (title: string): Promise<{ name: string; svg: string } | null> => {
    const file = await platform.openFile({ title, filters: SVG_FILTER })
    if (!file) return null
    const svg = new TextDecoder().decode(file.bytes).replace(/^\uFEFF/, '')
    if (svg.length > MAX_ASSET_CHARS) throw new Error('That file is too large to keep with the design. Simplify the drawing, or save it without embedded pictures.')
    return { name: file.name, svg }
  }

  const openLogo = (): void => {
    setMessage(null)
    openDrawing('Open the logo')
      .then((file) => {
        if (!file) return
        if (!placeArtwork(flattenSvg(parseSvg(file.svg)), null)) throw new Error('Nothing is drawn in that file. Text has to be converted to outlines first.')
        s.patch({ logo: file })
        s.patchLogo({ on: true })
      })
      .catch(fail)
  }

  const openOutline = (): void => {
    setMessage(null)
    openDrawing('Open your outline')
      .then((file) => {
        if (!file) return
        // throws a readable message when the file holds no shape
        tagOutline({ kind: 'outline', width: 50, height: 50, radius: 0 }, allSubpaths(flattenSvg(parseSvg(file.svg)).root))
        s.patch({ outline: file })
      })
      .catch(fail)
  }

  const loadList = (): void => {
    setMessage(null)
    platform
      .openFile({ title: 'Load a list', filters: LIST_FILES })
      .then((file) => {
        if (!file) return
        const text = new TextDecoder().decode(file.bytes).replace(/^\uFEFF/, '')
        if (!/\.csv$/i.test(file.name)) {
          s.patch({ list: text, shown: 0, sheetShown: 0 })
          return
        }
        const rowsOfFile = parseTable(text)
        if (rowsOfFile.length === 0) throw new Error('That file is empty.')
        setTable({ file: file.name, rows: rowsOfFile, map: guessColumns(rowsOfFile) })
      })
      .catch(fail)
  }

  const useTable = (): void => {
    if (!table) return
    s.patch({ list: tableToList(table.rows, table.map), shown: 0, sheetShown: 0 })
    setTable(null)
  }

  const designName = s.designName.trim()
  const current = saved.templates.find((t) => t.name.toLowerCase() === designName.toLowerCase()) ?? null
  const saveDesign = (): void => {
    if (designName === '') return
    setMessage(null)
    saved
      .save({ name: designName, design: d, fontId: s.fontId, fontLabel: s.fontLabel, logo: s.logo, outline: s.outline })
      .then(() => setMessage({ tone: 'good', text: `Saved the design “${designName}”` }))
      .catch(fail)
  }

  const canSave = ok !== null && okLayout !== null && !waitingForFont && busy === null
  const save = async (): Promise<void> => {
    if (!ok || !okLayout) return
    setMessage(null)
    const names = sheetFileNames(designName || 'tags', okLayout.sheets)
    const build = (k: number): string => {
      const from = k * okLayout.perSheet
      const part = rows.slice(from, from + okLayout.perSheet)
      const file = sheetFile(
        ok,
        part.map((row, i) => drawTag(ok, d, font, row, from + i)),
        okLayout,
        sheet,
        d.cut
      )
      const which = okLayout.sheets > 1 ? `Sheet ${k + 1} of ${okLayout.sheets}: tags ${from + 1} to ${from + part.length} of ${rows.length}` : `${rows.length} ${rows.length === 1 ? 'tag' : 'tags'}`
      const edge = d.cut ? 'red lines are cut' : 'green lines show the edge of each blank and are not lasered'
      return serializeSvg(file.group, {
        widthMm: sheet.width,
        heightMm: sheet.height,
        toCanvas: IDENTITY,
        dpi: LASER_DPI,
        title: designName || 'Tags',
        comment: `${which}, each ${mm(ok.width)} x ${mm(ok.height)} mm, on a sheet ${mm(sheet.width)} x ${mm(sheet.height)} mm. Black is engraved, blue lines are scored, ${edge}.`
      })
    }
    try {
      if (okLayout.sheets === 1) {
        const name = await platform.saveFile({ title: 'Save the sheet of tags', defaultName: names[0], filters: SVG_FILTER, data: build(0) })
        if (name) setMessage({ tone: 'good', text: `Saved ${name}` })
        return
      }
      const folder = await platform.chooseFolder('Choose a folder for the sheets')
      if (!folder) return
      for (let k = 0; k < okLayout.sheets; k++) {
        setBusy(`Saving sheet ${k + 1} of ${okLayout.sheets}…`)
        // let the progress show before the next sheet is worked out
        await new Promise((r) => setTimeout(r, 0))
        await platform.writeToFolder(folder.id, names[k], build(k))
      }
      setMessage({ tone: 'good', text: `Saved ${okLayout.sheets} files in ${folder.name}` })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const fine = { factor: u.factor, unit: u.unit, decimals: u.unit === 'in' ? 3 : 2, step: u.unit === 'in' ? 0.01 : 0.25 }
  const dec = u.unit === 'in' ? 2 : 1
  const columns = table ? Math.max(0, ...table.rows.map((r) => r.length)) : 0
  const columnOptions = table
    ? [
        { value: '-1', label: 'None' },
        ...Array.from({ length: columns }, (_, i) => {
          const sample = (table.rows[0]?.[i] ?? '').slice(0, 22)
          return { value: String(i), label: `${String.fromCharCode(65 + (i % 26))}${sample ? `: ${sample}` : ''}` }
        })
      ]
    : []
  const setColumn = (key: 'name' | 'second' | 'number', v: string): void => {
    if (table) setTable({ ...table, map: { ...table.map, [key]: Number(v) } })
  }
  const tagLabel = (i: number): string => {
    const r = rows[i]
    return `${i + 1}. ${r.name || r.second || r.number || 'Tag'}`
  }

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Tag design">
        <PanelSection id="tag-maker.saved" title="Saved designs">
          <p className="m-0 text-[12.5px] leading-snug text-muted">
            A shape with text, a border and holes, made once or filled from a list: name tags, pet tags, numbered
            labels, signs and patches, laid out on a sheet.
          </p>
          <Field label="Start from">
            <Select
              ariaLabel="Saved designs"
              width={220}
              value={current?.id ?? ''}
              onChange={(id) => {
                const t = saved.templates.find((x) => x.id === id)
                if (t) s.apply(t)
              }}
              options={[{ value: '', label: saved.templates.length > 0 ? 'Choose a saved design' : 'Nothing saved yet' }, ...saved.templates.map((t) => ({ value: t.id, label: t.name }))]}
            />
          </Field>
          <div className="flex items-center gap-2">
            <TextInput ariaLabel="Name of this design" value={s.designName} onChange={(designName) => s.patch({ designName })} placeholder="Name, such as Pet tag 30 mm" onEnter={saveDesign} />
            <Button onClick={saveDesign} disabled={designName === ''} title="Keeps the shape, text, font, code and logo. The list is not part of a design.">
              {current ? 'Save over' : 'Save design'}
            </Button>
          </div>
          {current && (
            <Button small variant="ghost" onClick={() => void saved.remove(current.id).catch(fail)}>
              Delete the saved design “{current.name}”
            </Button>
          )}
        </PanelSection>

        <PanelSection id="tag-maker.shape" title="1. Shape">
          <Field label="Shape">
            <Select
              ariaLabel="Shape"
              width={190}
              value={d.shape.kind}
              onChange={(kind: TagShapeKind) => s.patchShape({ kind })}
              options={(Object.keys(SHAPE_LABELS) as TagShapeKind[]).map((value) => ({ value, label: SHAPE_LABELS[value] }))}
            />
          </Field>
          {d.shape.kind === 'outline' && (
            <>
              <Button onClick={openOutline}>{s.outline ? 'Open another outline…' : 'Open your outline (SVG)…'}</Button>
              {s.outline && (
                <p className="m-0 truncate text-[12px] text-faint" title={s.outline.name}>
                  {s.outline.name}
                </p>
              )}
            </>
          )}
          <Field label={d.shape.kind === 'circle' ? 'Diameter' : 'Width'} hint={d.shape.kind === 'outline' && ok ? `Height follows: ${u.fmt(ok.height, dec)}.` : undefined}>
            <NumberInput ariaLabel="Width" value={d.shape.width} onChange={(width) => width > 0 && s.patchShape({ width })} min={1} {...num} />
          </Field>
          {d.shape.kind !== 'circle' && d.shape.kind !== 'outline' && (
            <Field label="Height">
              <NumberInput ariaLabel="Height" value={d.shape.height} onChange={(height) => height > 0 && s.patchShape({ height })} min={1} {...num} />
            </Field>
          )}
          {d.shape.kind === 'rounded' && (
            <Field label="Corner radius">
              <NumberInput value={d.shape.radius} onChange={(radius) => s.patchShape({ radius })} min={0} {...num} />
            </Field>
          )}
          <Toggle checked={d.cut} onChange={(cut) => s.patchDesign({ cut })} label="Cut the tags out of a sheet" />
          {!d.cut && (
            <p className="m-0 text-[12px] leading-snug text-faint">
              For ready-made blanks. Their edge and holes are drawn in green to show where each one lies, and are not
              lasered.
            </p>
          )}
        </PanelSection>

        <PanelSection id="tag-maker.border" title="2. Border and holes">
          <Field label="Border">
            <Segmented
              ariaLabel="Border"
              value={d.border}
              onChange={(border: BorderKind) => s.patchDesign({ border })}
              options={[
                { value: 'none', label: 'None' },
                { value: 'line', label: 'Scored line', title: 'A thin line, on the blue layer' },
                { value: 'band', label: 'Engraved band', title: 'A band with a width, engraved like the text' }
              ]}
            />
          </Field>
          {d.border !== 'none' && (
            <Field label="Border from the edge">
              <NumberInput value={d.borderInset} onChange={(borderInset) => s.patchDesign({ borderInset })} min={0} {...fine} />
            </Field>
          )}
          {d.border === 'band' && (
            <Field label="Band width">
              <NumberInput value={d.borderWidth} onChange={(borderWidth) => s.patchDesign({ borderWidth })} min={0.1} {...fine} />
            </Field>
          )}
          <Field label="Holes">
            <Select
              ariaLabel="Holes"
              width={190}
              value={d.holes}
              onChange={(holes: HoleLayout) => s.patchDesign({ holes })}
              options={[
                { value: 'none', label: 'None' },
                { value: 'top', label: 'One at the top' },
                { value: 'top2', label: 'Two at the top corners' },
                { value: 'sides', label: 'One at each side' },
                { value: 'corners', label: 'Four corners' }
              ]}
            />
          </Field>
          {d.holes !== 'none' && (
            <>
              <Field label="Hole size">
                <NumberInput value={d.holeDiameter} onChange={(holeDiameter) => s.patchDesign({ holeDiameter })} min={0.5} {...fine} />
              </Field>
              <Field label="Material around a hole">
                <NumberInput value={d.holeEdge} onChange={(holeEdge) => s.patchDesign({ holeEdge })} min={0.5} {...fine} />
              </Field>
            </>
          )}
        </PanelSection>

        <PanelSection id="tag-maker.text" title="3. Text">
          <FontPicker fontId={s.fontId} fontLabel={s.fontLabel} onChange={(fontId, fontLabel) => s.patch({ fontId, fontLabel })} onProblem={(p) => setMessage(p ? { tone: 'bad', text: p } : null)} />
          {d.lines.map((l, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-md border border-line p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-text">Line {i + 1}</span>
                <span className="flex items-center gap-1 text-[11px] text-faint">
                  add
                  {(Object.keys(FIELDS) as (keyof typeof FIELDS)[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      title={`Put each tag's ${key === 'second' ? 'second line' : key} here`}
                      onClick={() => s.patchLine(i, { text: `${l.text} ${FIELDS[key]}`.trim() })}
                      className="rounded border border-line px-1.5 py-px text-[11px] text-muted hover:border-muted hover:text-text"
                    >
                      {key === 'second' ? 'second line' : key}
                    </button>
                  ))}
                </span>
              </div>
              <TextInput ariaLabel={`Line ${i + 1}`} value={l.text} onChange={(text) => s.patchLine(i, { text })} placeholder={i === 0 ? 'Words, or {name} from the list' : 'Leave empty for no line'} />
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Letters</span>
                <NumberInput ariaLabel={`Line ${i + 1} letter height`} value={l.height} onChange={(height) => height > 0 && s.patchLine(i, { height })} min={0.5} width={92} {...num} />
                <Select
                  ariaLabel={`Line ${i + 1} runs`}
                  width={150}
                  value={l.path}
                  onChange={(path: LinePath) => s.patchLine(i, { path })}
                  options={[
                    { value: 'straight', label: 'Straight' },
                    { value: 'arcTop', label: 'Round the top' },
                    { value: 'arcBottom', label: 'Round the bottom' }
                  ]}
                />
              </div>
            </div>
          ))}
          <p className="m-0 text-[12px] leading-snug text-faint">
            {'{name}'}, {'{second}'} and {'{number}'} are replaced on every tag from the list. Letter height is the
            height of a capital. A line too long for its place is shrunk to fit; text round the top or bottom
            follows a circle in the middle of the tag.
          </p>
          <Field label="Space between lines">
            <NumberInput value={d.lineGap} onChange={(lineGap) => s.patchDesign({ lineGap })} min={0} {...fine} />
          </Field>
          <Field label="Margin" hint="Kept clear around text, codes and logos: from the edge or the border, and around holes.">
            <NumberInput value={d.margin} onChange={(margin) => s.patchDesign({ margin })} min={0} {...fine} />
          </Field>
          <Field label="Move the text right">
            <NumberInput value={d.textDx} onChange={(textDx) => s.patchDesign({ textDx })} {...fine} />
          </Field>
          <Field label="Move the text down">
            <NumberInput value={d.textDy} onChange={(textDy) => s.patchDesign({ textDy })} {...fine} />
          </Field>
          {waitingForFont && chosen.loading && <p className="m-0 text-[12px] text-faint">Opening the font…</p>}
          {chosen.error && <Note tone="bad">{chosen.error}</Note>}
        </PanelSection>

        <PanelSection id="tag-maker.extras" title="4. QR code and logo" defaultOpen={d.qr.on || d.logo.on}>
          <Toggle checked={d.qr.on} onChange={(on) => s.patchQr({ on })} label="A QR code on every tag" />
          {d.qr.on && (
            <>
              <TextInput ariaLabel="What the code holds" value={d.qr.content} onChange={(content) => s.patchQr({ content })} placeholder="https://example.com/item/{number}" />
              <p className="m-0 text-[12px] leading-snug text-faint">
                A link or any text. {'{name}'}, {'{second}'} and {'{number}'} work here too, so every tag gets its own
                code.
              </p>
              <Field label="Code size" hint="With its empty border, which scanners need.">
                <NumberInput value={d.qr.size} onChange={(size) => size > 0 && s.patchQr({ size })} min={5} {...num} />
              </Field>
              <Field label="Code position">
                <Select ariaLabel="Code position" width={170} value={d.qr.place} onChange={(place: Place) => s.patchQr({ place })} options={PLACES} />
              </Field>
              <Field label="Engrave">
                <Segmented
                  ariaLabel="Engrave"
                  value={d.qr.engrave}
                  onChange={(engrave) => s.patchQr({ engrave })}
                  options={[
                    { value: 'squares', label: 'The squares', title: 'For material that engraves darker, such as wood' },
                    { value: 'background', label: 'Around them', title: 'For material that engraves lighter, such as slate or coated metal' }
                  ]}
                />
              </Field>
              <Field label="Nudge the code" hint="Right and down; negative for left and up.">
                <span className="flex gap-1.5">
                  <NumberInput ariaLabel="Nudge the code right" value={d.qr.dx} onChange={(dx) => s.patchQr({ dx })} width={84} {...fine} />
                  <NumberInput ariaLabel="Nudge the code down" value={d.qr.dy} onChange={(dy) => s.patchQr({ dy })} width={84} {...fine} />
                </span>
              </Field>
            </>
          )}
          <Toggle checked={d.logo.on} onChange={(on) => s.patchLogo({ on })} label="A logo on every tag" />
          {d.logo.on && (
            <>
              <Button onClick={openLogo}>{s.logo ? 'Open another logo…' : 'Open the logo (SVG)…'}</Button>
              {s.logo && (
                <p className="m-0 truncate text-[12px] text-faint" title={s.logo.name}>
                  {s.logo.name}
                </p>
              )}
              <Field label="Logo width" hint={ok?.logo ? `Height follows: ${u.fmt(ok.logo.box.height, dec)}.` : undefined}>
                <NumberInput value={d.logo.size} onChange={(size) => size > 0 && s.patchLogo({ size })} min={1} {...num} />
              </Field>
              <Field label="Logo position">
                <Select ariaLabel="Logo position" width={170} value={d.logo.place} onChange={(place: Place) => s.patchLogo({ place })} options={PLACES} />
              </Field>
              <Field label="Nudge the logo" hint="Right and down; negative for left and up.">
                <span className="flex gap-1.5">
                  <NumberInput ariaLabel="Nudge the logo right" value={d.logo.dx} onChange={(dx) => s.patchLogo({ dx })} width={84} {...fine} />
                  <NumberInput ariaLabel="Nudge the logo down" value={d.logo.dy} onChange={(dy) => s.patchLogo({ dy })} width={84} {...fine} />
                </span>
              </Field>
              {logoClash && (
                <Note tone="warn">
                  Part of the logo is the same red or blue as the cut and score lines. xTool Studio will put them on
                  one layer. Change that colour in the logo first.
                </Note>
              )}
            </>
          )}
        </PanelSection>
      </ToolPanel>

      <main className="flex min-w-0 flex-1 flex-col bg-bg">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-2 py-1.5">
          <PanelToggle side="left" />
          <Segmented
            ariaLabel="Preview"
            value={s.view}
            onChange={(view) => s.patch({ view })}
            options={[
              { value: 'tag', label: 'One tag' },
              { value: 'sheet', label: 'Sheet' }
            ]}
          />
          {s.view === 'sheet' && okLayout && okLayout.sheets > 1 && (
            <Select
              ariaLabel="Sheet on show"
              width={150}
              value={String(sheetShown)}
              onChange={(v) => s.patch({ sheetShown: Number(v) })}
              options={Array.from({ length: okLayout.sheets }, (_, k) => ({ value: String(k), label: `Sheet ${k + 1} of ${okLayout.sheets}` }))}
            />
          )}
          <div className="ml-auto">
            <PanelToggle side="right" />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {ok && preview ? (
            <FlatPreview
              group={preview.group}
              bounds={preview.page}
              ariaLabel={s.view === 'sheet' && okLayout ? 'The sheet of tags' : 'The tag'}
              caption={
                s.view === 'sheet' && okLayout
                  ? `Sheet ${sheetShown + 1} of ${okLayout.sheets} · ${u.num(sheet.width, dec)} × ${u.fmt(sheet.height, dec)}`
                  : `${u.num(ok.width, dec)} × ${u.fmt(ok.height, dec)}${rows.length > 1 ? ` · tag ${shown + 1} of ${rows.length}` : ''}`
              }
              legend={
                <>
                  <LegendItem color={ENGRAVE_COLOR}>engrave</LegendItem>
                  {d.border === 'line' && <LegendItem color={SCORE_COLOR}>score</LegendItem>}
                  {d.cut ? <LegendItem color={CUT_COLOR}>cut</LegendItem> : <LegendItem color={GUIDE_COLOR}>edge of the blank</LegendItem>}
                </>
              }
            />
          ) : (
            <div className="flex h-full items-center justify-center px-8 text-center text-muted">{'error' in frame ? frame.error : 'Opening the font…'}</div>
          )}
        </div>
      </main>

      <ToolPanel side="right" label="List, sheet and save">
        <PanelSection id="tag-maker.list" title="5. List">
          <TextArea ariaLabel="List" rows={6} value={s.list} onChange={(list) => s.patch({ list })} placeholder={'One tag per line\nAnna | Workshop lead\nBen | Sales | 0042'} />
          <p className="m-0 text-[12px] leading-snug text-faint">
            One tag per line: the name, then a second line and a number if you want them, each after a | or a tab, as
            pasted from spreadsheet columns.
          </p>
          <Button small onClick={loadList}>
            Load a list (.txt or .csv)…
          </Button>
          {table && (
            <div className="flex flex-col gap-2 rounded-md border border-line p-2">
              <span className="text-text">Which columns of {table.file} go where?</span>
              <Field label="Name">
                <Select ariaLabel="Name column" width={190} value={String(table.map.name)} onChange={(v) => setColumn('name', v)} options={columnOptions} />
              </Field>
              <Field label="Second line">
                <Select ariaLabel="Second line column" width={190} value={String(table.map.second)} onChange={(v) => setColumn('second', v)} options={columnOptions} />
              </Field>
              <Field label="Number">
                <Select ariaLabel="Number column" width={190} value={String(table.map.number)} onChange={(v) => setColumn('number', v)} options={columnOptions} />
              </Field>
              <Toggle checked={table.map.heading} onChange={(heading) => setTable({ ...table, map: { ...table.map, heading } })} label="The first row holds headings" />
              <div className="flex gap-2">
                <Button small variant="primary" onClick={useTable}>
                  Use these columns
                </Button>
                <Button small onClick={() => setTable(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {fromList.length === 0 && (
            <Field label="How many" hint="Without a list, this many tags are made alike. Only {number} changes.">
              <NumberInput ariaLabel="How many" value={s.count} onChange={(count) => s.patch({ count: Math.max(1, Math.round(count)) })} min={1} max={2000} step={1} decimals={0} />
            </Field>
          )}
          <Field label="First number" hint="{number} counts up from here, for tags whose line gives no number of its own.">
            <NumberInput ariaLabel="First number" value={d.numbering.start} onChange={(start) => s.patchDesign({ numbering: { ...d.numbering, start: Math.round(start) } })} step={1} decimals={0} />
          </Field>
          <Field label="Digits" hint="Shorter numbers get zeros in front: 3 digits gives 007.">
            <NumberInput ariaLabel="Digits" value={d.numbering.digits} onChange={(digits) => s.patchDesign({ numbering: { ...d.numbering, digits: Math.round(digits) } })} min={1} max={10} step={1} decimals={0} />
          </Field>
        </PanelSection>

        <PanelSection id="tag-maker.sheet" title="6. Sheet">
          <Field label="Lay out on">
            <Select
              ariaLabel="Lay out on"
              width={230}
              value={s.sheetPreset}
              onChange={(sheetPreset: BedPreset) => s.patch({ sheetPreset })}
              options={[
                { value: 'custom' as BedPreset, label: 'A sheet of material' },
                ...Object.entries(BED_PRESETS).map(([value, p]) => ({ value: value as BedPreset, label: `The whole bed, ${p.label.replace('xTool ', '')}` }))
              ]}
            />
          </Field>
          {s.sheetPreset === 'custom' && (
            <>
              <Field label="Sheet width">
                <NumberInput value={s.sheetW} onChange={(sheetW) => s.patch({ sheetW })} min={10} {...num} />
              </Field>
              <Field label="Sheet height">
                <NumberInput value={s.sheetH} onChange={(sheetH) => s.patch({ sheetH })} min={10} {...num} />
              </Field>
            </>
          )}
          <Field label="Margin at the edges">
            <NumberInput value={s.sheetMargin} onChange={(sheetMargin) => s.patch({ sheetMargin })} min={0} {...num} />
          </Field>
          <Field label="Gap between tags">
            <NumberInput value={s.sheetGap} onChange={(sheetGap) => s.patch({ sheetGap })} min={0} {...fine} />
          </Field>
          {layout && 'error' in layout && <Note tone="bad">{layout.error}</Note>}
          {okLayout && (
            <Stat
              label="Layout"
              value={`${rows.length} ${rows.length === 1 ? 'tag' : 'tags'} on ${okLayout.sheets} ${okLayout.sheets === 1 ? 'sheet' : 'sheets'}`}
              sub={`${okLayout.cols} across and ${okLayout.rows} down: ${okLayout.perSheet} to a sheet of ${u.num(sheet.width, dec)} × ${u.fmt(sheet.height, dec)}`}
            />
          )}
          {okLayout?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
        </PanelSection>

        <PanelSection id="tag-maker.save" title="7. Check and save">
          {rows.length > 1 && (
            <Field label="Show">
              <Select ariaLabel="Show" width={220} value={String(shown)} onChange={(v) => s.patch({ shown: Number(v) })} options={rows.map((_, i) => ({ value: String(i), label: tagLabel(i) }))} />
            </Field>
          )}
          {summary && summary.shrunk > 0 && summary.tightest !== shown && (
            <Button small onClick={() => s.patch({ shown: summary.tightest, view: 'tag' })}>
              Show the tightest fit: {tagLabel(summary.tightest)}
            </Button>
          )}
          {'error' in frame && <Note tone="bad">{frame.error}</Note>}
          {summary && needsFont && font && (
            <Stat
              label="Text"
              value={summary.noRoom.length > 0 ? 'Some text has no room' : summary.shrunk > 0 ? `${summary.shrunk} of ${summary.count} shrunk to fit` : 'All the text fits'}
              sub={summary.smallestLetters > 0 ? `The smallest letters are ${u.fmt(summary.smallestLetters, dec)} tall` : undefined}
            />
          )}
          {ok?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          {shownTag?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          {summary && summary.noRoom.length > 0 && (
            <Note tone="warn">
              A line of text has no room where it sits on {summary.noRoom.length === rows.length ? 'every tag' : `tag ${listed(summary.noRoom)}`}. Make the letters smaller or the tag larger, or move the text.
            </Note>
          )}
          {summary && summary.missing.length > 0 && (
            <Note tone="warn">
              This font has no shape for {summary.missing.map((m) => m.char).join(' ')} (first needed by tag {summary.missing[0].tag}). Those letters come out as blanks or boxes. Choose another
              font or change the text.
            </Note>
          )}
          {summary && summary.qrFailed.length > 0 && (
            <Note tone="warn">
              No QR code for {summary.qrFailed.length === rows.length ? 'any tag' : `tag ${listed(summary.qrFailed)}`}: {summary.qrReason}
            </Note>
          )}
          {summary && summary.smallestSquare > 0 && summary.smallestSquare < SMALLEST_SQUARE && (
            <Note tone="warn">
              The squares of the smallest code are {u.fmt(summary.smallestSquare, u.unit === 'in' ? 3 : 2)} across. Under about {u.fmt(SMALLEST_SQUARE, u.unit === 'in' ? 3 : 1)} they may not
              engrave cleanly: make the code larger or put less in it.
            </Note>
          )}
          {d.logo.on && !s.logo && <Note>Open a logo file to put it on the tags.</Note>}
          <Button full variant="primary" disabled={!canSave} onClick={() => void save()}>
            <Download size={14} /> {okLayout && okLayout.sheets > 1 ? `Save ${okLayout.sheets} sheets` : 'Save the sheet'}
          </Button>
          <p className="m-0 text-[12px] leading-snug text-faint">
            Text, codes and logos are black for engraving, a scored border is blue{d.cut ? ', and the edge and holes are red for cutting' : ''}. xTool Studio puts each colour on a layer of its own; run
            the engraving first and the cut last.
          </p>
          {busy && <p className="m-0 text-[12px] text-muted">{busy}</p>}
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
