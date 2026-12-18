import { type ReactNode, useState } from 'react'
import { Note } from '../../../ui/controls'
import { usePipeline } from '../pipeline'

/** The sentence at the top of a section that says what it is for. */
export function Lead(props: { children: ReactNode }): ReactNode {
  return <p className="m-0 text-[12.5px] leading-snug text-muted">{props.children}</p>
}

/** A thin rule with a heading, for a second group of controls inside a section. */
export function Group(props: { title: string; children: ReactNode }): ReactNode {
  return (
    <div className="mt-1.5 flex flex-col gap-2.5 border-t border-line pt-3">
      <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">{props.title}</div>
      {props.children}
    </div>
  )
}

/** Things about the current job that work but deserve a look. */
export function LayoutWarnings(): ReactNode {
  const { layout, zoneHits } = usePipeline()
  if (!layout) return null
  const inZones = layout.zones.filter((_, i) => zoneHits[i]).map((z) => `The artwork runs into “${z.name}”, which it must stay out of.`)
  return [...layout.warnings, ...inZones].map((w) => (
    <Note key={w} tone="warn">
      {w}
    </Note>
  ))
}

export interface SaveState {
  /** label of the job that is running */
  busy: string | null
  status: { tone: 'good' | 'bad'; text: string } | null
  run(label: string, job: () => Promise<string | null>): void
}

/** Runs a save and keeps what to tell the user about it. */
export function useSaver(): SaveState {
  const [busy, setBusy] = useState<string | null>(null)
  const [status, setStatus] = useState<SaveState['status']>(null)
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
  return { busy, status, run }
}

export function SaveStatus(props: { status: SaveState['status'] }): ReactNode {
  if (!props.status) return null
  return (
    <p className={`m-0 text-[12px] ${props.status.tone === 'good' ? 'text-good' : 'text-bad'}`} role="status">
      {props.status.text}
    </p>
  )
}
