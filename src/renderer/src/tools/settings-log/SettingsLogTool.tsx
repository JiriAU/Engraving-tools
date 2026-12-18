import { Download, ImagePlus, Plus, Upload } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { PanelToggle, ToolPanel } from '../../app/Panels'
import { useSettingsLog } from '../../app/settingsLog'
import {
  EMPTY_DRAFT,
  JOB_LABEL,
  type LogDraft,
  type LogEntry,
  type LogResult,
  RESULT_LABEL,
  describeSettings,
  searchLog,
  serializeLog
} from '../../core/settingsLog'
import { platform } from '../../platform'
import { Button, Field, Note, NumberInput, Segmented, TextArea, TextInput } from '../../ui/controls'
import { shrinkPhoto } from '../../ui/photo'

const JSON_FILTER = [{ name: 'Settings log', extensions: ['json'] }]
const PHOTO_FILTER = [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png', 'webp'] }]

const RESULT_TONE: Record<LogResult, string> = {
  worked: 'border-good/40 bg-good/10 text-good',
  usable: 'border-warn/40 bg-warn/10 text-warn',
  failed: 'border-bad/40 bg-bad/10 text-bad'
}

function draftOf(e: LogEntry): LogDraft {
  const { id: _id, created: _created, updated: _updated, ...draft } = e
  return draft
}

function ResultBadge(props: { result: LogResult }): ReactNode {
  return <span className={`shrink-0 rounded border px-1.5 text-[11px] leading-[18px] ${RESULT_TONE[props.result]}`}>{RESULT_LABEL[props.result]}</span>
}

type Message = { tone: 'good' | 'bad'; text: string } | null

export function SettingsLogTool(): ReactNode {
  const { entries, loaded, load, save, remove, importText } = useSettingsLog()
  const [query, setQuery] = useState('')
  /** the entry being edited; null while a new one is being written */
  const [selected, setSelected] = useState<string | null>(null)
  const [draft, setDraft] = useState<LogDraft>(EMPTY_DRAFT)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [message, setMessage] = useState<Message>(null)

  useEffect(() => {
    void load()
  }, [load])

  const shown = useMemo(() => searchLog(entries, query), [entries, query])
  const current = selected ? (entries.find((e) => e.id === selected) ?? null) : null
  const changed = current ? JSON.stringify(draftOf(current)) !== JSON.stringify(draft) : JSON.stringify(draft) !== JSON.stringify(EMPTY_DRAFT)
  const patch = (p: Partial<LogDraft>): void => setDraft((d) => ({ ...d, ...p }))
  const fail = (e: unknown): void => setMessage({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })

  const open = (e: LogEntry): void => {
    setSelected(e.id)
    setDraft(draftOf(e))
    setConfirmDelete(false)
    setMessage(null)
  }
  const startNew = (from: LogDraft = EMPTY_DRAFT): void => {
    setSelected(null)
    setDraft(from)
    setConfirmDelete(false)
    setMessage(null)
  }

  const onSave = (): void => {
    save(selected, draft)
      .then((id) => {
        setSelected(id)
        setDraft((d) => ({ ...d, item: d.item.trim(), material: d.material.trim(), module: d.module.trim() }))
        setMessage({ tone: 'good', text: 'Saved' })
      })
      .catch(fail)
  }

  const onExport = (): void => {
    platform
      .saveFile({ title: 'Export settings log', defaultName: `settings-log-${new Date().toISOString().slice(0, 10)}.json`, filters: JSON_FILTER, data: serializeLog(entries) })
      .then((name) => name && setMessage({ tone: 'good', text: `Exported ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} to ${name}` }))
      .catch(fail)
  }

  const onImport = async (): Promise<void> => {
    try {
      const file = await platform.openFile({ title: 'Import settings log', filters: JSON_FILTER })
      if (!file) return
      const result = await importText(new TextDecoder().decode(file.bytes))
      if (!result) setMessage({ tone: 'bad', text: `${file.name} holds no settings log entries.` })
      else setMessage({ tone: 'good', text: `Imported ${file.name}: ${result.added} added, ${result.updated} updated.` })
    } catch (e) {
      fail(e)
    }
  }

  const onPhoto = async (): Promise<void> => {
    try {
      const file = await platform.openFile({ title: 'Photo of the result', filters: PHOTO_FILTER })
      if (file) patch({ photo: await shrinkPhoto(file.bytes) })
    } catch (e) {
      fail(e)
    }
  }

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Log entries">
        {/* the search stays in view while the list scrolls under it */}
        <div className="sticky top-0 z-10 flex flex-col gap-2 border-b border-line bg-panel px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">Settings log</span>
            <span className="tabular text-[12px] text-faint">
              {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>
          <TextInput ariaLabel="Search the log" placeholder="Search: slate, roller, failed…" value={query} onChange={setQuery} />
          <div className="flex gap-1.5">
            <Button small variant="primary" onClick={() => startNew()}>
              <Plus size={13} /> New entry
            </Button>
            <div className="flex-1" />
            <Button small onClick={onExport} disabled={entries.length === 0} title="Save the whole log as one file, for backup or another computer">
              <Download size={13} /> Export
            </Button>
            <Button small onClick={() => void onImport()} title="Bring in a log exported from this app. Nothing already here is lost.">
              <Upload size={13} /> Import
            </Button>
          </div>
        </div>
        <div>
          {loaded && entries.length === 0 && (
            <p className="m-0 px-4 py-4 text-[12.5px] leading-snug text-faint">
              Nothing logged yet. Write down settings as you test them, the ones that failed too: "too hot, coating browned"
              saves trying it again.
            </p>
          )}
          {entries.length > 0 && shown.length === 0 && <p className="m-0 px-4 py-4 text-[12.5px] text-faint">Nothing matches that search.</p>}
          {shown.map((e) => (
            <button
              key={e.id}
              type="button"
              data-entry={e.id}
              aria-current={e.id === selected ? 'true' : undefined}
              onClick={() => open(e)}
              className={`flex w-full items-center gap-2.5 border-b border-line px-4 py-2 text-left transition-colors ${
                e.id === selected ? 'bg-accent-soft' : 'hover:bg-raised'
              }`}
            >
              {e.photo && <img src={e.photo} alt="" className="h-9 w-9 shrink-0 rounded object-cover" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{e.item}</span>
                <span className="block truncate text-[12px] text-muted">{[e.material, e.module].filter(Boolean).join(' · ') || JOB_LABEL[e.job]}</span>
                <span className="tabular block truncate text-[12px] text-faint">
                  {JOB_LABEL[e.job]} · {describeSettings(e)}
                </span>
              </span>
              <ResultBadge result={e.result} />
            </button>
          ))}
        </div>
      </ToolPanel>

      <main className="flex min-w-0 flex-1 flex-col bg-bg">
        <div className="flex min-h-11 shrink-0 items-center gap-3 border-b border-line px-2 py-1.5">
          <PanelToggle side="left" />
          <h2 className="m-0 min-w-0 flex-1 truncate text-[13px] font-semibold">{current ? current.item : 'New entry'}</h2>
          {current && <span className="tabular shrink-0 pr-2 text-[12px] text-faint">Logged {current.created.slice(0, 10)}</span>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-[560px] flex-col gap-2.5 px-6 py-5">

            <Field label="Item" hint="What you made or tested on.">
              <div className="w-[300px]">
                <TextInput ariaLabel="Item" placeholder="Black 20 oz tumbler" value={draft.item} onChange={(item) => patch({ item })} />
              </div>
            </Field>
            <Field label="Material">
              <div className="w-[300px]">
                <TextInput ariaLabel="Material" placeholder="Powder-coated steel" value={draft.material} onChange={(material) => patch({ material })} />
              </div>
            </Field>
            <Field label="Laser module">
              <div className="w-[300px]">
                <TextInput ariaLabel="Laser module" placeholder="20 W diode" value={draft.module} onChange={(module) => patch({ module })} />
              </div>
            </Field>
            <Field label="Job">
              <Segmented
                ariaLabel="Job"
                value={draft.job}
                onChange={(job) => patch({ job })}
                options={[
                  { value: 'engrave', label: 'Engrave' },
                  { value: 'score', label: 'Score' },
                  { value: 'cut', label: 'Cut' }
                ]}
              />
            </Field>
            <Field label="Power">
              <NumberInput ariaLabel="Power" value={draft.power} onChange={(power) => patch({ power })} unit="%" min={0} max={100} decimals={1} />
            </Field>
            <Field label="Speed">
              <NumberInput ariaLabel="Speed" value={draft.speed} onChange={(speed) => patch({ speed })} unit="mm/s" min={0.1} decimals={1} width={130} />
            </Field>
            {draft.job === 'engrave' && (
              <Field label="Lines per cm">
                <NumberInput ariaLabel="Lines per cm" value={draft.linesPerCm} onChange={(linesPerCm) => patch({ linesPerCm })} min={1} decimals={0} />
              </Field>
            )}
            <Field label="Passes">
              <NumberInput ariaLabel="Passes" value={draft.passes} onChange={(passes) => patch({ passes: Math.max(1, Math.round(passes)) })} min={1} decimals={0} />
            </Field>
            <Field label="Rotary">
              <Segmented
                ariaLabel="Rotary"
                value={draft.rotary}
                onChange={(rotary) => patch({ rotary })}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'chuck', label: 'Chuck' },
                  { value: 'roller', label: 'Roller' }
                ]}
              />
            </Field>
            <Field label="How it came out">
              <Segmented
                ariaLabel="How it came out"
                value={draft.result}
                onChange={(result) => patch({ result })}
                options={[
                  { value: 'worked', label: 'Worked' },
                  { value: 'usable', label: 'So-so' },
                  { value: 'failed', label: 'Failed' }
                ]}
              />
            </Field>
            <div className="flex flex-col gap-1">
              <span>Notes</span>
              <TextArea ariaLabel="Notes" placeholder="Focus, air assist, masking, what you would change next time…" value={draft.notes} onChange={(notes) => patch({ notes })} />
            </div>

            <div className="flex flex-col gap-1.5">
              <span>Photo of the result</span>
              {draft.photo && <img src={draft.photo} alt="The result" className="max-h-[260px] self-start rounded-md border border-line" />}
              <div className="flex gap-1.5">
                <Button small onClick={() => void onPhoto()}>
                  <ImagePlus size={13} /> {draft.photo ? 'Replace photo…' : 'Add photo…'}
                </Button>
                {draft.photo && (
                  <Button small variant="ghost" onClick={() => patch({ photo: '' })}>
                    Remove photo
                  </Button>
                )}
              </div>
              <p className="m-0 text-[12px] leading-snug text-faint">A small copy is kept inside the log, so it travels with an export and the original can be moved or deleted.</p>
            </div>

            {message && <Note tone={message.tone}>{message.text}</Note>}

            <div className="mt-1 flex items-center gap-1.5 border-t border-line pt-3">
              <Button variant="primary" disabled={draft.item.trim() === '' || !changed} title={draft.item.trim() === '' ? 'Give the entry an item name first' : undefined} onClick={onSave}>
                {current ? 'Save changes' : 'Save entry'}
              </Button>
              {current && (
                <Button onClick={() => startNew({ ...draftOf(current), photo: '', notes: '', result: 'worked' })} title="A new entry with the same settings, to change and test again">
                  Copy to a new entry
                </Button>
              )}
              <div className="flex-1" />
              {changed && <span className="text-[12px] text-faint">Not saved yet</span>}
              {current &&
                (confirmDelete ? (
                  <>
                    <Button
                      onClick={() => {
                        remove(current.id)
                          .then(() => startNew())
                          .catch(fail)
                      }}
                    >
                      Yes, delete it
                    </Button>
                    <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                      Keep
                    </Button>
                  </>
                ) : (
                  <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                    Delete…
                  </Button>
                ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
