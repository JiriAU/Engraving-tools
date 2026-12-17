import { Download } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, Field, Segmented, Stat } from '../../../ui/controls'
import { exportTemplate } from '../exports'
import { usePipeline } from '../pipeline'
import { useSettings } from '../store'
import { useUnits } from '../units'
import { Lead, SaveStatus, useSaver } from './shared'

/** Which program the template and the envelope frame are sized for. */
export function DrawingProgram(): ReactNode {
  const designDpi = useSettings((s) => s.output.designDpi)
  const patchOutput = useSettings((s) => s.patchOutput)
  return (
    <Field label="Drawing program" hint="Sets the scale of the file so it opens at the right size.">
      <Segmented
        ariaLabel="Drawing program"
        value={String(designDpi) as '72' | '96'}
        onChange={(v) => patchOutput({ designDpi: v === '72' ? 72 : 96 })}
        options={[
          { value: '72', label: 'Illustrator' },
          { value: '96', label: 'Inkscape / other' }
        ]}
      />
    </Field>
  )
}

export function TemplateStep(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const pipeline = usePipeline()
  const saver = useSaver()
  const { layout } = pipeline
  const d = u.unit === 'in' ? 3 : 1
  const wrap = s.variant === 'continuous'
  const pattern = s.variant === 'pattern'

  return (
    <>
      <Lead>
        Optional. If {pattern ? 'a shape' : 'the artwork'} still has to be drawn, start from a blank file that is already
        the right size. If it is ready, go on to the next step.
      </Lead>

      {layout && (
        <Stat
          label={pattern ? 'Size of one shape' : 'Artwork size'}
          value={`${u.num(layout.designW, d)} × ${u.fmt(layout.designH, d)}`}
          sub={
            pattern
              ? 'One file per shape. A shape that is not square is fitted by its longest side.'
              : wrap
                ? 'One turn of the tumbler × the height of the band'
                : 'Width × height of the logo on the tumbler'
          }
        />
      )}

      <DrawingProgram />
      <Button full disabled={!layout || saver.busy !== null} onClick={() => saver.run('template', () => exportTemplate(pipeline, s))}>
        <Download size={14} /> {saver.busy === 'template' ? 'Saving…' : 'Save design template'}
      </Button>
      <SaveStatus status={saver.status} />

      <ol className="m-0 flex list-decimal flex-col gap-1 pl-4 text-[12px] leading-snug text-faint">
        <li>
          Draw inside the rectangle. The dashed lines mark the centre
          {wrap ? ' and the quarter turns: the sides of the tumbler when the centre faces you.' : '.'}
        </li>
        {pattern && <li>Draw one shape only. The app repeats it; the pattern is set up in the Design step.</li>}
        <li>Convert text to outlines, then delete the Guides and Bounds groups so they are not engraved.</li>
        <li>Save as SVG and keep the artboard (in Illustrator: Export As, with Use Artboards ticked).</li>
      </ol>
    </>
  )
}
