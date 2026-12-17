import { type ReactNode, useEffect } from 'react'
import type { Variant } from '../../core/geometry/layout'
import { orient } from '../../core/svg/serialize'
import { Note, Segmented, Toggle } from '../../ui/controls'
import { Stepper, type StepperStep } from '../../ui/Stepper'
import { PipelineProvider, usePipeline } from './pipeline'
import { Preview2D } from './preview/Preview2D'
import { Preview3D } from './preview/Preview3D'
import { ArtworkStep } from './steps/ArtworkStep'
import { DesignStep } from './steps/DesignStep'
import { ExportStep } from './steps/ExportStep'
import { RotaryStep } from './steps/RotaryStep'
import { TemplateStep } from './steps/TemplateStep'
import { TumblerStep } from './steps/TumblerStep'
import { useSettings } from './store'
import { degrees, useUnits } from './units'
import { STEPS, type StepId, stepNumber, useWizard } from './wizard'

const CONTENT: Record<StepId, () => ReactNode> = {
  tumbler: TumblerStep,
  design: DesignStep,
  template: TemplateStep,
  artwork: ArtworkStep,
  rotary: RotaryStep,
  export: ExportStep
}

const VARIANT_NAME: Record<Variant, string> = { logo: 'Logo', pattern: 'Pattern wrap', continuous: 'Continuous wrap' }

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** One line per step saying what was chosen there, shown while the step is closed. */
function useSummaries(): Record<StepId, string | undefined> {
  const s = useSettings()
  const u = useUnits()
  const { layout, artwork, items } = usePipeline()
  if (!layout) {
    return { tumbler: undefined, design: undefined, template: undefined, artwork: artwork?.name, rotary: undefined, export: undefined }
  }
  const d = u.unit === 'in' ? 2 : 0
  const size = `${u.num(layout.designW, u.unit === 'in' ? 3 : 1)} × ${u.fmt(layout.designH, u.unit === 'in' ? 3 : 1)}`
  const p = layout.profile
  const o = orient(layout.bounds, s.output.rim, s.output.mirror)
  return {
    tumbler:
      p.sections.length === 1
        ? `⌀ ${u.num(p.sections[0].d0, d)} to ${u.fmt(p.sections[0].d1, d)}, ${u.fmt(p.height, d)} tall`
        : `${p.sections.length} sections, ⌀ ${u.num(p.dMin, d)} to ${u.fmt(p.dMax, d)}, ${u.fmt(p.height, d)} tall`,
    design: layout.pattern
      ? `Pattern wrap, ${plural(layout.pattern.count, 'shape', 'shapes')} of ${u.fmt(s.pattern.size, u.unit === 'in' ? 3 : 1)}${
          s.pattern.arc < 360 ? `, over ${Math.round(s.pattern.arc)}°` : ''
        }`
      : s.variant === 'logo'
        ? `Logo ${size}, ${u.fmt(s.logo.top, d)} below the rim`
        : `${VARIANT_NAME[s.variant]}, artwork ${size}`,
    template: `Blank ${size} file for ${s.output.designDpi === 72 ? 'Illustrator' : 'Inkscape'}`,
    artwork: layout.pattern
      ? items.length === 0
        ? 'No shapes yet: the test shape is used'
        : items.length === 1
          ? items[0].name
          : `${items.length} shapes`
      : artwork
        ? artwork.name
        : 'No artwork yet: the test grid is used',
    rotary: `${s.rotary === 'chuck' ? 'Chuck' : 'Roller'}, ⌀ ${u.fmt(layout.dRef, u.unit === 'in' ? 3 : 2)}, tilt ${degrees(Math.abs(layout.tilt), 1)}`,
    export: `Laser file ${u.num(o.width, u.unit === 'in' ? 3 : 1)} × ${u.fmt(o.height, u.unit === 'in' ? 3 : 1)}`
  }
}

function Guide(): ReactNode {
  const { step, reached, goTo } = useWizard()
  const patchView = useSettings((s) => s.patchView)
  const { error, errorStep } = usePipeline()
  const summaries = useSummaries()

  // Each step opens the preview that shows its choices best; the toggle above the preview still works.
  useEffect(() => {
    const tab = STEPS[step].view
    if (tab) patchView({ tab })
  }, [step, patchView])

  const steps: StepperStep[] = STEPS.map((info) => {
    const Content = CONTENT[info.id]
    const elsewhere = error && errorStep && errorStep !== info.id
    return {
      id: info.id,
      title: info.title,
      hint: info.hint,
      summary: errorStep === info.id ? 'Needs fixing' : summaries[info.id],
      problem: errorStep === info.id,
      content: (
        <>
          {elsewhere && (
            <Note tone="bad">
              Step {stepNumber(errorStep)} needs fixing first: {error}
            </Note>
          )}
          <Content />
        </>
      )
    }
  })

  return (
    <aside className="flex min-h-0 flex-col border-r border-line bg-panel">
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
        <h1 className="m-0 text-[13px] font-semibold">Tapered tumbler</h1>
        <span className="tabular text-[12px] text-faint">
          Step {step + 1} of {STEPS.length}
        </span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <Stepper steps={steps} current={step} reached={reached} onSelect={goTo} />
      </div>
    </aside>
  )
}

function PreviewArea(): ReactNode {
  const view = useSettings((s) => s.view)
  const units = useSettings((s) => s.units)
  const patchView = useSettings((s) => s.patchView)
  const patch = useSettings((s) => s.patch)
  const { usingTestPattern, error, layout } = usePipeline()

  return (
    <main className="flex min-w-0 flex-col bg-bg">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line px-3">
        <Segmented
          ariaLabel="Preview"
          value={view.tab}
          onChange={(tab) => patchView({ tab })}
          options={[
            { value: '2d', label: 'Flat' },
            { value: '3d', label: 'On tumbler' }
          ]}
        />
        {view.tab === '3d' ? (
          <>
            <Segmented
              ariaLabel="Correction"
              value={view.corrected ? 'on' : 'off'}
              onChange={(v) => patchView({ corrected: v === 'on' })}
              options={[
                { value: 'on', label: 'Corrected', title: 'What the distorted file engraves' },
                { value: 'off', label: 'Uncorrected', title: 'What the flat artwork would engrave without this tool' }
              ]}
            />
            <label className="flex items-center gap-1.5 text-muted">
              Tumbler colour
              <input
                type="color"
                aria-label="Tumbler colour"
                value={view.bodyColor}
                onChange={(e) => patchView({ bodyColor: e.target.value })}
                className="h-6 w-8 cursor-pointer rounded border border-line bg-transparent p-0"
              />
            </label>
            <label className="flex items-center gap-1.5 text-muted" title="Colour of the engraving in this preview. Images keep their own colours.">
              Graphics colour
              <input
                type="color"
                aria-label="Graphics colour"
                value={view.graphicColor}
                onChange={(e) => patchView({ graphicColor: e.target.value })}
                className="h-6 w-8 cursor-pointer rounded border border-line bg-transparent p-0"
              />
            </label>
          </>
        ) : (
          <Toggle checked={view.showFrame} onChange={(showFrame) => patchView({ showFrame })} label="Show frame" />
        )}
        <div className="flex-1" />
        {usingTestPattern && !error && (
          <span className="text-[12px] text-faint">Showing the test {layout?.pattern ? 'shape' : 'grid'}</span>
        )}
        <Segmented
          ariaLabel="Units"
          value={units}
          onChange={(u) => patch({ units: u })}
          options={[
            { value: 'mm', label: 'mm' },
            { value: 'in', label: 'in' }
          ]}
        />
      </div>
      <div className="min-h-0 flex-1">{view.tab === '3d' ? <Preview3D /> : <Preview2D />}</div>
    </main>
  )
}

export function TaperedTumblerTool(): ReactNode {
  return (
    <PipelineProvider>
      <div className="grid h-full min-h-0 grid-cols-[400px_minmax(0,1fr)]">
        <Guide />
        <PreviewArea />
      </div>
    </PipelineProvider>
  )
}
