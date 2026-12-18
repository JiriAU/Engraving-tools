import { type ReactNode, useEffect, useState } from 'react'
import { useFonts } from '../../../app/fonts'
import { defaultFont } from '../../../core/text/library'
import { listFromCsv } from '../../../core/text/names'
import { platform } from '../../../platform'
import { Button, Field, Note, NumberInput, Segmented, Select, Stat, TextArea, TextInput, Toggle } from '../../../ui/controls'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { useUnits } from '../units'
import { Group, Lead } from './shared'

const FONT_FILES = [{ name: 'Fonts', extensions: ['ttf', 'otf', 'ttc', 'woff', 'woff2'] }]
const LIST_FILES = [{ name: 'Lists', extensions: ['txt', 'csv'] }]

function listed(names: string[]): string {
  const shown = names.slice(0, 4).join(', ')
  return names.length > 4 ? `${shown} and ${names.length - 4} more` : shown
}

export function NamesPanel(): ReactNode {
  const n = useSettings((s) => s.names)
  const patch = useSettings((s) => s.patchNames)
  const isPattern = useSettings((s) => s.variant === 'pattern')
  const u = useUnits()
  const { layout, names } = usePipeline()
  const fonts = useFonts()
  const [problem, setProblem] = useState<string | null>(null)

  const loadFonts = fonts.load
  useEffect(() => {
    if (n.enabled) void loadFonts()
  }, [n.enabled, loadFonts])

  // Start with a plain font, so the first name shows as soon as it is typed.
  useEffect(() => {
    if (!n.enabled || !fonts.loaded || n.fontId !== '') return
    const first = defaultFont(fonts.fonts)
    if (first) patch({ fontId: first.id, fontLabel: `${first.family} ${first.style}` })
  }, [n.enabled, n.fontId, fonts.loaded, fonts.fonts, patch])

  const run = (job: () => Promise<void>): void => {
    setProblem(null)
    job().catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)))
  }

  const addFont = (): void =>
    run(async () => {
      const file = await platform.openFile({ title: 'Add a font file', filters: FONT_FILES })
      if (!file) return
      const font = await fonts.add(file.name, file.bytes)
      patch({ fontId: font.id, fontLabel: `${font.family} ${font.style}` })
    })

  const loadList = (): void =>
    run(async () => {
      const file = await platform.openFile({ title: 'Load a list of names', filters: LIST_FILES })
      if (!file) return
      const text = new TextDecoder().decode(file.bytes).replace(/^\uFEFF/, '')
      patch({ list: /\.csv$/i.test(file.name) ? listFromCsv(text) : text, shown: 0 })
    })

  const chosen = fonts.fonts.find((f) => f.id === n.fontId)
  const fontOptions = [
    ...(n.fontId !== '' && fonts.loaded && !chosen ? [{ value: n.fontId, label: `${n.fontLabel || 'Font'} (not found)` }] : []),
    ...fonts.fonts.map((f) => ({ value: f.id, label: `${f.family} ${f.style}${f.source === 'added' ? ' (added)' : ''}` }))
  ]
  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const d = u.unit === 'in' ? 3 : 1
  const sum = names.summary
  const hasSecond = n.second.trim() !== '' || names.rows.some((r) => r.second !== '')

  if (isPattern) {
    return <Lead>Names go on a logo or a continuous wrap. A pattern wrap repeats its shapes and takes no name.</Lead>
  }

  return (
    <>
      <Lead>
        For the same job repeated with one word changed: every name in a list gets its own file, with the artwork
        behind it, if there is any.
      </Lead>
      <Toggle checked={n.enabled} onChange={(enabled) => patch({ enabled })} label="Add a name from a list" />

      {n.enabled && (
        <>
          <TextArea ariaLabel="Names" rows={7} value={n.list} onChange={(list) => patch({ list })} placeholder={'One name per line\nAnna\nBen | Best man'} />
          <p className="m-0 text-[12px] leading-snug text-faint">
            One name per line. A second line for a name follows after a | or a tab, as pasted from two spreadsheet
            columns.
          </p>
          <Button small onClick={loadList}>
            Load a list (.txt or .csv)…
          </Button>

          <Group title="Lettering">
            <Field label="Font">
              <Select
                ariaLabel="Font"
                width={220}
                value={n.fontId}
                onChange={(fontId) => {
                  const f = fonts.fonts.find((x) => x.id === fontId)
                  if (f) patch({ fontId, fontLabel: `${f.family} ${f.style}` })
                }}
                options={fontOptions.length > 0 ? fontOptions : [{ value: '', label: fonts.loaded ? 'No fonts found' : 'Looking for fonts…' }]}
              />
            </Field>
            <div className="flex gap-2">
              <Button small onClick={addFont}>
                Add a font file…
              </Button>
              {chosen?.source === 'added' && (
                <Button small onClick={() => run(() => fonts.remove(chosen.id).then(() => patch({ fontId: '', fontLabel: '' })))}>
                  Remove this font
                </Button>
              )}
            </div>
            {fonts.installedError && <p className="m-0 text-[12px] leading-snug text-faint">{fonts.installedError}</p>}
            <Field label="Letter height" hint="The height of a capital letter on the tumbler.">
              <NumberInput value={n.capHeight} onChange={(capHeight) => patch({ capHeight })} min={0.5} {...num} />
            </Field>
            <div className="flex flex-col gap-1">
              <span className="text-text">Second line for every name</span>
              <TextInput ariaLabel="Second line for every name" value={n.second} onChange={(second) => patch({ second })} placeholder="Optional, such as a date or a title" />
            </div>
            {hasSecond && (
              <Field label="Second line height">
                <NumberInput value={n.secondHeight} onChange={(secondHeight) => patch({ secondHeight })} min={0.5} {...num} />
              </Field>
            )}
          </Group>

          <Group title="Place and size">
            <Field label="Move right" hint="From the middle of the artwork. Negative moves left.">
              <NumberInput value={n.dx} onChange={(dx) => patch({ dx })} {...num} />
            </Field>
            <Field label="Move down" hint="Negative moves up, towards the rim.">
              <NumberInput value={n.dy} onChange={(dy) => patch({ dy })} {...num} />
            </Field>
            <Field label="Widest a name may be" hint={layout ? `The artwork is ${u.fmt(layout.designW, d)} wide.` : undefined}>
              <NumberInput value={n.maxWidth > 0 ? n.maxWidth : (layout?.designW ?? 0)} onChange={(maxWidth) => patch({ maxWidth: Math.max(0, maxWidth) })} min={1} {...num} />
            </Field>
            <Field label="Longer names">
              <Segmented
                ariaLabel="Longer names"
                value={n.rule}
                onChange={(rule) => patch({ rule })}
                options={[
                  { value: 'shrink', label: 'Shrink to fit', title: 'Smaller letters, so every name fits the width' },
                  { value: 'wider', label: 'Keep the height', title: 'Every name has the same letter height; long ones run wider' }
                ]}
              />
            </Field>
          </Group>

          {names.on && (
            <Group title="Check">
              <Field label="Show in the preview">
                <Select
                  ariaLabel="Show in the preview"
                  width={200}
                  value={String(names.shown)}
                  onChange={(v) => patch({ shown: Number(v) })}
                  options={names.rows.map((r, i) => ({ value: String(i), label: `${i + 1}. ${r.name}` }))}
                />
              </Field>
              {sum && sum.longest >= 0 && sum.longest !== names.shown && (
                <Button small onClick={() => patch({ shown: sum.longest })}>
                  Show the longest: {names.rows[sum.longest].name}
                </Button>
              )}
              {sum && (
                <Stat
                  label="Files to save"
                  value={`${sum.count} ${sum.count === 1 ? 'name' : 'names'}`}
                  sub={
                    sum.shrunk > 0
                      ? `${sum.shrunk} shrunk to fit; the smallest letters are ${u.fmt(n.capHeight * sum.smallest, d)} tall`
                      : n.rule === 'shrink'
                        ? 'All fit at the full letter height'
                        : undefined
                  }
                />
              )}
              {sum && sum.missing.length > 0 && (
                <Note tone="warn">
                  This font has no shape for {sum.missing.map((m) => m.char).join(' ')} (first needed by {sum.missing[0].name}). Those letters come out as
                  blanks or boxes. Choose another font or change the names.
                </Note>
              )}
              {sum && sum.tooWide.length > 0 && (
                <Note tone="warn">
                  Wider than allowed: {listed(sum.tooWide)}. Check them in the preview, lower the letter height, or shrink long names to fit.
                </Note>
              )}
              {sum && sum.outside.length > 0 && <Note tone="warn">Reaching outside the artwork area: {listed(sum.outside)}. Move the name or make it smaller.</Note>}
              <p className="m-0 text-[12px] leading-snug text-faint">The files are saved under Export, one for each name.</p>
            </Group>
          )}
          {names.on && names.fontLoading && <p className="m-0 text-[12px] text-faint">Opening the font…</p>}
          {names.fontError && <Note tone="bad">{names.fontError}</Note>}
          {names.error && <Note tone="bad">{names.error}</Note>}
          {problem && <Note tone="bad">{problem}</Note>}
        </>
      )}
    </>
  )
}
