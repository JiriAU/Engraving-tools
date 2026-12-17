import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
import { Button } from './controls'

export interface StepperStep {
  id: string
  title: string
  /** what the step is for; shown until the step has been opened */
  hint: string
  /** what was chosen there; shown once the step has been opened */
  summary?: string
  /** something in this step has to be fixed before the job can go on */
  problem?: boolean
  content: ReactNode
}

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

/**
 * A guided job as a vertical list of numbered steps. One step is open at a
 * time; the others show a one-line summary. Any step can be opened directly,
 * so going back to change something never loses the later steps.
 */
export function Stepper(props: {
  steps: StepperStep[]
  current: number
  /** the furthest step opened so far */
  reached: number
  onSelect: (index: number) => void
  ariaLabel?: string
}): ReactNode {
  const { steps, current, reached, onSelect } = props
  const activeRef = useRef<HTMLLIElement>(null)

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [current])

  return (
    <ol aria-label={props.ariaLabel ?? 'Steps'} className="m-0 list-none p-0 py-1.5">
      {steps.map((step, i) => {
        const active = i === current
        const opened = i <= reached
        const last = i === steps.length - 1
        const next = steps[i + 1]
        return (
          <li key={step.id} ref={active ? activeRef : undefined} className="relative">
            {/* the rail that joins the numbers */}
            {i > 0 && <span aria-hidden className="absolute top-0 left-[27.5px] h-2.5 w-px bg-line-strong" />}
            {!last && <span aria-hidden className="absolute top-[34px] bottom-0 left-[27.5px] w-px bg-line-strong" />}

            <button
              type="button"
              data-step={step.id}
              aria-expanded={active}
              aria-current={active ? 'step' : undefined}
              onClick={() => onSelect(i)}
              className={cx(
                'group relative flex w-full items-start gap-3 px-4 py-2.5 text-left',
                !active && 'hover:bg-raised/60'
              )}
            >
              <span
                className={cx(
                  'tabular flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold',
                  step.problem
                    ? 'border-bad bg-bad/15 text-bad'
                    : active
                      ? 'border-accent bg-accent text-accent-ink'
                      : opened
                        ? 'border-accent/50 bg-accent-soft text-accent'
                        : 'border-line-strong bg-panel text-faint'
                )}
              >
                {step.problem ? '!' : opened && !active ? <Check size={13} strokeWidth={3} /> : i + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  className={cx(
                    'text-[13.5px] leading-6',
                    active ? 'font-semibold text-text' : opened ? 'text-text' : 'text-muted group-hover:text-text'
                  )}
                >
                  {step.title}
                </span>
                {!active && (
                  <span className={cx('truncate text-[12px]', step.problem ? 'text-bad' : 'text-faint')}>
                    {opened ? (step.summary ?? step.hint) : step.hint}
                  </span>
                )}
              </span>
            </button>

            {active && (
              <div className="flex flex-col gap-2.5 pr-4 pb-4 pl-[52px]">
                {step.content}
                <div className="mt-2 flex items-center gap-2">
                  {i > 0 && (
                    <Button variant="ghost" onClick={() => onSelect(i - 1)}>
                      <ArrowLeft size={14} /> Back
                    </Button>
                  )}
                  <div className="flex-1" />
                  {next && (
                    <Button
                      variant="primary"
                      disabled={step.problem}
                      title={step.problem ? 'Fix the problem above first' : undefined}
                      onClick={() => onSelect(i + 1)}
                    >
                      Next: {next.title} <ArrowRight size={14} />
                    </Button>
                  )}
                </div>
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}
