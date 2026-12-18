import { ClipboardCopy, FileDown, Plus, X } from 'lucide-react'
import { type DragEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useSettingsLog } from '../../app/settingsLog'
import { useAppUnits } from '../../app/units'
import {
  type ArtworkLayer,
  type ExtraLine,
  type LaserSteps,
  type LayerJob,
  type MaterialLine,
  type Quote,
  type QuoteDraft,
  type SheetDetails,
  correction,
  describeDuration,
  measureArtwork,
  priceLadder,
  priceQuote,
  quoteName,
  quoteSheetHtml,
  quoteText,
  rawSeconds,
  sameDraft,
  sheetFit
} from '../../core/quote'
import { JOB_LABEL, type LogEntry, describeSettings } from '../../core/settingsLog'
import { flattenSvg } from '../../core/svg/flatten'
import { parseSvg } from '../../core/svg/parse'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, Stat, TextArea, TextInput, Toggle } from '../../ui/controls'
import { DurationInput, MoneyInput, type MoneyWords, Sub, useMoney } from './parts'
import { QuoteLists } from './QuoteLists'
import { freshId, useQuote, useQuoteData, useQuoteSettings } from './store'

const SVG_FILTER = [{ name: 'Drawings', extensions: ['svg'] }]
/** an A4 or Letter page on the screen, at 96 pixels to the inch */
const PAGE = { A4: { width: 794, height: 1123 }, Letter: { width: 816, height: 1056 } }

type Status = { tone: 'good' | 'bad' | 'info'; text: string } | null
type View = 'costs' | 'sheet'

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** A name a file can have: what is typed, without the signs a file name may not hold. */
function fileBase(draft: QuoteDraft): string {
  const name = ['Quote', draft.reference.trim(), draft.title.trim()].filter(Boolean).join(' ')
  return (
    name
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
      .replace(/[. ]+$/, '')
      .slice(0, 80) || 'Quote'
  )
}

function RemoveButton(props: { label: string; onClick: () => void }): ReactNode {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-text"
    >
      <X size={14} />
    </button>
  )
}

const LINE_JOBS: { value: LayerJob; label: string }[] = [
  { value: 'cut', label: 'Cut' },
  { value: 'score', label: 'Score' },
  { value: 'ignore', label: 'Leave out' }
]
const FILL_JOBS: { value: LayerJob; label: string }[] = [
  { value: 'engrave', label: 'Engrave' },
  { value: 'ignore', label: 'Leave out' }
]

/** Settings from the log that can be taken for a job, the ones that worked first. */
function LogPicker(props: { job: 'engrave' | 'score' | 'cut'; entries: LogEntry[]; onPick: (e: LogEntry) => void }): ReactNode {
  const fitting = props.entries.filter((e) => e.job === props.job && e.result !== 'failed')
  if (fitting.length === 0) return null
  return (
    <Select
      ariaLabel={`${JOB_LABEL[props.job]} settings from the log`}
      width="100%"
      value=""
      onChange={(id) => {
        const entry = fitting.find((e) => e.id === id)
        if (entry) props.onPick(entry)
      }}
      options={[{ value: '', label: 'Take them from the settings log…' }, ...fitting.map((e) => ({ value: e.id, label: `${e.item} · ${describeSettings(e)}` }))]}
    />
  )
}

/** The quote as the customer gets it, shown as a page that fits the space it has. */
function SheetPreview(props: { html: string; paper: 'A4' | 'Letter' }): ReactNode {
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const page = PAGE[props.paper]
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    setWidth(el.clientWidth)
    return () => observer.disconnect()
  }, [])
  const scale = width > 0 ? width / page.width : 1
  return (
    <div ref={frame} className="relative mx-auto w-full overflow-hidden rounded-sm bg-white shadow-lg" style={{ maxWidth: page.width, aspectRatio: `${page.width} / ${page.height}` }}>
      <iframe
        title="The quote as the customer gets it"
        sandbox=""
        srcDoc={props.html}
        className="absolute top-0 left-0 origin-top-left border-0"
        style={{ width: page.width, height: page.height, transform: `scale(${scale})` }}
      />
    </div>
  )
}

function Costs(props: { quote: Quote; ladder: Quote[]; money: MoneyWords; saved: { total: number; currency: string } | null }): ReactNode {
  const { quote, ladder, money } = props
  const n = quote.quantity
  const taxed = money.taxRate > 0
  const taxName = money.taxName.trim() || 'tax'
  const share = quote.net > 0 ? (quote.profit / quote.net) * 100 : 0
  const cell = 'tabular py-1.5 pl-4 text-right whitespace-nowrap'
  return (
    <div className="mx-auto flex max-w-[680px] flex-col gap-4 px-6 py-5">
      {quote.problems.map((p) => (
        <Note key={p} tone="warn">
          {p}
        </Note>
      ))}
      <div className="grid grid-cols-3 gap-2" data-quote-result>
        <Stat label={n === 1 ? 'Price' : 'Each'} value={<span data-quote-each>{money.fmt(quote.each)}</span>} sub={taxed ? `with ${taxName}` : undefined} />
        <Stat label={`Total for ${n}`} value={<span data-quote-total>{money.fmt(quote.total)}</span>} sub={taxed ? `${money.fmt(quote.net)} before ${taxName}` : undefined} />
        <Stat label="Left for you" value={<span data-quote-profit>{money.fmt(quote.profit)}</span>} sub={quote.net > 0 ? `${share.toFixed(0)} % of the price before ${taxName}` : undefined} />
      </div>

      {quote.lines.length === 0 ? (
        <p className="m-0 text-muted">
          Nothing is priced yet. Say on the left what the job takes: material, machine time, your own time and anything else. The price list on the
          right holds what a sheet, a blank and an hour cost.
        </p>
      ) : (
        <table className="w-full border-collapse" data-quote-costs>
          <thead>
            <tr className="border-b border-line-strong text-left text-[11px] tracking-wider text-muted uppercase">
              <th className="py-1.5 font-semibold">What it costs to make</th>
              <th className={`${cell} font-semibold`}>Each</th>
              <th className={`${cell} font-semibold`}>For {n}</th>
            </tr>
          </thead>
          <tbody>
            {quote.lines.map((line, i) => (
              <tr key={i} className="border-b border-line">
                <td className="py-1.5">
                  {line.label} <span className="text-[12px] text-faint">· {line.detail}</span>
                </td>
                <td className={cell}>{money.fmt(line.amount / n)}</td>
                <td className={cell}>{money.fmt(line.amount)}</td>
              </tr>
            ))}
            <tr className="border-b border-line-strong font-semibold">
              <td className="py-1.5">Cost</td>
              <td className={cell}>{money.fmt(quote.cost / n)}</td>
              <td className={cell}>{money.fmt(quote.cost)}</td>
            </tr>
            <tr className="border-b border-line">
              <td className="py-1.5">
                Left for you{' '}
                <span className="text-[12px] text-faint">
                  · {quote.minimumUsed ? 'the least a job is priced at' : 'the markup'}
                  {quote.cost > 0 ? `, ${((quote.profit / quote.cost) * 100).toFixed(0)} % on the cost` : ''}
                </span>
              </td>
              <td className={cell}>{money.fmt(quote.profit / n)}</td>
              <td className={cell}>{money.fmt(quote.profit)}</td>
            </tr>
            {taxed && (
              <>
                <tr className="border-b border-line">
                  <td className="py-1.5">Price before {taxName}</td>
                  <td className={cell}>{money.fmt(quote.net / n)}</td>
                  <td className={cell}>{money.fmt(quote.net)}</td>
                </tr>
                <tr className="border-b border-line">
                  <td className="py-1.5">
                    {money.taxName.trim() || 'Tax'} <span className="text-[12px] text-faint">· {+money.taxRate.toFixed(2)} %</span>
                  </td>
                  <td className={cell}>{money.fmt(quote.tax / n)}</td>
                  <td className={cell}>{money.fmt(quote.tax)}</td>
                </tr>
              </>
            )}
            <tr className="font-semibold text-accent">
              <td className="py-1.5">Price</td>
              <td className={cell}>{money.fmt(quote.each)}</td>
              <td className={cell}>{money.fmt(quote.total)}</td>
            </tr>
          </tbody>
        </table>
      )}

      {props.saved && props.saved.currency === money.currency && Math.abs(props.saved.total - quote.total) >= 0.005 && (
        <Note tone="info">
          This quote was saved at {money.fmt(props.saved.total)}. As it stands now it comes to {money.fmt(quote.total)}: the quote or the price list has
          changed since. Saving it again keeps the new price.
        </Note>
      )}

      {ladder.length > 0 && (
        <table className="w-full border-collapse" data-quote-ladder>
          <thead>
            <tr className="border-b border-line-strong text-left text-[11px] tracking-wider text-muted uppercase">
              <th className="py-1.5 font-semibold">Other quantities</th>
              <th className={`${cell} font-semibold`}>Each</th>
              <th className={`${cell} font-semibold`}>Total</th>
              <th className={`${cell} font-semibold`}>Left for you</th>
            </tr>
          </thead>
          <tbody>
            {ladder.map((q) => (
              <tr key={q.quantity} className="border-b border-line">
                <td className="tabular py-1.5">{q.quantity}</td>
                <td className={cell}>{money.fmt(q.each)}</td>
                <td className={cell}>{money.fmt(q.total)}</td>
                <td className={cell}>{money.fmt(q.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function QuoteCalculatorTool(): ReactNode {
  const u = useAppUnits()
  const money = useMoney()
  const settings = useQuoteSettings()
  const d = useQuote((s) => s.draft)
  const savedId = useQuote((s) => s.savedId)
  const clean = useQuote((s) => s.clean)
  const patch = useQuote((s) => s.patch)
  const { prices, quotes, loaded, load, learnTime, forgetTimes } = useQuoteData()
  const log = useSettingsLog()
  const [view, setView] = useState<View>('costs')
  const [status, setStatus] = useState<Status>(null)
  const [timeNote, setTimeNote] = useState<Status>(null)
  const [actual, setActual] = useState(0)
  const [over, setOver] = useState(false)

  useEffect(() => {
    void load()
    void log.load()
  }, [load, log.load])

  // what was said about one quote's drawing is not said about the next quote
  useEffect(() => setTimeNote(null), [savedId, d.artwork === null])

  const quote = useMemo(() => priceQuote(d, prices, money), [d, prices, money])
  const ladder = useMemo(() => priceLadder(d, prices, money), [d, prices, money])
  const changed = useMemo(() => !sameDraft(d, clean), [d, clean])
  const saved = savedId ? (quotes.find((q) => q.id === savedId) ?? null) : null
  const paper = u.units === 'in' ? 'Letter' : 'A4'
  const sheet: SheetDetails = useMemo(
    () => ({ business: settings.business, contact: settings.contact, validDays: settings.validDays, footer: settings.footer, date: new Date(), paper, locale: money.locale }),
    [settings.business, settings.contact, settings.validDays, settings.footer, paper, money.locale]
  )
  const html = useMemo(() => quoteSheetHtml(d, quote, ladder, money, sheet), [d, quote, ladder, money, sheet])

  // ------------------------------------------------------------------ lines
  const setLine = (id: string, p: Partial<MaterialLine>): void => patch({ materials: d.materials.map((l) => (l.id === id ? { ...l, ...p } : l)) })
  const addLine = (): void => {
    const only = prices.materials.length === 1 ? prices.materials[0] : null
    patch({ materials: [...d.materials, { id: freshId(), materialId: only?.id ?? '', name: only?.name ?? '', width: 0, height: 0, count: 1 }] })
  }
  const setExtra = (id: string, p: Partial<ExtraLine>): void => patch({ extras: d.extras.map((e) => (e.id === id ? { ...e, ...p } : e)) })
  const setSteps = (p: Partial<LaserSteps>): void => patch({ steps: { ...d.steps, ...p } })
  const setLayer = (index: number, job: LayerJob): void => {
    if (!d.artwork) return
    patch({ artwork: { ...d.artwork, layers: d.artwork.layers.map((l, i) => (i === index ? { ...l, job } : l)) } })
  }

  // ------------------------------------------------------------------ artwork
  const readArtwork = (name: string, bytes: Uint8Array): void => {
    try {
      const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')
      const measure = measureArtwork(flattenSvg(parseSvg(text)), name)
      if (measure.layers.length === 0) throw new Error('Nothing in this drawing can be engraved or cut.')
      patch({ artwork: measure, timeSource: 'artwork' })
      setTimeNote(null)
    } catch (e) {
      setTimeNote({ tone: 'bad', text: message(e) })
    }
  }
  const openArtwork = async (): Promise<void> => {
    try {
      const file = await platform.openFile({ title: 'Open the artwork', filters: SVG_FILTER })
      if (file) readArtwork(file.name, file.bytes)
    } catch (e) {
      setTimeNote({ tone: 'bad', text: message(e) })
    }
  }
  const onDrop = async (e: DragEvent): Promise<void> => {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (!file) return
    if (!/\.svg$/i.test(file.name)) {
      setTimeNote({ tone: 'bad', text: 'The machine time can only be estimated from an SVG drawing: a picture does not say how large it is engraved.' })
      return
    }
    readArtwork(file.name, new Uint8Array(await file.arrayBuffer()))
  }

  const raw = useMemo(() => (d.artwork ? rawSeconds(d.artwork, d.steps) : null), [d.artwork, d.steps])
  const factor = correction(prices.timing)
  const jobsUsed = new Set((d.artwork?.layers ?? []).map((l) => l.job))
  const area = (mm2: number): string => (u.units === 'in' ? `${(mm2 / 645.16).toFixed(1)} sq in` : `${(mm2 / 100).toFixed(mm2 < 1000 ? 1 : 0)} cm²`)
  const layerWords = (l: ArtworkLayer): string => (l.kind === 'line' ? `Lines, ${u.fmt(l.length, u.units === 'in' ? 1 : 0)}` : `${l.kind === 'fill' ? 'Filled' : 'Pictures'}, ${area(l.swept)} swept`)

  const learnFrom = (): void => {
    if (!raw || !(raw.total > 0) || !(actual > 0)) return
    learnTime(raw.total, actual)
      .then(() => {
        const now = correction(useQuoteData.getState().prices.timing)
        setTimeNote({ tone: 'good', text: `Taken in. Estimates are now multiplied by ${now.toFixed(2)}.` })
        setActual(0)
      })
      .catch((e: unknown) => setTimeNote({ tone: 'bad', text: message(e) }))
  }

  // ------------------------------------------------------------------ the sheet
  const savePdf = async (): Promise<void> => {
    setStatus(null)
    try {
      const pdf = await platform.makePdf(html)
      const name = pdf
        ? await platform.saveFile({ title: 'Save the quote', defaultName: `${fileBase(d)}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }], data: pdf })
        : // a browser cannot make the PDF: the page itself is saved, to print from there
          await platform.saveFile({ title: 'Save the quote', defaultName: `${fileBase(d)}.html`, filters: [{ name: 'Web page', extensions: ['html'] }], data: html })
      if (name) setStatus({ tone: 'good', text: `Saved ${name}` })
    } catch (e) {
      setStatus({ tone: 'bad', text: message(e) })
    }
  }
  const copyText = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(quoteText(d, quote, ladder, money, sheet))
      setStatus({ tone: 'good', text: 'Copied. Paste it into an email or a message.' })
    } catch {
      setStatus({ tone: 'bad', text: 'The quote could not be copied.' })
    }
  }

  const blocked = quote.problems.length > 0 ? 'Fix what the Costs view says first' : quote.total <= 0 ? 'There is no price yet' : undefined
  const dec = u.units === 'in' ? 2 : 0

  return (
    <div
      className={`flex h-full min-h-0 ${over ? 'bg-accent-soft' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => void onDrop(e)}
    >
      <ToolPanel side="left" label="What the job takes">
        <PanelSection id="quote-calculator.job" title="1. Job">
          <Field label="What is made">
            <div className="w-[190px]">
              <TextInput ariaLabel="What is made" placeholder="Engraved slate coasters" value={d.title} onChange={(title) => patch({ title })} />
            </div>
          </Field>
          <Field label="Customer">
            <div className="w-[190px]">
              <TextInput ariaLabel="Customer" value={d.customer} onChange={(customer) => patch({ customer })} />
            </div>
          </Field>
          <Field label="Quote number">
            <div className="w-[120px]">
              <TextInput ariaLabel="Quote number" value={d.reference} onChange={(reference) => patch({ reference })} />
            </div>
          </Field>
          <Field label="Quantity">
            <NumberInput ariaLabel="Quantity" value={d.quantity} onChange={(v) => patch({ quantity: Math.max(1, Math.round(v)) })} min={1} max={1e6} decimals={0} />
          </Field>
          <Field label="Also price for" hint="Other quantities to price beside this one. They are listed on the customer's sheet too.">
            <div className="w-[120px]">
              <TextInput ariaLabel="Also price for" placeholder="10, 25, 50" value={d.ladder} onChange={(ladder) => patch({ ladder })} />
            </div>
          </Field>
        </PanelSection>

        <PanelSection id="quote-calculator.material" title="2. Material">
          {loaded && prices.materials.length === 0 && (
            <Note tone="info">The price list has no materials yet. Add your sheets and blanks under Materials on the right, then choose them here.</Note>
          )}
          {d.materials.map((line) => {
            const material = prices.materials.find((m) => m.id === line.materialId)
            const gone = line.materialId !== '' && !material
            const fit = material?.kind === 'sheet' ? sheetFit(material.width, material.height, line.width, line.height) : 0
            return (
              <div key={line.id} data-material-line className="flex flex-col gap-2 rounded-md border border-line p-2">
                <div className="flex items-center gap-1">
                  <Select
                    ariaLabel="Material"
                    width="100%"
                    value={line.materialId}
                    onChange={(id) => setLine(line.id, { materialId: id, name: prices.materials.find((m) => m.id === id)?.name ?? '' })}
                    options={[
                      { value: '', label: 'Choose a material…' },
                      ...(gone ? [{ value: line.materialId, label: `${line.name || 'A material'} (no longer in the list)` }] : []),
                      ...prices.materials.map((m) => ({ value: m.id, label: m.name }))
                    ]}
                  />
                  <RemoveButton label="Take this material out" onClick={() => patch({ materials: d.materials.filter((l) => l.id !== line.id) })} />
                </div>
                {material?.kind === 'sheet' && (
                  <>
                    <Field label="One item takes">
                      <div className="flex items-center gap-1">
                        <NumberInput ariaLabel="Sheet used, width" value={line.width} onChange={(width) => setLine(line.id, { width })} factor={u.factor} min={0} decimals={u.decimals} step={u.step} width={66} />
                        <span className="text-faint">×</span>
                        <NumberInput ariaLabel="Sheet used, height" value={line.height} onChange={(height) => setLine(line.id, { height })} factor={u.factor} unit={u.unit} min={0} decimals={u.decimals} step={u.step} width={88} />
                      </div>
                    </Field>
                    <p className="m-0 text-[12px] leading-snug text-faint">
                      {fit > 0
                        ? `${fit} of these fit a sheet of ${u.num(material.width, dec)} × ${u.fmt(material.height, dec)}.`
                        : `The piece of sheet one item uses up, with the gap to the next one. A sheet is ${u.num(material.width, dec)} × ${u.fmt(material.height, dec)}.`}
                    </p>
                  </>
                )}
                {material?.kind === 'piece' && (
                  <Field label="For each item">
                    <NumberInput ariaLabel="Pieces for each item" value={line.count} onChange={(count) => setLine(line.id, { count })} unit="pcs" min={0} decimals={2} />
                  </Field>
                )}
              </div>
            )
          })}
          <div>
            <Button small onClick={addLine}>
              <Plus size={13} /> Add a material
            </Button>
          </div>
          {d.materials.length > 0 && (
            <>
              <Field label="Items that go wrong" hint="Their material is paid for too. 5 % is one in twenty.">
                <NumberInput ariaLabel="Items that go wrong" value={d.waste} onChange={(waste) => patch({ waste })} unit="%" min={0} max={500} decimals={1} />
              </Field>
              <Toggle checked={d.wholeSheets} onChange={(wholeSheets) => patch({ wholeSheets })} label="Charge every sheet that is started" />
            </>
          )}
        </PanelSection>

        <PanelSection id="quote-calculator.time" title="3. Machine time">
          <Segmented
            full
            ariaLabel="Machine time"
            value={d.timeSource}
            onChange={(timeSource) => {
              patch({ timeSource })
              setTimeNote(null)
            }}
            options={[
              { value: 'typed', label: 'Typed in', title: 'The time laser software shows once the job is prepared' },
              { value: 'artwork', label: 'From the artwork', title: 'Estimated from the lines and filled shapes of a drawing' }
            ]}
          />
          {d.timeSource === 'typed' ? (
            <Field label="One run takes" hint="As xTool Studio shows it once the job is prepared: 12:30, or 1:02:30 from an hour up. A plain number is minutes.">
              <DurationInput ariaLabel="One run takes" value={d.runSeconds} onChange={(runSeconds) => patch({ runSeconds })} />
            </Field>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Button small onClick={() => void openArtwork()}>
                  {d.artwork ? 'Open another drawing…' : 'Open the drawing…'}
                </Button>
                {d.artwork && (
                  <span className="min-w-0 truncate text-[12px] text-faint" data-quote-artwork>
                    {d.artwork.name} · {u.num(d.artwork.width, dec)} × {u.fmt(d.artwork.height, dec)}
                  </span>
                )}
              </div>
              {!d.artwork && (
                <p className="m-0 text-[12px] leading-snug text-faint">
                  The SVG of one run, at its real size, as it goes to the laser. It can be dropped anywhere on this tool. Only its measures are kept, not the file.
                </p>
              )}
              {d.artwork && (
                <>
                  <Sub>What each colour is for</Sub>
                  {d.artwork.layers.map((layer, i) => (
                    <div key={`${layer.kind}${layer.color}`} data-quote-layer={layer.job} className="flex items-center gap-2">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-sm border border-line-strong"
                        style={{ background: layer.kind === 'image' ? 'repeating-linear-gradient(45deg, #888 0 3px, #ddd 3px 6px)' : layer.color }}
                      />
                      <span
                        className="min-w-0 flex-1 truncate"
                        title={layer.kind === 'line' ? 'The length of the lines in this colour' : 'What the head passes over to engrave this colour: every row from its first shape to its last, gaps between shapes included'}
                      >
                        {layerWords(layer)}
                      </span>
                      <Select ariaLabel={`What layer ${i + 1} is for`} width={104} value={layer.job} onChange={(job) => setLayer(i, job)} options={layer.kind === 'line' ? LINE_JOBS : FILL_JOBS} />
                    </div>
                  ))}
                  {jobsUsed.has('engrave') && (
                    <>
                      <Sub>Engraving</Sub>
                      <LogPicker job="engrave" entries={log.entries} onPick={(e) => setSteps({ engrave: { speed: e.speed, linesPerCm: e.linesPerCm, passes: e.passes } })} />
                      <Field label="Speed">
                        <NumberInput ariaLabel="Engraving speed" value={d.steps.engrave.speed} onChange={(speed) => setSteps({ engrave: { ...d.steps.engrave, speed } })} unit="mm/s" min={0.1} decimals={1} width={118} />
                      </Field>
                      <Field label="Lines per cm">
                        <NumberInput ariaLabel="Lines per cm" value={d.steps.engrave.linesPerCm} onChange={(linesPerCm) => setSteps({ engrave: { ...d.steps.engrave, linesPerCm } })} min={1} max={2000} decimals={0} />
                      </Field>
                      <Field label="Passes">
                        <NumberInput ariaLabel="Engraving passes" value={d.steps.engrave.passes} onChange={(v) => setSteps({ engrave: { ...d.steps.engrave, passes: Math.max(1, Math.round(v)) } })} min={1} max={100} decimals={0} />
                      </Field>
                    </>
                  )}
                  {(['score', 'cut'] as const)
                    .filter((job) => jobsUsed.has(job))
                    .map((job) => (
                      <div key={job} className="flex flex-col gap-2.5">
                        <Sub>{job === 'score' ? 'Scoring' : 'Cutting'}</Sub>
                        <LogPicker job={job} entries={log.entries} onPick={(e) => setSteps({ [job]: { speed: e.speed, passes: e.passes } })} />
                        <Field label="Speed">
                          <NumberInput ariaLabel={`${job === 'score' ? 'Scoring' : 'Cutting'} speed`} value={d.steps[job].speed} onChange={(speed) => setSteps({ [job]: { ...d.steps[job], speed } })} unit="mm/s" min={0.1} decimals={1} width={118} />
                        </Field>
                        <Field label="Passes">
                          <NumberInput ariaLabel={`${job === 'score' ? 'Scoring' : 'Cutting'} passes`} value={d.steps[job].passes} onChange={(v) => setSteps({ [job]: { ...d.steps[job], passes: Math.max(1, Math.round(v)) } })} min={1} max={100} decimals={0} />
                        </Field>
                      </div>
                    ))}
                  {raw && (
                    <div className="flex flex-col gap-1 rounded-md border border-line bg-raised px-3 py-2" data-quote-estimate>
                      {raw.engrave > 0 && <Readout label="Engraving" value={describeDuration(raw.engrave)} />}
                      {raw.score > 0 && <Readout label="Scoring" value={describeDuration(raw.score)} />}
                      {raw.cut > 0 && <Readout label="Cutting" value={describeDuration(raw.cut)} />}
                      <Readout
                        label="Learned from real jobs"
                        value={prices.timing.length > 0 ? `× ${factor.toFixed(2)}` : 'nothing yet'}
                        title="The plain sums leave out speeding up, slowing down and the moves between shapes. What real jobs took puts that back."
                      />
                      <Readout label="One run, about" value={describeDuration(raw.total * factor)} strong />
                    </div>
                  )}
                  <Field label="It really took" hint="Once the job has run, type in what it took. The next estimates are corrected by it.">
                    <div className="flex items-center gap-1.5">
                      <DurationInput ariaLabel="It really took" value={actual} onChange={setActual} width={84} />
                      <Button small disabled={!raw || !(raw.total > 0) || !(actual > 0)} onClick={learnFrom}>
                        Learn
                      </Button>
                    </div>
                  </Field>
                  {prices.timing.length > 0 && (
                    <div className="flex items-center justify-between gap-2 text-[12px] text-faint">
                      <span>
                        Corrected by {prices.timing.length} timed {prices.timing.length === 1 ? 'job' : 'jobs'}.
                      </span>
                      <Button small variant="ghost" onClick={() => void forgetTimes().then(() => setTimeNote(null))}>
                        Forget them
                      </Button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {timeNote && <Note tone={timeNote.tone}>{timeNote.text}</Note>}
          <Field label="Items made in one run" hint="How many the laser makes each time it is started.">
            <NumberInput ariaLabel="Items made in one run" value={d.perRun} onChange={(v) => patch({ perRun: Math.max(1, Math.round(v)) })} min={1} max={1e6} decimals={0} />
          </Field>
          <Readout label="Machine time for each item" value={quote.secondsEach > 0 ? describeDuration(quote.secondsEach) : 'none'} />
        </PanelSection>

        <PanelSection id="quote-calculator.labour" title="4. Your time">
          <Field label="Once for the job" hint="Drawing, preparing the file, setting up.">
            <NumberInput ariaLabel="Once for the job" value={d.setupMinutes} onChange={(setupMinutes) => patch({ setupMinutes })} unit="min" min={0} decimals={1} />
          </Field>
          <Field label="For every item" hint="Loading, cleaning, packing.">
            <NumberInput ariaLabel="For every item" value={d.handlingMinutes} onChange={(handlingMinutes) => patch({ handlingMinutes })} unit="min" min={0} decimals={1} />
          </Field>
        </PanelSection>

        <PanelSection id="quote-calculator.extras" title="5. Other costs">
          {d.extras.map((extra) => (
            <div key={extra.id} data-extra-line className="flex flex-col gap-1.5 rounded-md border border-line p-2">
              <div className="flex items-center gap-1">
                <TextInput ariaLabel="What the cost is for" placeholder="Masking tape, gift box, postage" value={extra.label} onChange={(label) => setExtra(extra.id, { label })} />
                <RemoveButton label="Take this cost out" onClick={() => patch({ extras: d.extras.filter((e) => e.id !== extra.id) })} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <Segmented
                  ariaLabel="How the cost counts"
                  value={extra.per}
                  onChange={(per) => setExtra(extra.id, { per })}
                  options={[
                    { value: 'item', label: 'For each item' },
                    { value: 'job', label: 'Once' }
                  ]}
                />
                <MoneyInput ariaLabel="Cost" unit={money.symbol} value={extra.amount} onChange={(amount) => setExtra(extra.id, { amount })} width={96} />
              </div>
            </div>
          ))}
          <div>
            <Button small onClick={() => patch({ extras: [...d.extras, { id: freshId(), label: '', amount: 0, per: 'item' }] })}>
              <Plus size={13} /> Add a cost
            </Button>
          </div>
        </PanelSection>

        <PanelSection id="quote-calculator.price" title="6. Price">
          <Segmented
            full
            ariaLabel="How the price is set"
            value={d.markupKind}
            onChange={(markupKind) => patch({ markupKind })}
            options={[
              { value: 'markup', label: 'Markup on the cost', title: 'The price is the cost and this much of it on top' },
              { value: 'margin', label: 'Margin of the price', title: 'This much of the price is left once the costs are paid' }
            ]}
          />
          <Field label={d.markupKind === 'markup' ? 'On top of the cost' : 'Of the price is yours'}>
            <NumberInput ariaLabel="Markup" value={d.markup} onChange={(markup) => patch({ markup })} unit="%" min={0} max={d.markupKind === 'margin' ? 95 : 1000} decimals={1} />
          </Field>
          <div className="flex flex-col gap-1">
            <span>Notes for the customer</span>
            <TextArea ariaLabel="Notes for the customer" rows={3} placeholder="Ready in a week. Pick-up or post." value={d.notes} onChange={(notes) => patch({ notes })} />
          </div>
        </PanelSection>
      </ToolPanel>

      <main className="flex min-w-0 flex-1 flex-col bg-bg">
        <div className="flex min-h-11 shrink-0 items-center gap-3 border-b border-line px-2 py-1.5">
          <PanelToggle side="left" />
          <Segmented
            ariaLabel="Show"
            value={view}
            onChange={setView}
            options={[
              { value: 'costs', label: 'Costs', title: 'What the job costs to make and what is left for you' },
              { value: 'sheet', label: 'Customer sheet', title: 'The quote as the customer gets it' }
            ]}
          />
          <h2 className="m-0 min-w-0 flex-1 truncate text-[13px] font-semibold">{quoteName(d)}</h2>
          <span className="shrink-0 text-[12px] text-faint" data-quote-state>
            {saved ? (changed ? 'Changes not saved' : `Saved ${saved.updated.slice(0, 10)}`) : 'Not saved'}
          </span>
          <PanelToggle side="right" />
        </div>
        {view === 'costs' ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <Costs quote={quote} ladder={ladder} money={money} saved={saved && !changed ? saved : null} />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2">
              <Button variant="primary" small disabled={blocked !== undefined} title={blocked} onClick={() => void savePdf()}>
                <FileDown size={13} /> Save as a PDF…
              </Button>
              <Button small disabled={blocked !== undefined} title={blocked} onClick={() => void copyText()}>
                <ClipboardCopy size={13} /> Copy as text
              </Button>
              <span role="status" className={`min-w-0 flex-1 truncate text-[12px] ${status?.tone === 'bad' ? 'text-bad' : 'text-muted'}`}>
                {status?.text ?? (blocked ? `${blocked}.` : 'Who the quote is from, the tax and the currency are in Settings.')}
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-raised p-6">
              <SheetPreview html={html} paper={paper} />
            </div>
          </div>
        )}
      </main>

      <QuoteLists quote={quote} changed={changed} />
    </div>
  )
}
