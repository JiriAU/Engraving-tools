import { Camera, Film, Square } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { PICTURE_SHAPES, pictureSize } from '../../../core/proof/view'
import { Button, Field, Note, Segmented, Select, TextInput, Toggle } from '../../../ui/controls'
import { baseName } from '../exports'
import { type Pipeline, usePipeline } from '../pipeline'
import { tumblerTexture, useView } from '../preview/stage'
import {
  CLIP_SECONDS,
  CLIP_SIZES,
  type ClipFormat,
  PICTURE_SIZES,
  type ProofBackground,
  type ProofKind,
  SHEET_SIZES,
  type SheetWords,
  Stopped,
  clipFormats,
  proofClip,
  proofPicture,
  proofSheet,
  saveProofClip,
  saveProofPicture,
  saveProofSheet,
  useProofSettings,
  useProofWords
} from '../proof'
import { useSettings } from '../store'
import { type UnitInfo, useUnits } from '../units'
import { Lead, SaveStatus, useSaver } from './shared'

const KINDS: { value: ProofKind; label: string; title: string }[] = [
  { value: 'picture', label: 'Picture', title: 'One picture, from where the preview is looked at' },
  { value: 'sheet', label: 'Four views', title: 'Front, right, back and left side by side' },
  { value: 'clip', label: 'Clip', title: 'A short clip of the tumbler turning once' }
]

const BACKGROUNDS: { value: ProofBackground; label: string }[] = [
  { value: 'white', label: 'White' },
  { value: 'dark', label: 'Dark' },
  { value: 'colour', label: 'A colour' },
  { value: 'clear', label: 'See-through' }
]

const FORMATS: Record<ClipFormat, string> = { mp4: 'MP4, plays anywhere', webm: 'WebM, smaller' }

const pixels = (sizes: number[]): { value: string; label: string }[] => sizes.map((v) => ({ value: String(v), label: `${v} px` }))

/** The sizes of the tumbler and of what goes on it, as lines for the sheet. */
function sizeLines(p: Pipeline, u: UnitInfo): string[] {
  const { layout } = p
  if (!layout) return []
  const points = layout.profile.points
  const d = u.unit === 'in' ? 2 : 0
  const lines = [`Tumbler: rim ⌀ ${u.fmt(points[0].d, d)}, base ⌀ ${u.fmt(points[points.length - 1].d, d)}, ${u.fmt(layout.profile.height, d)} tall`]
  if (layout.pattern) lines.push(`Pattern of ${layout.pattern.count} shapes`)
  else if (layout.variant === 'continuous') lines.push(`Design: all the way around, ${u.fmt(layout.designH, d)} tall`)
  else lines.push(`Design: ${u.num(layout.designW, d)} × ${u.fmt(layout.designH, d)}`)
  return lines
}

export function ProofPanel(): ReactNode {
  const s = useProofSettings()
  const words = useProofWords()
  const pipeline = usePipeline()
  const tab = useSettings((x) => x.view.tab)
  const patchView = useSettings((x) => x.patchView)
  const u = useUnits()
  const saver = useSaver()
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const stopper = useRef<AbortController | null>(null)
  // which kinds of clip this computer can make; both are offered until it has answered
  const [formats, setFormats] = useState<ClipFormat[]>(['mp4', 'webm'])
  useEffect(() => {
    let gone = false
    clipFormats().then((found) => {
      if (!gone) setFormats(found)
    })
    return () => {
      gone = true
    }
  }, [])
  const format = formats.includes(s.format) ? s.format : (formats[0] ?? s.format)
  const { layout } = pipeline
  const ready = layout !== null && pipeline.placed !== null && pipeline.warped !== null
  const disabled = !ready || saver.busy !== null

  const save = (): void => {
    // the tumbler as the preview draws it now, made when the button is pressed
    const { view: shown, artworkBox } = useSettings.getState()
    const texture = tumblerTexture({ job: pipeline, corrected: shown.corrected, box: artworkBox, graphicColor: shown.graphicColor, zones: false })
    if (!layout || !texture) return
    const source = { layout, texture, bodyColor: shown.bodyColor }
    const base = baseName(pipeline)
    // the preview's own angle, read when the button is pressed
    const view = useView.getState()
    if (s.kind === 'picture') {
      saver.run('picture', async () => saveProofPicture(base, await proofPicture(source, s, { turn: view.turn, height: view.height, distance: view.distance })))
    } else if (s.kind === 'sheet') {
      const sheetWords: SheetWords = {
        customer: words.customer.trim(),
        lines: [...(words.note.trim() ? [words.note.trim()] : []), ...(s.details ? sizeLines(pipeline, u) : [])],
        flat: s.details && pipeline.placed && pipeline.placedSize ? { group: pipeline.placed, ...pipeline.placedSize } : null
      }
      saver.run('sheet', async () => saveProofSheet(base, await proofSheet(source, s, view.height, sheetWords)))
    } else {
      const control = new AbortController()
      stopper.current = control
      setProgress(null)
      saver.run('clip', async () => {
        try {
          const clip = await proofClip(source, { ...s, format }, view.height, (done, total) => setProgress({ done, total }), control.signal)
          return await saveProofClip(base, format, clip)
        } catch (e) {
          if (e instanceof Stopped) return null
          throw e
        } finally {
          stopper.current = null
          setProgress(null)
        }
      })
    }
  }

  const size = s.kind === 'clip' ? pictureSize(s.clipSize, s.shape) : pictureSize(s.size, s.shape)

  return (
    <>
      <Lead>A picture of the tumbler as the preview shows it, to send to a customer before engraving or to use in a listing.</Lead>
      <Segmented ariaLabel="Proof" full value={s.kind} onChange={(kind) => s.patch({ kind })} options={KINDS} />

      {s.kind === 'picture' && (
        <>
          <Field label="Size" hint={`${size.width} × ${size.height} pixels.`}>
            <div className="flex gap-2">
              <Select ariaLabel="Picture size" width={96} value={String(s.size)} onChange={(v) => s.patch({ size: Number(v) })} options={pixels(PICTURE_SIZES)} />
              <Select ariaLabel="Picture shape" width={130} value={s.shape} onChange={(shape) => s.patch({ shape })} options={PICTURE_SHAPES} />
            </div>
          </Field>
        </>
      )}
      {s.kind === 'sheet' && (
        <Field label="Width">
          <Select ariaLabel="Sheet width" width={96} value={String(s.sheetSize)} onChange={(v) => s.patch({ sheetSize: Number(v) })} options={pixels(SHEET_SIZES)} />
        </Field>
      )}
      {s.kind === 'clip' && (
        <>
          <Field label="Size" hint={`${size.width} × ${size.height} pixels.`}>
            <div className="flex gap-2">
              <Select ariaLabel="Clip size" width={96} value={String(s.clipSize)} onChange={(v) => s.patch({ clipSize: Number(v) })} options={pixels(CLIP_SIZES)} />
              <Select ariaLabel="Clip shape" width={130} value={s.shape} onChange={(shape) => s.patch({ shape })} options={PICTURE_SHAPES} />
            </div>
          </Field>
          <Field label="One turn takes">
            <Select
              ariaLabel="Seconds for one turn"
              width={116}
              value={String(s.seconds)}
              onChange={(v) => s.patch({ seconds: Number(v) })}
              options={CLIP_SECONDS.map((v) => ({ value: String(v), label: `${v} seconds` }))}
            />
          </Field>
          {formats.length > 1 && (
            <Field label="File">
              <Select ariaLabel="Clip file" width={170} value={format} onChange={(v) => s.patch({ format: v })} options={formats.map((f) => ({ value: f, label: FORMATS[f] }))} />
            </Field>
          )}
          {formats.length === 0 && <Note tone="warn">This computer cannot make a clip. A picture or the four views can still be saved.</Note>}
        </>
      )}

      <Field
        label="Background"
        hint={
          s.background !== 'clear'
            ? undefined
            : s.kind === 'clip'
              ? 'A clip cannot be see-through, so it gets a white background.'
              : 'Nothing behind the tumbler, so it can be put on a photo or a coloured page.'
        }
      >
        <div className="flex items-center gap-2">
          <Select ariaLabel="Background" width={130} value={s.background} onChange={(background) => s.patch({ background })} options={BACKGROUNDS} />
          {s.background === 'colour' && (
            <input
              type="color"
              aria-label="Background colour"
              value={s.colour}
              onChange={(e) => s.patch({ colour: e.target.value })}
              className="h-6 w-8 cursor-pointer rounded border border-line bg-transparent p-0"
            />
          )}
        </div>
      </Field>

      {s.kind === 'picture' && <Toggle checked={s.fit} onChange={(fit) => s.patch({ fit })} label="Bring the whole tumbler in" />}
      {s.kind === 'picture' && !s.fit && (
        <p className="m-0 text-[12px] leading-snug text-faint">The picture keeps the zoom of the preview, for a close look at one part.</p>
      )}

      {s.kind === 'sheet' && (
        <>
          <Field label="Customer" hint="Stands under the views as a heading. Leave empty for none.">
            <TextInput ariaLabel="Customer" value={words.customer} onChange={(customer) => words.set({ customer })} placeholder="Name" />
          </Field>
          <Field label="Note">
            <TextInput ariaLabel="Note" value={words.note} onChange={(note) => words.set({ note })} placeholder="Such as: check the spelling" />
          </Field>
          <Toggle checked={s.details} onChange={(details) => s.patch({ details })} label="Add the sizes and the flat design" />
        </>
      )}

      <Button variant="primary" full disabled={disabled || (s.kind === 'clip' && formats.length === 0)} onClick={save}>
        {s.kind === 'clip' ? <Film size={14} /> : <Camera size={14} />}{' '}
        {saver.busy === 'clip'
          ? progress
            ? `Making the clip, ${Math.round((100 * progress.done) / progress.total)} %…`
            : 'Getting ready…'
          : saver.busy
            ? 'Saving…'
            : s.kind === 'picture'
              ? 'Save picture'
              : s.kind === 'sheet'
                ? 'Save four views'
                : 'Save clip'}
      </Button>
      {saver.busy === 'clip' && (
        <Button full onClick={() => stopper.current?.abort()}>
          <Square size={13} /> Stop
        </Button>
      )}
      <SaveStatus status={saver.status} />

      <p className="m-0 text-[12px] leading-snug text-faint">
        {s.kind === 'picture'
          ? 'Taken from where you turned the tumbler to under On tumbler, in the colours chosen there.'
          : 'Seen from the height you look at the tumbler from under On tumbler, in the colours chosen there.'}
      </p>
      {tab !== '3d' && (
        <Button small onClick={() => patchView({ tab: '3d' })}>
          Show it on the tumbler
        </Button>
      )}
    </>
  )
}
