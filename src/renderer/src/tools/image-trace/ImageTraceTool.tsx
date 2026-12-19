import { Download, FolderDown } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { PanelSection, PanelToggle, ToolPanel } from '../../app/Panels'
import { useAppUnits } from '../../app/units'
import { keep, useBackground } from '../../background/client'
import type { TraceJob } from '../../background/jobs'
import { CUT_COLOR, SCORE_COLOR } from '../../core/svg/laser'
import { serializeSvg } from '../../core/svg/serialize'
import { IDENTITY } from '../../core/svg/transform'
import type { FlatGroup, FlatNode, PathStyle } from '../../core/svg/types'
import { MOST_COLOURS, type TraceImage, type TraceLayer, type Traced, traceSize } from '../../core/trace/trace'
import { errorText, platform } from '../../platform'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, Toggle } from '../../ui/controls'
import { FlatPreview, LegendItem } from '../../ui/FlatPreview'
import { readPicture } from '../../ui/photo'
import { sampleLogo } from './sample'
import { type TraceOutput, useTracePicture, useTraceSettings } from './store'

/** xTool Studio reads SVG user units as 96 per inch. */
const LASER_DPI = 96
const SVG_FILTER = [{ name: 'SVG', extensions: ['svg'] }]
const PICTURE_FILTER = [{ name: 'Picture', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }]

const DETAILS = [400, 800, 1200, 1600]

function mm(v: number): string {
  return String(+v.toFixed(2))
}

function styleFor(output: TraceOutput, color: string): PathStyle {
  if (output === 'engrave') return { fill: color, stroke: null, strokeWidth: 0, fillRule: 'nonzero', opacity: 1, extra: {} }
  return { fill: null, stroke: output === 'cut' ? CUT_COLOR : SCORE_COLOR, strokeWidth: 0.1, fillRule: 'nonzero', opacity: 1, extra: {} }
}

function layerNode(layer: TraceLayer, i: number, output: TraceOutput): FlatGroup {
  return {
    type: 'group',
    id: `colour-${i + 1}`,
    label: `Colour ${i + 1} ${layer.color}`,
    children: [{ type: 'path', subpaths: layer.subpaths, style: styleFor(output, layer.color) }]
  }
}

function fileOf(traced: Traced, layers: TraceLayer[], output: TraceOutput, title: string): string {
  const all = traced.layers
  const children: FlatNode[] = layers.map((l) => layerNode(l, all.indexOf(l), output))
  const what = output === 'engrave' ? 'filled for engraving' : output === 'cut' ? 'outlines to cut (red)' : 'outlines to score (blue)'
  return serializeSvg(
    { type: 'group', children },
    {
      widthMm: traced.width,
      heightMm: traced.height,
      toCanvas: IDENTITY,
      dpi: LASER_DPI,
      title,
      comment: `Laser Tools - image trace, ${layers.length} ${layers.length === 1 ? 'colour' : 'colours'}, ${what}. Size ${mm(traced.width)} x ${mm(traced.height)} mm.`
    }
  )
}

/** The picture at the size it is traced at, as plain pixels. */
function pixelsOf(bitmap: ImageBitmap, longest: number): TraceImage {
  const size = traceSize(bitmap.width, bitmap.height, longest)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The picture could not be read.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, size.width, size.height)
  return { data: ctx.getImageData(0, 0, size.width, size.height).data, width: size.width, height: size.height }
}

function hrefOf(bitmap: ImageBitmap): string {
  const size = traceSize(bitmap.width, bitmap.height, 1200)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, size.width, size.height)
  return canvas.toDataURL('image/png')
}

export function ImageTraceTool(): ReactNode {
  const s = useTraceSettings()
  const picture = useTracePicture()
  const u = useAppUnits()
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const image = useMemo(() => (picture.bitmap ? keep(pixelsOf(picture.bitmap, s.detail)) : null), [picture.bitmap, s.detail])
  const job = useMemo((): TraceJob | null => {
    if (!image) return null
    const { mode, threshold, invert, colours, dropBackground, width, speckle, smoothing, tolerance } = s
    return { image, options: { mode, threshold, invert, colours, dropBackground, width, speckle, smoothing, tolerance } }
  }, [image, s])
  const worked = useBackground('trace', job)
  const traced = job ? worked.value : null

  const preview = useMemo((): FlatGroup | null => {
    if (!traced) return null
    if (s.showPicture) {
      // outlines over the picture show where the trace runs
      const line: PathStyle = { fill: null, stroke: CUT_COLOR, strokeWidth: 0.35, fillRule: 'nonzero', opacity: 1, extra: {} }
      return { type: 'group', children: traced.layers.map((l) => ({ type: 'path', subpaths: l.subpaths, style: line })) }
    }
    return { type: 'group', children: traced.layers.map((l, i) => layerNode(l, i, s.output)) }
  }, [traced, s.showPicture, s.output])

  const base = (picture.name ?? 'picture').replace(/\.[^.]+$/, '').replace(/[^\w\- ]+/g, '_') || 'picture'

  const open = async (): Promise<void> => {
    setMessage(null)
    try {
      const file = await platform.openFile({ title: 'Open a picture', filters: PICTURE_FILTER })
      if (!file) return
      const bitmap = await readPicture(file.bytes)
      picture.open(file.name, bitmap, hrefOf(bitmap))
    } catch (e) {
      setMessage({ tone: 'bad', text: errorText(e) })
    }
  }

  const trySample = async (): Promise<void> => {
    const bitmap = await sampleLogo()
    picture.open('sample logo.png', bitmap, hrefOf(bitmap))
  }

  const saveOne = (): void => {
    if (!traced) return
    setMessage(null)
    setBusy('one')
    platform
      .saveFile({ title: 'Save the traced outlines', defaultName: `${base} traced.svg`, filters: SVG_FILTER, data: fileOf(traced, traced.layers, s.output, `${base} traced`) })
      .then((name) => name && setMessage({ tone: 'good', text: `Saved ${name}` }))
      .catch((e: unknown) => setMessage({ tone: 'bad', text: errorText(e) }))
      .finally(() => setBusy(null))
  }

  const saveEach = async (): Promise<void> => {
    if (!traced) return
    setMessage(null)
    setBusy('each')
    try {
      const folder = await platform.chooseFolder('Choose a folder for the files')
      if (!folder) return
      for (let i = 0; i < traced.layers.length; i++) {
        const title = `${base} colour ${i + 1}`
        await platform.writeToFolder(folder.id, `${title}.svg`, fileOf(traced, [traced.layers[i]], s.output, title))
      }
      setMessage({ tone: 'good', text: `Saved ${traced.layers.length} files in ${folder.name}` })
    } catch (e) {
      setMessage({ tone: 'bad', text: errorText(e) })
    } finally {
      setBusy(null)
    }
  }

  const fine = { factor: u.factor, unit: u.unit, decimals: u.unit === 'in' ? 3 : 2, step: u.unit === 'in' ? 0.01 : 0.1 }
  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const d = u.unit === 'in' ? 2 : 1
  const area = u.unit === 'in' ? { factor: u.factor * u.factor, unit: 'in²', decimals: 4, step: 0.001 } : { factor: 1, unit: 'mm²', decimals: 2, step: 0.1 }

  return (
    <div className="flex h-full min-h-0">
      <ToolPanel side="left" label="Picture, colours, clean-up and saving">
        <PanelSection id="image-trace.picture" title="1. Picture">
          <p className="m-0 text-[12.5px] leading-snug text-muted">
            Turns a JPG or PNG logo into clean outlines that a laser can engrave, cut or score.
          </p>
          <Button onClick={() => void open()}>{picture.bitmap ? 'Open another picture…' : 'Open a picture (JPG or PNG)…'}</Button>
          {!picture.bitmap && (
            <button type="button" data-sample onClick={() => void trySample()} className="self-start text-[12px] text-accent underline-offset-2 hover:underline">
              or try it with a sample logo
            </button>
          )}
          {picture.bitmap && (
            <Readout label={picture.name ?? 'Picture'} value={`${picture.bitmap.width} × ${picture.bitmap.height} px`} />
          )}
        </PanelSection>

        <PanelSection id="image-trace.colours" title="2. Colours">
          <Segmented
            full
            ariaLabel="Colours"
            value={s.mode}
            onChange={(mode) => s.patch({ mode })}
            options={[
              { value: 'bw', label: 'Black and white', title: 'One layer: everything darker than the threshold' },
              { value: 'colours', label: 'Colours', title: 'One layer for each of the main colours' }
            ]}
          />
          {s.mode === 'bw' ? (
            <>
              <Toggle label="Find the threshold from the picture" checked={s.threshold === null} onChange={(auto) => s.patch({ threshold: auto ? null : (traced?.threshold ?? 0.5) })} />
              <Field label="Threshold" hint="Darker than this is traced. Lower it to lose faint marks, raise it to keep thin grey lines.">
                <NumberInput
                  ariaLabel="Threshold"
                  value={Math.round((s.threshold ?? traced?.threshold ?? 0.5) * 100)}
                  onChange={(v) => s.patch({ threshold: v / 100 })}
                  min={1}
                  max={99}
                  step={1}
                  decimals={0}
                  unit="%"
                />
              </Field>
              <Toggle label="Trace the light parts instead" checked={s.invert} onChange={(invert) => s.patch({ invert })} />
            </>
          ) : (
            <>
              <Field label="Colours to keep" hint="Counting the background. Antialiased edges join the nearest colour.">
                <NumberInput ariaLabel="Colours to keep" value={s.colours} onChange={(colours) => s.patch({ colours })} min={2} max={MOST_COLOURS} step={1} decimals={0} />
              </Field>
              <Toggle label="Leave out the background" checked={s.dropBackground} onChange={(dropBackground) => s.patch({ dropBackground })} />
            </>
          )}
        </PanelSection>

        <PanelSection id="image-trace.clean" title="3. Clean up">
          <Field label="Remove specks smaller than" hint="Dust, JPEG noise and pinholes this small join what is around them.">
            <NumberInput ariaLabel="Speckle size" value={s.speckle} onChange={(speckle) => s.patch({ speckle })} min={0} {...area} />
          </Field>
          <Field label="Smoothing" hint="0 follows the picture as it is; 1 to 2 suits most logos; more rounds off small corners.">
            <NumberInput ariaLabel="Smoothing" value={s.smoothing} onChange={(smoothing) => s.patch({ smoothing })} min={0} max={5} step={0.5} decimals={1} />
          </Field>
          <Field label="Curve accuracy" hint="How far a curve may stray from the traced edge. Larger gives fewer curves.">
            <NumberInput ariaLabel="Curve accuracy" value={s.tolerance} onChange={(tolerance) => s.patch({ tolerance })} min={0.005} max={1} {...fine} />
          </Field>
          <Field label="Detail" hint="The picture is traced at this many pixels on its longest side. More is slower.">
            <Select
              ariaLabel="Detail"
              value={String(s.detail)}
              onChange={(v) => s.patch({ detail: Number(v) })}
              options={DETAILS.map((v) => ({ value: String(v), label: `${v} px` }))}
            />
          </Field>
        </PanelSection>

        <PanelSection id="image-trace.save" title="4. Size and save">
          <Field label="Width">
            <NumberInput ariaLabel="Width" value={s.width} onChange={(width) => s.patch({ width })} min={1} {...num} />
          </Field>
          <Field label="Save as">
            <Segmented
              ariaLabel="Save as"
              value={s.output}
              onChange={(output) => s.patch({ output })}
              options={[
                { value: 'engrave', label: 'Filled', title: 'Filled shapes in their own colours, to engrave' },
                { value: 'cut', label: 'Cut', title: 'Red outlines, to cut' },
                { value: 'score', label: 'Score', title: 'Blue outlines, to score' }
              ]}
            />
          </Field>
          {worked.error && job && <Note tone="bad">{worked.error}</Note>}
          {traced?.warnings.map((w) => (
            <Note key={w} tone="warn">
              {w}
            </Note>
          ))}
          {traced && (
            <div className="flex flex-col gap-1" data-trace>
              <Readout label="Size" value={`${u.num(traced.width, d)} × ${u.fmt(traced.height, d)}`} strong />
              <Readout label="Colours traced" value={String(traced.layers.length)} />
              <Readout label="Curves" value={String(traced.layers.reduce((a, l) => a + l.subpaths.reduce((b, sp) => b + sp.segs.length, 0), 0))} />
              {traced.removed > 0 && <Readout label="Specks removed" value={String(traced.removed)} />}
            </div>
          )}
          <Button full variant="primary" disabled={!traced || traced.layers.length === 0 || busy !== null} onClick={saveOne}>
            <Download size={14} /> {busy === 'one' ? 'Saving…' : 'Save the outlines'}
          </Button>
          {traced && traced.layers.length > 1 && (
            <Button full disabled={busy !== null} onClick={() => void saveEach()}>
              <FolderDown size={14} /> {busy === 'each' ? 'Saving…' : `Save a file for each colour (${traced.layers.length})`}
            </Button>
          )}
          <p className="m-0 text-[12px] leading-snug text-faint">
            Filled colours open in the inlay maker and in layered art as they are, one colour a part or a sheet.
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
          <span className="text-muted">{worked.busy && job ? 'Tracing…' : 'The traced outlines'}</span>
          <div className="ml-auto">
            <Toggle label="Show the picture under them" checked={s.showPicture} onChange={(showPicture) => s.patch({ showPicture })} />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          {traced && preview ? (
            <FlatPreview
              group={preview}
              bounds={{ x: 0, y: 0, width: traced.width, height: traced.height }}
              ariaLabel="Traced outlines"
              caption={`${u.num(traced.width, d)} × ${u.fmt(traced.height, d)}`}
              backdrop={s.showPicture && picture.href ? { href: picture.href, x: 0, y: 0, width: traced.width, height: traced.height } : undefined}
              legend={
                s.showPicture ? (
                  <LegendItem color={CUT_COLOR}>traced edge</LegendItem>
                ) : (
                  traced.layers.map((l, i) => (
                    <LegendItem key={l.color + i} color={s.output === 'engrave' ? l.color : s.output === 'cut' ? CUT_COLOR : SCORE_COLOR}>
                      {`colour ${i + 1}`}
                    </LegendItem>
                  ))
                )
              }
            />
          ) : (
            <div className="flex h-full items-center justify-center px-8 text-center text-muted">
              {job ? (worked.error ?? 'Tracing…') : 'Open a picture to trace it.'}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
