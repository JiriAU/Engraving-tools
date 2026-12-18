import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { type Crop, type Handle, dragCrop } from '../../core/raster/crop'

const CORNERS: Handle[] = ['nw', 'ne', 'se', 'sw']
const EDGES: Handle[] = ['n', 'e', 's', 'w']
const CURSORS: Record<Handle, string> = { move: 'move', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' }

/** Side of a handle on the screen, in pixels. */
const HANDLE = 12

/**
 * The whole photo with a frame around the part that is kept. Drag the frame to
 * move it and a handle to change it. With a shape held, only the corners can
 * be dragged.
 */
export function CropView(props: {
  href: string
  /** the photo's size in its own pixels */
  width: number
  height: number
  crop: Crop
  /** width over height the kept part is held to, or null for any */
  shape: number | null
  onChange: (crop: Crop) => void
}): ReactNode {
  const { width, height, crop, shape } = props
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{ handle: Handle; start: Crop; x: number; y: number } | null>(null)
  // room around the photo, so that handles on its edge can be reached
  const pad = Math.max(width, height) * 0.03
  const box = { x: -pad, y: -pad, w: width + 2 * pad, h: height + 2 * pad }
  /** photo pixels to one pixel of the screen */
  const [scale, setScale] = useState(1)

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const measure = (): void => {
      const rect = svg.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) setScale(Math.max(box.w / rect.width, box.h / rect.height))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(svg)
    return () => observer.disconnect()
  }, [box.w, box.h])

  /** A place on the screen in shares of the photo. */
  const toPhoto = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return { x: 0, y: 0 }
    // the photo is fitted whole, so one scale applies both ways
    const k = Math.max(box.w / rect.width, box.h / rect.height)
    const offX = (rect.width * k - box.w) / 2
    const offY = (rect.height * k - box.h) / 2
    return { x: (box.x - offX + (clientX - rect.left) * k) / width, y: (box.y - offY + (clientY - rect.top) * k) / height }
  }

  const grab = (handle: Handle) => (e: PointerEvent<SVGElement>) => {
    e.stopPropagation()
    svgRef.current?.setPointerCapture(e.pointerId)
    const p = toPhoto(e.clientX, e.clientY)
    drag.current = { handle, start: crop, x: p.x, y: p.y }
  }
  const onPointerMove = (e: PointerEvent<SVGSVGElement>): void => {
    const d = drag.current
    if (!d) return
    const p = toPhoto(e.clientX, e.clientY)
    props.onChange(dragCrop(d.start, d.handle, p.x - d.x, p.y - d.y, shape, width / height))
  }
  const release = (): void => {
    drag.current = null
  }

  const x = crop.x * width
  const y = crop.y * height
  const w = crop.w * width
  const h = crop.h * height
  const side = HANDLE * scale
  const at = (handle: Handle): { cx: number; cy: number } => ({
    cx: handle.includes('w') ? x : handle.includes('e') ? x + w : x + w / 2,
    cy: handle.includes('n') ? y : handle.includes('s') ? y + h : y + h / 2
  })

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label="The photo and the part that is kept"
      className="h-full w-full touch-none select-none"
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <image href={props.href} x={0} y={0} width={width} height={height} preserveAspectRatio="none" />
      {/* what is cut away, darkened */}
      <path d={`M0 0H${width}V${height}H0Z M${x} ${y}v${h}h${w}v${-h}Z`} fill="#0b0d10" fillOpacity={0.62} fillRule="evenodd" />
      <rect data-crop x={x} y={y} width={w} height={h} fill="transparent" stroke="#ffffff" strokeWidth={1.5 * scale} style={{ cursor: CURSORS.move }} onPointerDown={grab('move')} />
      {/* thirds, to place the subject by */}
      {[1, 2].map((i) => (
        <g key={i} stroke="#ffffff" strokeOpacity={0.35} strokeWidth={scale} pointerEvents="none">
          <line x1={x + (w * i) / 3} y1={y} x2={x + (w * i) / 3} y2={y + h} />
          <line x1={x} y1={y + (h * i) / 3} x2={x + w} y2={y + (h * i) / 3} />
        </g>
      ))}
      {[...CORNERS, ...(shape ? [] : EDGES)].map((handle) => {
        const { cx, cy } = at(handle)
        return (
          <rect
            key={handle}
            data-handle={handle}
            x={cx - side / 2}
            y={cy - side / 2}
            width={side}
            height={side}
            fill="#ffffff"
            stroke="#0b0d10"
            strokeWidth={scale}
            style={{ cursor: CURSORS[handle] }}
            onPointerDown={grab(handle)}
          />
        )
      })}
    </svg>
  )
}
