import { Plus } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { PanelSection, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { BLANK_DRAFT, type MaterialKind, type PricedMaterial, type Quote, type SavedQuote, formatMoney, quoteName } from '../../core/quote'
import { Button, Field, Note, NumberInput, Segmented, Select, TextInput } from '../../ui/controls'
import { MoneyInput, useMoney } from './parts'
import { useQuote, useQuoteData } from './store'

type MaterialDraft = Omit<PricedMaterial, 'id'>
const NEW_MATERIAL: MaterialDraft = { name: '', kind: 'sheet', price: 0, width: 600, height: 300 }

/** Where the user is going while the quote on screen has changes that are not saved. */
type Leaving = { to: 'new' } | { to: 'open'; quote: SavedQuote } | null

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** The right panel: the quotes that were saved, the hourly rates and the materials of the price list. */
export function QuoteLists(props: { quote: Quote; changed: boolean }): ReactNode {
  const u = useAppUnits()
  const money = useMoney()
  const draft = useQuote((s) => s.draft)
  const savedId = useQuote((s) => s.savedId)
  const show = useQuote((s) => s.show)
  const { prices, quotes, loaded, setRates, saveMaterial, removeMaterial, saveQuote, removeQuote } = useQuoteData()
  const [leaving, setLeaving] = useState<Leaving>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** the material being edited: its id, 'new', or null when the form is closed */
  const [editing, setEditing] = useState<string | null>(null)
  const [material, setMaterial] = useState<MaterialDraft>(NEW_MATERIAL)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const fail = (e: unknown): void => setProblem(message(e))
  const dec = u.units === 'in' ? 2 : 0
  const current = savedId ? (quotes.find((q) => q.id === savedId) ?? null) : null
  const blank = { ...BLANK_DRAFT, markup: prices.rates.markup, steps: draft.steps }
  // a quote that was never saved and holds nothing has nothing to lose
  const unsaved = props.changed && (current !== null || props.quote.lines.length > 0 || draft.title.trim() !== '')

  // ------------------------------------------------------------------ saved quotes
  const save = async (): Promise<boolean> => {
    try {
      setProblem(null)
      const id = await saveQuote(current?.id ?? null, draft, props.quote.total, props.quote.each, money.currency)
      show(draft, id)
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }
  const go = (where: NonNullable<Leaving>): void => {
    setLeaving(null)
    setConfirmDelete(false)
    setProblem(null)
    if (where.to === 'new') show(blank, null)
    else show(where.quote.draft, where.quote.id)
  }
  const leave = (where: NonNullable<Leaving>): void => {
    if (where.to === 'open' && where.quote.id === savedId) return
    if (unsaved) setLeaving(where)
    else go(where)
  }
  const copy = (): void => {
    // the copy is a new quote from the start: it has no number yet and nothing of it is saved
    useQuote.setState({ draft: { ...draft, reference: '' }, savedId: null, clean: blank })
    setConfirmDelete(false)
  }

  // ------------------------------------------------------------------ materials
  const edit = (m: PricedMaterial | null): void => {
    setEditing(m ? m.id : 'new')
    setMaterial(m ? { name: m.name, kind: m.kind, price: m.price, width: m.width || NEW_MATERIAL.width, height: m.height || NEW_MATERIAL.height } : NEW_MATERIAL)
    setConfirmRemove(false)
  }
  const materialOk = material.name.trim() !== '' && (material.kind === 'piece' || (material.width > 0 && material.height > 0))
  const keepMaterial = (): void => {
    saveMaterial(editing === 'new' ? null : editing, material)
      .then(() => setEditing(null))
      .catch(fail)
  }

  const steps = [0, 0.05, 0.1, 0.5, 1, 5, 10]
  const rounding = steps.includes(prices.rates.roundTo) ? steps : [...steps, prices.rates.roundTo].sort((a, b) => a - b)

  return (
    <ToolPanel side="right" label="Saved quotes and the price list">
      <PanelSection id="quote-calculator.saved" title="Saved quotes">
        <div className="flex flex-wrap gap-1.5">
          <Button small variant="primary" disabled={current !== null && !props.changed} onClick={() => void save()}>
            {current ? 'Save changes' : 'Save the quote'}
          </Button>
          <Button small onClick={() => leave({ to: 'new' })}>
            <Plus size={13} /> New quote
          </Button>
          {current && (
            <Button small onClick={copy} title="A new quote with the same job, to change for another customer or quantity">
              Copy
            </Button>
          )}
        </div>
        {leaving && (
          <Note tone="warn">
            <div className="flex flex-col gap-2">
              <span>The quote on screen has changes that are not saved.</span>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  small
                  variant="primary"
                  onClick={() => {
                    const where = leaving
                    void save().then((ok) => ok && go(where))
                  }}
                >
                  Save them first
                </Button>
                <Button small onClick={() => go(leaving)}>
                  Leave them
                </Button>
                <Button small variant="ghost" onClick={() => setLeaving(null)}>
                  Stay
                </Button>
              </div>
            </div>
          </Note>
        )}
        {problem && <Note tone="bad">{problem}</Note>}
        {loaded && quotes.length === 0 && <p className="m-0 text-[12px] leading-snug text-faint">No quote is saved yet. A saved quote keeps the job and the price it came to, to look up or copy later.</p>}
        {quotes.length > 0 && (
          <div className="-mx-4 max-h-[260px] overflow-y-auto border-y border-line">
            {quotes.map((q) => (
              <button
                key={q.id}
                type="button"
                data-saved-quote={q.id}
                aria-current={q.id === savedId ? 'true' : undefined}
                onClick={() => leave({ to: 'open', quote: q })}
                className={`flex w-full items-baseline gap-2 border-b border-line px-4 py-1.5 text-left last:border-b-0 ${q.id === savedId ? 'bg-accent-soft' : 'hover:bg-raised'}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{quoteName(q.draft)}</span>
                  <span className="tabular block truncate text-[12px] text-faint">
                    {q.updated.slice(0, 10)} · {q.draft.quantity} {q.draft.quantity === 1 ? 'item' : 'items'}
                  </span>
                </span>
                <span className="tabular shrink-0">{formatMoney(q.total, q.currency || money.currency, money.locale)}</span>
              </button>
            ))}
          </div>
        )}
        {current &&
          (confirmDelete ? (
            <div className="flex items-center gap-1.5">
              <Button
                small
                onClick={() => {
                  removeQuote(current.id)
                    .then(() => go({ to: 'new' }))
                    .catch(fail)
                }}
              >
                Yes, delete it
              </Button>
              <Button small variant="ghost" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </div>
          ) : (
            <div>
              <Button small variant="ghost" onClick={() => setConfirmDelete(true)}>
                Delete this quote…
              </Button>
            </div>
          ))}
      </PanelSection>

      <PanelSection id="quote-calculator.rates" title="Rates">
        <Field label="The laser, an hour" hint="What an hour of the machine running is worth: wear, power, and your being there.">
          <MoneyInput ariaLabel="The laser, an hour" unit={money.symbol} value={prices.rates.machine} onChange={(machine) => void setRates({ machine }).catch(fail)} />
        </Field>
        <Field label="Your time, an hour">
          <MoneyInput ariaLabel="Your time, an hour" unit={money.symbol} value={prices.rates.labour} onChange={(labour) => void setRates({ labour }).catch(fail)} />
        </Field>
        <Field label="Least for a job" hint="No job is priced under this, before tax. 0 for none.">
          <MoneyInput ariaLabel="Least for a job" unit={money.symbol} value={prices.rates.minimum} onChange={(minimum) => void setRates({ minimum }).catch(fail)} />
        </Field>
        <Field label="Markup of a new quote">
          <NumberInput ariaLabel="Markup of a new quote" value={prices.rates.markup} onChange={(markup) => void setRates({ markup }).catch(fail)} unit="%" min={0} max={1000} decimals={1} />
        </Field>
        <Field label="Round an item's price to">
          <Select
            ariaLabel="Round an item's price to"
            width={118}
            value={String(prices.rates.roundTo)}
            onChange={(v) => void setRates({ roundTo: Number(v) }).catch(fail)}
            options={rounding.map((step) => ({ value: String(step), label: step === 0 ? 'the cent' : money.fmt(step) }))}
          />
        </Field>
      </PanelSection>

      <PanelSection id="quote-calculator.materials" title="Materials">
        {loaded && prices.materials.length === 0 && editing === null && (
          <p className="m-0 text-[12px] leading-snug text-faint">What you buy to make things from: sheets that items are cut out of, and blanks bought by the piece.</p>
        )}
        {prices.materials.length > 0 && (
          <div className="-mx-4 border-y border-line">
            {prices.materials.map((m) => (
              <button
                key={m.id}
                type="button"
                data-priced-material={m.id}
                aria-current={m.id === editing ? 'true' : undefined}
                onClick={() => edit(m)}
                className={`flex w-full items-baseline gap-2 border-b border-line px-4 py-1.5 text-left last:border-b-0 ${m.id === editing ? 'bg-accent-soft' : 'hover:bg-raised'}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{m.name}</span>
                  <span className="tabular block truncate text-[12px] text-faint">{m.kind === 'sheet' ? `sheet of ${u.num(m.width, dec)} × ${u.fmt(m.height, dec)}` : 'by the piece'}</span>
                </span>
                <span className="tabular shrink-0">{money.fmt(m.price)}</span>
              </button>
            ))}
          </div>
        )}
        {editing === null ? (
          <div>
            <Button small onClick={() => edit(null)}>
              <Plus size={13} /> Add a material
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 rounded-md border border-line p-2" data-material-form>
            <TextInput ariaLabel="Material name" placeholder="Birch plywood 3 mm" value={material.name} onChange={(name) => setMaterial({ ...material, name })} />
            <Segmented<MaterialKind>
              full
              ariaLabel="Bought as"
              value={material.kind}
              onChange={(kind) => setMaterial({ ...material, kind })}
              options={[
                { value: 'sheet', label: 'A sheet', title: 'Items are cut out of it' },
                { value: 'piece', label: 'By the piece', title: 'A blank: one tumbler, one coaster' }
              ]}
            />
            <Field label={material.kind === 'sheet' ? 'A sheet costs' : 'One costs'}>
              <MoneyInput ariaLabel="Material price" unit={money.symbol} value={material.price} onChange={(price) => setMaterial({ ...material, price })} />
            </Field>
            {material.kind === 'sheet' && (
              <Field label="Sheet size">
                <div className="flex items-center gap-1">
                  <NumberInput ariaLabel="Sheet width" value={material.width} onChange={(width) => setMaterial({ ...material, width })} factor={u.factor} min={1} decimals={u.decimals} step={u.step} width={66} />
                  <span className="text-faint">×</span>
                  <NumberInput ariaLabel="Sheet height" value={material.height} onChange={(height) => setMaterial({ ...material, height })} factor={u.factor} unit={u.unit} min={1} decimals={u.decimals} step={u.step} width={88} />
                </div>
              </Field>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              <Button small variant="primary" disabled={!materialOk} title={materialOk ? undefined : 'Give the material a name first'} onClick={keepMaterial}>
                {editing === 'new' ? 'Add to the list' : 'Save changes'}
              </Button>
              <Button small variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <div className="flex-1" />
              {editing !== 'new' &&
                (confirmRemove ? (
                  <Button
                    small
                    onClick={() => {
                      removeMaterial(editing)
                        .then(() => setEditing(null))
                        .catch(fail)
                    }}
                  >
                    Yes, remove it
                  </Button>
                ) : (
                  <Button small variant="ghost" onClick={() => setConfirmRemove(true)}>
                    Remove…
                  </Button>
                ))}
            </div>
          </div>
        )}
      </PanelSection>
    </ToolPanel>
  )
}
