import type { ReactNode } from 'react'
import { Segmented, Toggle } from '../../ui/controls'
import { ArtworkPanel } from './panels/ArtworkPanel'
import { DesignPanel } from './panels/DesignPanel'
import { ExportPanel } from './panels/ExportPanel'
import { MachinePanel } from './panels/MachinePanel'
import { ResultsPanel } from './panels/ResultsPanel'
import { TumblerPanel } from './panels/TumblerPanel'
import { PipelineProvider, usePipeline } from './pipeline'
import { Preview2D } from './preview/Preview2D'
import { Preview3D } from './preview/Preview3D'
import { useSettings } from './store'

function PreviewArea(): ReactNode {
  const view = useSettings((s) => s.view)
  const units = useSettings((s) => s.units)
  const patchView = useSettings((s) => s.patchView)
  const patch = useSettings((s) => s.patch)
  const { usingTestPattern, error } = usePipeline()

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
          </>
        ) : (
          <Toggle checked={view.showFrame} onChange={(showFrame) => patchView({ showFrame })} label="Show frame" />
        )}
        <div className="flex-1" />
        {usingTestPattern && !error && <span className="text-[12px] text-faint">Showing the test grid</span>}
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
      <div className="grid h-full min-h-0 grid-cols-[336px_minmax(0,1fr)_324px]">
        <aside className="min-h-0 overflow-y-auto border-r border-line bg-panel">
          <TumblerPanel />
          <DesignPanel />
          <MachinePanel />
        </aside>
        <PreviewArea />
        <aside className="min-h-0 overflow-y-auto border-l border-line bg-panel">
          <ArtworkPanel />
          <ResultsPanel />
          <ExportPanel />
        </aside>
      </div>
    </PipelineProvider>
  )
}
