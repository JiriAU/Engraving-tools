import type { ReactNode } from 'react'
import { Button } from '../../ui/controls'
import { DrawingProgram, ImageResolution, MeasureField, MirrorToggle, RimPoints, SmallestLine, SupportSpan, UnitsField } from './panels/fields'
import { Group } from './panels/shared'
import { DEFAULTS } from './settings'
import { useSettings } from './store'

/**
 * The tumbler tool's part of the Settings window: what stays the same for
 * every project. Opening, saving or starting a project does not change these.
 */
export function TumblerAppSettings(): ReactNode {
  const restore = (): void => {
    useSettings.setState({
      units: DEFAULTS.units,
      measure: DEFAULTS.measure,
      shimSpan: DEFAULTS.shimSpan,
      output: { ...DEFAULTS.output }
    })
  }
  const s = useSettings()
  const changed =
    s.units !== DEFAULTS.units ||
    s.measure !== DEFAULTS.measure ||
    s.shimSpan !== DEFAULTS.shimSpan ||
    (Object.keys(DEFAULTS.output) as (keyof typeof DEFAULTS.output)[]).some((k) => s.output[k] !== DEFAULTS.output[k])

  return (
    <>
      <div className="flex flex-col gap-2.5">
        <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">Measurements</div>
        <UnitsField />
        <MeasureField />
      </div>
      <Group title="Files">
        <DrawingProgram />
        <ImageResolution />
      </Group>
      <Group title="Laser">
        <RimPoints />
        <MirrorToggle />
        <SupportSpan />
        <SmallestLine />
      </Group>
      <div className="mt-1.5 flex justify-start border-t border-line pt-3">
        <Button small disabled={!changed} onClick={restore} title="Set everything in this window back to what the app started with">
          Restore defaults
        </Button>
      </div>
    </>
  )
}
