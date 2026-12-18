import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reduce } from '../../core/raster/grey'

/** How large a pixel of the photo is drawn in the close-up, in pixels of the screen. */
const CLOSE_UP = 3

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0]
}

/**
 * The photo as it will burn. Shown whole, a large photo is made smaller by
 * averaging its dots, so that its tones are true and no pattern appears that
 * is not there. The close-up shows every dot.
 */
export function DotsView(props: {
  /** one byte a pixel: 0 where the laser burns, 255 where it does not */
  pixels: Uint8Array
  width: number
  height: number
  /** the colour of what is engraved */
  burned: string
  /** the colour of what is left alone */
  bare: string
  closeUp: boolean
  ariaLabel: string
}): ReactNode {
  const { pixels, width, height, burned, bare, closeUp } = props
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null)
  const dpr = window.devicePixelRatio || 1

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const measure = (): void => setRoom({ w: box.clientWidth, h: box.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  // how many of the photo's pixels go into one of the screen's
  const factor = closeUp || !room ? 1 : Math.max(1, Math.ceil(Math.max(width / Math.max(1, (room.w - 24) * dpr), height / Math.max(1, (room.h - 24) * dpr))))
  const shownW = Math.max(1, Math.floor(width / factor))
  const shownH = Math.max(1, Math.floor(height / factor))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !room) return
    const small = reduce(pixels, width, height, factor)
    canvas.width = small.width
    canvas.height = small.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    // every grey between the two colours, as the four bytes of a pixel
    const [r0, g0, b0] = rgb(burned)
    const [r1, g1, b1] = rgb(bare)
    const colours = new Uint32Array(256)
    for (let v = 0; v < 256; v++) {
      const t = v / 255
      const r = Math.round(r0 + (r1 - r0) * t)
      const g = Math.round(g0 + (g1 - g0) * t)
      const b = Math.round(b0 + (b1 - b0) * t)
      colours[v] = (255 << 24) | (b << 16) | (g << 8) | r
    }
    const image = ctx.createImageData(small.width, small.height)
    const out = new Uint32Array(image.data.buffer)
    for (let i = 0; i < out.length; i++) out[i] = colours[small.pixels[i]]
    ctx.putImageData(image, 0, 0)
  }, [pixels, width, height, factor, burned, bare, room])

  // the close-up starts in the middle of the photo
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box || !closeUp) return
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2
    box.scrollTop = (box.scrollHeight - box.clientHeight) / 2
  }, [closeUp, width, height])

  const style = closeUp
    ? { width: width * CLOSE_UP, height: height * CLOSE_UP, imageRendering: 'pixelated' as const }
    : { width: shownW / dpr, height: shownH / dpr, imageRendering: factor === 1 ? ('pixelated' as const) : ('auto' as const) }

  return (
    <div ref={boxRef} className="h-full w-full overflow-auto">
      <div className="flex min-h-full min-w-full items-center justify-center p-3" style={closeUp ? { width: 'max-content' } : undefined}>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={props.ariaLabel}
          data-dots={`${width}x${height}`}
          data-reduced={factor}
          className="block shrink-0 shadow-[0_0_0_1px_var(--color-line)]"
          style={style}
        />
      </div>
    </div>
  )
}
