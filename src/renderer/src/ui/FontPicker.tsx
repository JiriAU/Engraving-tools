import { type ReactNode, useEffect } from 'react'
import { useFonts } from '../app/fonts'
import { defaultFont } from '../core/text/library'
import { platform } from '../platform'
import { Button, Field, Select } from './controls'

const FONT_FILES = [{ name: 'Fonts', extensions: ['ttf', 'otf', 'ttc', 'woff', 'woff2'] }]

/**
 * Choosing the font text is set in: the fonts installed on the computer and
 * the font files added to the app, with a button to add another. Starts on a
 * plain font, so the first words show as soon as they are typed.
 */
export function FontPicker(props: {
  fontId: string
  /** the font's name as last seen, shown when the font itself has gone */
  fontLabel: string
  onChange: (fontId: string, fontLabel: string) => void
  /** told about anything that goes wrong, and null when a new attempt starts */
  onProblem: (problem: string | null) => void
  /** what the font is for, when a tool has more than one: "Font" otherwise */
  label?: string
}): ReactNode {
  const fonts = useFonts()
  const { fontId, onChange } = props

  const loadFonts = fonts.load
  useEffect(() => {
    void loadFonts()
  }, [loadFonts])

  useEffect(() => {
    if (!fonts.loaded || fontId !== '') return
    const first = defaultFont(fonts.fonts)
    if (first) onChange(first.id, `${first.family} ${first.style}`)
    // onChange is a new function on every render of the caller; the font id is what matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontId, fonts.loaded, fonts.fonts])

  const run = (job: () => Promise<void>): void => {
    props.onProblem(null)
    job().catch((e: unknown) => props.onProblem(e instanceof Error ? e.message : String(e)))
  }

  const addFont = (): void =>
    run(async () => {
      const file = await platform.openFile({ title: 'Add a font file', filters: FONT_FILES })
      if (!file) return
      const font = await fonts.add(file.name, file.bytes)
      onChange(font.id, `${font.family} ${font.style}`)
    })

  const chosen = fonts.fonts.find((f) => f.id === fontId)
  const options = [
    ...(fontId !== '' && fonts.loaded && !chosen ? [{ value: fontId, label: `${props.fontLabel || 'Font'} (not found)` }] : []),
    ...fonts.fonts.map((f) => ({ value: f.id, label: `${f.family} ${f.style}${f.source === 'added' ? ' (added)' : ''}` }))
  ]

  return (
    <>
      <Field label={props.label ?? 'Font'}>
        <Select
          ariaLabel={props.label ?? 'Font'}
          width={220}
          value={fontId}
          onChange={(id) => {
            const f = fonts.fonts.find((x) => x.id === id)
            if (f) onChange(id, `${f.family} ${f.style}`)
          }}
          options={options.length > 0 ? options : [{ value: '', label: fonts.loaded ? 'No fonts found' : 'Looking for fonts…' }]}
        />
      </Field>
      <div className="flex gap-2">
        <Button small onClick={addFont}>
          Add a font file…
        </Button>
        {chosen?.source === 'added' && (
          <Button small onClick={() => run(() => fonts.remove(chosen.id).then(() => onChange('', '')))}>
            Remove this font
          </Button>
        )}
      </div>
      {fonts.installedError && <p className="m-0 text-[12px] leading-snug text-faint">{fonts.installedError}</p>}
    </>
  )
}
