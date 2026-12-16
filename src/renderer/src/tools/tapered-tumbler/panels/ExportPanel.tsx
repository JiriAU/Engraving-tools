import { Download } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { envelopeFrame } from '../../../core/svg/template'
import { Button, Field, NumberInput, Section, Segmented, Select, Toggle } from '../../../ui/controls'
import { exportFrame, exportPng, exportSvg, exportTemplate } from '../exports'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'

export function ExportPanel(): ReactNode {
  const s = useSettings()
  const pipeline = usePipeline()
  const [busy, setBusy] = useState<string | null>(null)
  const [status, setStatus] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const { layout } = pipeline
  // An envelope can only reproduce the level mapping, and only where each side is one smooth curve.
  const hasFrame = layout ? layout.mapping === 'level' && envelopeFrame(layout.map) !== null : false

  const run = (label: string, job: () => Promise<string | null>): void => {
    setBusy(label)
    setStatus(null)
    job()
      .then((name) => {
        if (name) setStatus({ tone: 'good', text: `Saved ${name}` })
      })
      .catch((e: unknown) => setStatus({ tone: 'bad', text: e instanceof Error ? e.message : String(e) }))
      .finally(() => setBusy(null))
  }

  const disabled = !layout || busy !== null

  return (
    <Section title="Export">
      <Field label="Rim points" hint="Which way the rim of the tumbler faces on the laser canvas. On the S1 the rotary lies along X, so the rim is left or right.">
        <Select
          ariaLabel="Rim points"
          width={120}
          value={s.output.rim}
          onChange={(rim) => s.patchOutput({ rim })}
          options={[
            { value: 'left', label: 'Left' },
            { value: 'right', label: 'Right' },
            { value: 'up', label: 'Up' },
            { value: 'down', label: 'Down' }
          ]}
        />
      </Field>
      <Toggle checked={s.output.mirror} onChange={(mirror) => s.patchOutput({ mirror })} label="Mirror (if the engraving comes out reversed)" />
      <Field label="Image resolution" hint="For images in the artwork and for PNG export. 254 DPI is 100 lines per cm.">
        <NumberInput value={s.output.pngDpi} onChange={(pngDpi) => s.patchOutput({ pngDpi: Math.round(pngDpi) })} unit="DPI" decimals={0} step={10} min={50} max={1200} />
      </Field>

      <Button variant="primary" full disabled={disabled} onClick={() => run('svg', () => exportSvg(pipeline, s))}>
        <Download size={14} /> {busy === 'svg' ? 'Saving…' : 'Save distorted SVG'}
      </Button>
      <Button full disabled={disabled} onClick={() => run('png', () => exportPng(pipeline, s))}>
        <Download size={14} /> {busy === 'png' ? 'Saving…' : 'Save as PNG'}
      </Button>

      <div className="mt-1 flex flex-col gap-2 border-t border-line pt-3">
        <Field label="Files for" hint="Sets the scale of the template and frame so they open at the right size.">
          <Segmented
            ariaLabel="Files for"
            value={String(s.output.designDpi) as '72' | '96'}
            onChange={(v) => s.patchOutput({ designDpi: v === '72' ? 72 : 96 })}
            options={[
              { value: '72', label: 'Illustrator' },
              { value: '96', label: 'Inkscape / other' }
            ]}
          />
        </Field>
        <Button full disabled={disabled} onClick={() => run('template', () => exportTemplate(pipeline, s))}>
          <Download size={14} /> Design template SVG
        </Button>
        <Button
          full
          disabled={disabled || !hasFrame}
          title={
            hasFrame
              ? 'The distorted outline, to use as an envelope: Object > Envelope Distort > Make with Top Object'
              : 'Only for a level logo or a simple wrap on one section of the tumbler. Everything else is distorted by this app instead.'
          }
          onClick={() => run('frame', () => exportFrame(pipeline, s))}
        >
          <Download size={14} /> Envelope frame SVG
        </Button>
      </div>

      {status && (
        <p className={`m-0 text-[12px] ${status.tone === 'good' ? 'text-good' : 'text-bad'}`} role="status">
          {status.text}
        </p>
      )}
    </Section>
  )
}
