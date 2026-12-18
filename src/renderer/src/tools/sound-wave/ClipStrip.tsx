import { type PointerEvent, type ReactNode, useMemo, useRef } from 'react'
import { type Clip, clipSeconds, levels, loudest } from '../../core/soundwave/peaks'

/** Columns the whole clip is drawn in. */
const COLUMNS = 480
/** How near a handle a press has to be to take hold of it, in screen pixels. */
const GRAB = 10

/**
 * The whole recording as a strip, with the part in use marked. Dragging a
 * handle moves that end; dragging anywhere else marks a new part.
 */
export function ClipStrip(props: { clip: Clip; from: number; to: number; playing: number | null; onChoose: (from: number, to: number) => void }): ReactNode {
  const { clip, from, to, onChoose } = props
  const seconds = clipSeconds(clip)
  const drag = useRef<{ fixed: number; before: [number, number] } | null>(null)

  const outline = useMemo(() => {
    const tops = levels(loudest(clip, 0, seconds, COLUMNS))
    let d = ''
    tops.forEach((v, i) => {
      const h = Math.max(0.6, v * 46)
      d += `M${i + 0.15} ${50 - h}h0.7v${2 * h}h-0.7z`
    })
    return d
  }, [clip, seconds])

  const timeAt = (e: PointerEvent<SVGSVGElement>): number => {
    const box = e.currentTarget.getBoundingClientRect()
    const t = ((e.clientX - box.left) / Math.max(1, box.width)) * seconds
    return Math.round(Math.min(seconds, Math.max(0, t)) * 100) / 100
  }
  const near = (e: PointerEvent<SVGSVGElement>, t: number): boolean => {
    const box = e.currentTarget.getBoundingClientRect()
    return Math.abs(box.left + (t / seconds) * box.width - e.clientX) <= GRAB
  }

  const down = (e: PointerEvent<SVGSVGElement>): void => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const t = timeAt(e)
    // a handle near the press is moved, the other one stays; otherwise a new part starts here
    const before: [number, number] = [from, to]
    if (near(e, to)) drag.current = { fixed: from, before }
    else if (near(e, from)) drag.current = { fixed: to, before }
    else {
      drag.current = { fixed: t, before }
      onChoose(t, t)
    }
  }
  const move = (e: PointerEvent<SVGSVGElement>): void => {
    if (drag.current) onChoose(drag.current.fixed, timeAt(e))
  }
  const up = (e: PointerEvent<SVGSVGElement>): void => {
    const held = drag.current
    if (!held) return
    drag.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
    // a click, or a part too short to hear, keeps the part as it was
    if (Math.abs(timeAt(e) - held.fixed) < 0.05) onChoose(...held.before)
  }

  const x = (t: number): number => (t / seconds) * COLUMNS
  return (
    <svg
      data-clip-strip
      role="slider"
      aria-label="The part of the recording in use"
      aria-valuemin={0}
      aria-valuemax={seconds}
      aria-valuenow={from}
      aria-valuetext={`${from.toFixed(2)} to ${to.toFixed(2)} seconds`}
      className="block h-full w-full cursor-col-resize touch-none select-none"
      viewBox={`0 0 ${COLUMNS} 100`}
      preserveAspectRatio="none"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <rect x={x(from)} y={0} width={Math.max(0, x(to) - x(from))} height={100} className="fill-accent-soft" />
      <path d={outline} className="fill-muted" />
      <rect x={0} y={0} width={x(from)} height={100} className="fill-bg" opacity={0.55} />
      <rect x={x(to)} y={0} width={Math.max(0, COLUMNS - x(to))} height={100} className="fill-bg" opacity={0.55} />
      <line x1={x(from)} x2={x(from)} y1={0} y2={100} className="stroke-accent" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <line x1={x(to)} x2={x(to)} y1={0} y2={100} className="stroke-accent" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      {props.playing !== null && <line x1={x(props.playing)} x2={x(props.playing)} y1={0} y2={100} className="stroke-text" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}
