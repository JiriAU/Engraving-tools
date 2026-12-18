/**
 * Proof pictures of the 3D preview: where the camera stands, how far away it has to be
 * for the whole tumbler to fit a picture of a given shape, how a sheet of views is laid
 * out, and how a turntable clip is timed. No drawing here, so all of it can be tested.
 */

export type Vec3 = [number, number, number]

/** The steepest the camera looks down or up: straight above has no "up" left to keep. */
export const STEEPEST = 89

const RAD = Math.PI / 180

/**
 * The direction from the tumbler towards the camera. Turn 0 looks at the front; a positive
 * turn moves the camera to the viewer's right. Height is how far above level it stands.
 */
export function viewDirection(turn: number, height: number): Vec3 {
  const e = Math.max(-STEEPEST, Math.min(STEEPEST, height)) * RAD
  const a = turn * RAD
  return [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)]
}

/** The turn and height a camera at this place looks from. */
export function viewAngles(x: number, y: number, z: number): { turn: number; height: number } {
  const length = Math.hypot(x, y, z)
  if (length === 0) return { turn: 0, height: 0 }
  const height = Math.asin(Math.max(-1, Math.min(1, y / length))) / RAD
  // straight above or below, every turn looks the same
  const turn = Math.hypot(x, z) < length * 1e-9 ? 0 : Math.atan2(x, z) / RAD
  return { turn, height: Math.max(-STEEPEST, Math.min(STEEPEST, height)) }
}

/** A turn brought into 0 up to 360 degrees. */
export function wholeTurn(turn: number): number {
  const t = turn % 360
  return t < 0 ? t + 360 : t
}

/** A circle of the tumbler: its radius and its height above the middle. */
export interface Hoop {
  r: number
  y: number
}

/** Points around each hoop: enough of them for the outline of a turned shape. */
export function hoopPoints(hoops: Hoop[], around = 48): Vec3[] {
  const points: Vec3[] = []
  for (const hoop of hoops) {
    for (let i = 0; i < around; i++) {
      const a = (2 * Math.PI * i) / around
      points.push([hoop.r * Math.sin(a), hoop.y, hoop.r * Math.cos(a)])
    }
  }
  return points
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** The camera's own right and up for a view direction, with the world's up kept upright. */
function cameraAxes(dir: Vec3): { right: Vec3; up: Vec3 } {
  // right = up x dir, for a camera that looks back along dir
  const rx = dir[2]
  const rz = -dir[0]
  const rl = Math.hypot(rx, rz) || 1
  const right: Vec3 = [rx / rl, 0, rz / rl]
  const up: Vec3 = [dir[1] * right[2] - dir[2] * right[1], dir[2] * right[0] - dir[0] * right[2], dir[0] * right[1] - dir[1] * right[0]]
  return { right, up }
}

export interface Framing {
  /** from the point looked at to the camera */
  distance: number
  /** the point looked at: the middle of the tumbler as the camera sees it */
  target: Vec3
}

export interface FrameOptions {
  /** the camera's angle of view from top to bottom, in degrees */
  fov: number
  /** width of the picture over its height */
  aspect: number
  /** share of the picture left empty at each side, 0 to 0.4 */
  margin: number
}

/** How much of half the picture the points take up, across and up, seen from one place. */
export function spread(points: Vec3[], dir: Vec3, framing: Framing, options: FrameOptions): { left: number; right: number; bottom: number; top: number } {
  const { right, up } = cameraAxes(dir)
  const tanV = Math.tan((options.fov * RAD) / 2)
  const tanH = tanV * options.aspect
  let l = Infinity
  let r = -Infinity
  let b = Infinity
  let t = -Infinity
  for (const p of points) {
    const q: Vec3 = [p[0] - framing.target[0], p[1] - framing.target[1], p[2] - framing.target[2]]
    const depth = framing.distance - dot(q, dir)
    const x = dot(q, right) / depth / tanH
    const y = dot(q, up) / depth / tanV
    if (x < l) l = x
    if (x > r) r = x
    if (y < b) b = y
    if (y > t) t = y
  }
  return { left: l, right: r, bottom: b, top: t }
}

/**
 * Where the camera stands for the points to fill the picture up to the margin, and what it
 * looks at for them to sit in the middle. Seen from above, the near rim is larger than the
 * far base, so the middle of the picture is not the middle of the tumbler.
 */
export function frame(points: Vec3[], dir: Vec3, options: FrameOptions): Framing {
  const { right, up } = cameraAxes(dir)
  const tanV = Math.tan((options.fov * RAD) / 2)
  const tanH = tanV * options.aspect
  const room = 1 - 2 * Math.max(0, Math.min(0.4, options.margin))
  const target: Vec3 = [0, 0, 0]
  let distance = 1
  for (let round = 0; round < 8; round++) {
    // never at the point itself, which a single point would ask for
    distance = 1e-3
    for (const p of points) {
      const q: Vec3 = [p[0] - target[0], p[1] - target[1], p[2] - target[2]]
      const near = dot(q, dir)
      distance = Math.max(distance, near + Math.abs(dot(q, right)) / (tanH * room), near + Math.abs(dot(q, up)) / (tanV * room))
    }
    const s = spread(points, dir, { distance, target }, options)
    const dx = ((s.left + s.right) / 2) * tanH * distance
    const dy = ((s.bottom + s.top) / 2) * tanV * distance
    if (Math.abs(dx) + Math.abs(dy) < distance * 1e-5) break
    for (let i = 0; i < 3; i++) target[i] += right[i] * dx + up[i] * dy
  }
  return { distance, target }
}

export type PictureShape = 'square' | 'upright' | 'wide' | 'tall'

export const PICTURE_SHAPES: { value: PictureShape; label: string; aspect: number }[] = [
  { value: 'square', label: 'Square', aspect: 1 },
  { value: 'upright', label: 'Upright, 4 : 5', aspect: 4 / 5 },
  { value: 'wide', label: 'Wide, 4 : 3', aspect: 4 / 3 },
  { value: 'tall', label: 'Tall, 9 : 16', aspect: 9 / 16 }
]

/** Pixels of a picture whose longer side is given. Video needs even numbers, so every size is even. */
export function pictureSize(longSide: number, shape: PictureShape): { width: number; height: number } {
  const aspect = PICTURE_SHAPES.find((s) => s.value === shape)?.aspect ?? 1
  const even = (v: number): number => Math.max(2, Math.round(v / 2) * 2)
  return aspect >= 1 ? { width: even(longSide), height: even(longSide / aspect) } : { width: even(longSide * aspect), height: even(longSide) }
}

export interface SheetView {
  label: string
  /** how far the tumbler is turned from the front, in degrees */
  turn: number
}

/** The four sides of a tumbler, as a customer would name them. */
export const FOUR_VIEWS: SheetView[] = [
  { label: 'Front', turn: 0 },
  { label: 'Right', turn: 90 },
  { label: 'Back', turn: 180 },
  { label: 'Left', turn: 270 }
]

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface SheetLayout {
  width: number
  height: number
  /** where each view is drawn */
  cells: Rect[]
  /** the middle of each view's label, and the baseline it stands on */
  labels: { x: number; y: number }[]
  /** letter heights: the views' labels, the heading and the lines under it */
  labelSize: number
  headingSize: number
  lineSize: number
  /** the first baseline of the words under the views, and the step to the next line; null without words */
  words: { x: number; y: number; step: number; width: number } | null
  /** where the flat design is drawn; null without it */
  flat: Rect | null
}

export interface SheetOptions {
  width: number
  /** how many views stand side by side */
  views: number
  /** number of lines of words under the views, the heading included */
  lines: number
  /** a heading (the customer's name) is the first of the lines */
  heading: boolean
  /** width over height of the flat design; null to leave it out */
  flatAspect: number | null
}

/** Width over height of one view on a sheet: a tumbler is taller than it is wide. */
export const SHEET_CELL_ASPECT = 3 / 4

/** A sheet: the views in a row, their names under them, then the words and the flat design. */
export function sheetLayout(options: SheetOptions): SheetLayout {
  const width = Math.max(200, Math.round(options.width))
  const pad = Math.round(width * 0.025)
  const count = Math.max(1, options.views)
  const cellW = (width - 2 * pad) / count
  const cellH = cellW / SHEET_CELL_ASPECT
  const labelSize = Math.round(width / 62)
  const headingSize = Math.round(width / 44)
  const lineSize = Math.round(width / 66)
  const cells: Rect[] = []
  const labels: { x: number; y: number }[] = []
  for (let i = 0; i < count; i++) {
    cells.push({ x: pad + i * cellW, y: pad, w: cellW, h: cellH })
    labels.push({ x: pad + (i + 0.5) * cellW, y: pad + cellH + labelSize * 1.5 })
  }
  let bottom = pad + cellH + labelSize * 2.4
  const hasWords = options.lines > 0
  const hasFlat = options.flatAspect !== null && options.flatAspect > 0
  let words: SheetLayout['words'] = null
  let flat: Rect | null = null
  if (hasWords || hasFlat) {
    const top = bottom + pad
    const step = lineSize * 1.6
    const wordsHeight = hasWords ? (options.heading ? headingSize * 1.5 : 0) + (options.lines - (options.heading ? 1 : 0)) * step : 0
    // the flat design takes the right-hand side, no taller than a third of a view
    const flatRoomW = hasWords ? (width - 2 * pad) * 0.42 : width - 2 * pad
    const flatMaxH = cellH * 0.34
    let flatH = 0
    if (hasFlat) {
      const aspect = options.flatAspect as number
      let w = flatRoomW
      let h = w / aspect
      if (h > flatMaxH) {
        h = flatMaxH
        w = h * aspect
      }
      flatH = h
      flat = { x: hasWords ? width - pad - w : (width - w) / 2, y: top, w, h }
    }
    if (hasWords) {
      const first = options.heading ? headingSize : lineSize
      words = { x: pad * 1.4, y: top + first, step, width: hasFlat ? (width - 2 * pad) * 0.55 : width - 2.8 * pad }
    }
    bottom = top + Math.max(wordsHeight, flatH)
  }
  return { width, height: Math.round(bottom + pad), cells, labels, labelSize, headingSize, lineSize, words, flat }
}

/** Frames shown each second of a turntable clip. */
export const CLIP_RATE = 30

export interface ClipPlan {
  frames: number
  /** how far the tumbler has turned at a frame, in degrees; the last frame stops one step short of a whole turn, so the clip loops */
  turnAt(frame: number): number
}

/** One whole turn in the given number of seconds, starting from a turn. */
export function clipPlan(seconds: number, from = 0, rate = CLIP_RATE): ClipPlan {
  const frames = Math.max(2, Math.round(seconds * rate))
  return { frames, turnAt: (frame) => wholeTurn(from + (360 * frame) / frames) }
}

/** Bits per second that keep a clip of this size clean without making it heavy. */
export function clipBitrate(width: number, height: number): number {
  return Math.round(Math.max(2_000_000, Math.min(16_000_000, width * height * 6)))
}

/** Dark words on a light sheet, light words on a dark one. A see-through sheet is read on white. */
export function wordColour(background: string | null): string {
  const m = background ? /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(background.trim()) : null
  if (!m) return '#1b1e23'
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const c = parseInt(h, 16) / 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return light > 0.3 ? '#1b1e23' : '#f2f3f5'
}
