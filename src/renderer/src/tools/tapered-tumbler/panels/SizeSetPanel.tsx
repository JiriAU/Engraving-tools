import { Download } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { SIZE_SCALES, type SizeScale } from '../../../core/geometry/sizeSet'
import { Button, Field, Note, Select, Toggle } from '../../../ui/controls'
import { type SizeSetResult, exportSizeSet } from '../exports'
import { usePipeline } from '../pipeline'
import { usePresets } from '../presets'
import { useSettings } from '../store'
import { Group } from './shared'

const SCALE_HINTS: Record<SizeScale, string> = {
  same: 'The design is the same size on every tumbler, at the same distance from the rim.',
  height: 'The design grows and shrinks with the height of the tumbler, and keeps its place on it.',
  around: 'The design covers the same part of the way round on every tumbler, and keeps its place on it.'
}

/** Size sets: the same job saved for several saved tumblers at once, one file each. */
export function SizeSetPanel(): ReactNode {
  const s = useSettings()
  const pipeline = usePipeline()
  const { presets, load } = usePresets()
  const [chosen, setChosen] = useState<string[]>([])
  const [scale, setScale] = useState<SizeScale>('same')
  const [busy, setBusy] = useState<{ done: number; total: number } | 'folder' | null>(null)
  const [result, setResult] = useState<SizeSetResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [load])

  const picked = presets.filter((p) => chosen.includes(p.id))
  const toggle = (id: string, on: boolean): void => setChosen((c) => (on ? [...c, id] : c.filter((x) => x !== id)))

  const run = (): void => {
    setBusy('folder')
    setResult(null)
    setError(null)
    exportSizeSet(pipeline, s, picked, scale, (done, total) => setBusy({ done, total }))
      .then(setResult)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(null))
  }

  return (
    <Group title="Other tumbler sizes">
      {presets.length === 0 ? (
        <p className="m-0 text-[12px] leading-snug text-faint">
          Save your tumblers under Tumbler (such as 20, 30 and 40 oz), and this job can be saved for each of them in one go.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5" data-size-set>
            {presets.map((p) => (
              <Toggle key={p.id} label={p.name} checked={chosen.includes(p.id)} onChange={(on) => toggle(p.id, on)} />
            ))}
          </div>
          <Field label="Design size" hint={SCALE_HINTS[scale]}>
            <Select
              ariaLabel="Design size on other tumblers"
              value={scale}
              onChange={setScale}
              width={200}
              options={SIZE_SCALES.map((o) => ({ value: o.id, label: o.label }))}
            />
          </Field>
          <Button full disabled={!pipeline.layout || busy !== null || picked.length === 0} onClick={run}>
            <Download size={14} />{' '}
            {busy === 'folder'
              ? 'Choosing a folder…'
              : busy
                ? `Saving ${busy.done} of ${busy.total}…`
                : `Save a file for each tumbler (${picked.length})`}
          </Button>
          <p className="m-0 text-[12px] leading-snug text-faint">
            Each file is corrected for its own tumbler and named after it. The settings on the laser (rotary diameter, tilt)
            differ from tumbler to tumbler and are written in each file.
          </p>
        </>
      )}
      {error && <Note tone="bad">{error}</Note>}
      {result && (
        <>
          <p className="m-0 text-[12px] text-good" role="status">
            Saved {result.saved}
          </p>
          {result.failed.map((f) => (
            <Note key={f.tumbler} tone="bad">
              Not saved for {f.tumbler}: {f.reason}
            </Note>
          ))}
          {result.warnings.map((w) => (
            <Note key={`${w.tumbler} ${w.text}`} tone="warn">
              {w.tumbler}: {w.text}
            </Note>
          ))}
        </>
      )}
    </Group>
  )
}
