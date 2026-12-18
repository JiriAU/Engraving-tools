import { describe, expect, it } from 'vitest'
import {
  CLIP_RATE,
  FOUR_VIEWS,
  PICTURE_SHAPES,
  SHEET_CELL_ASPECT,
  type Vec3,
  clipBitrate,
  clipPlan,
  frame,
  hoopPoints,
  pictureSize,
  sheetLayout,
  spread,
  viewAngles,
  viewDirection,
  wholeTurn,
  wordColour
} from '../src/renderer/src/core/proof/view'

const close = (a: number, b: number, tol = 1e-6): boolean => Math.abs(a - b) <= tol

describe('where a proof is looked at from', () => {
  it('looks at the front from straight ahead, and at the right side after a quarter turn', () => {
    const front = viewDirection(0, 0)
    expect(front.map((v) => +v.toFixed(9))).toEqual([0, 0, 1])
    const right = viewDirection(90, 0)
    expect(right.map((v) => +v.toFixed(9))).toEqual([1, 0, 0])
    expect(viewDirection(0, 30)[1]).toBeCloseTo(0.5, 9)
  })

  it('is always one unit long', () => {
    for (const [turn, height] of [[0, 0], [37, 18], [200, -40], [-80, 75]]) {
      expect(Math.hypot(...viewDirection(turn, height))).toBeCloseTo(1, 12)
    }
  })

  it('never looks straight down, where the tumbler has no upright left', () => {
    const steep = viewDirection(0, 90)
    expect(steep[2]).toBeGreaterThan(0.01)
    expect(viewAngles(0, 1, 0).height).toBe(89)
  })

  it('gets the same angles back from a place the camera stands at', () => {
    for (const [turn, height] of [[0, 18.26], [45, 0], [135, 30], [-120, -20], [179, 60]]) {
      const d = viewDirection(turn, height)
      const back = viewAngles(d[0] * 480, d[1] * 480, d[2] * 480)
      expect(back.turn).toBeCloseTo(turn, 9)
      expect(back.height).toBeCloseTo(height, 9)
    }
    expect(viewAngles(0, 0, 0)).toEqual({ turn: 0, height: 0 })
  })

  it('brings any turn into one whole turn', () => {
    expect(wholeTurn(-90)).toBe(270)
    expect(wholeTurn(360)).toBe(0)
    expect(wholeTurn(725)).toBe(5)
    expect(wholeTurn(12.5)).toBe(12.5)
  })
})

describe('bringing the whole tumbler into a picture', () => {
  // a tumbler 175 tall, 89 across at the rim and 70 at the base
  const points = hoopPoints([
    { r: 44.5, y: 87.5 },
    { r: 35, y: -87.5 }
  ])
  const margin = 0.06
  const room = 1 - 2 * margin

  it('puts points around every hoop at its radius and height', () => {
    expect(points).toHaveLength(96)
    expect(points.slice(0, 48).every((p) => close(Math.hypot(p[0], p[2]), 44.5) && p[1] === 87.5)).toBe(true)
    expect(points.slice(48).every((p) => close(Math.hypot(p[0], p[2]), 35) && p[1] === -87.5)).toBe(true)
  })

  it('fills the picture up to the margin, and no further, from any side and in any shape', () => {
    for (const shape of PICTURE_SHAPES) {
      for (const [turn, height] of [[0, 0], [0, 18.26], [70, 35], [200, -25], [10, 80]]) {
        const dir = viewDirection(turn, height)
        const options = { fov: 32, aspect: shape.aspect, margin }
        const framing = frame(points, dir, options)
        const s = spread(points, dir, framing, options)
        const across = Math.max(-s.left, s.right)
        const up = Math.max(-s.bottom, s.top)
        expect(across).toBeLessThanOrEqual(room + 1e-6)
        expect(up).toBeLessThanOrEqual(room + 1e-6)
        // one of the two reaches the margin: nothing is wasted
        expect(Math.max(across, up)).toBeGreaterThan(room - 1e-3)
      }
    }
  })

  it('puts the tumbler in the middle of the picture, also when seen from above', () => {
    const dir = viewDirection(0, 30)
    const options = { fov: 32, aspect: 1, margin }
    const framing = frame(points, dir, options)
    const s = spread(points, dir, framing, options)
    expect(s.top + s.bottom).toBeCloseTo(0, 3)
    expect(s.left + s.right).toBeCloseTo(0, 3)
    // looked at from where the camera's middle falls, not at the middle of the tumbler itself
    expect(Math.hypot(...framing.target)).toBeGreaterThan(0.5)
    // straight on, the middle of the picture is the middle of the tumbler
    const level = frame(points, viewDirection(40, 0), options)
    expect(Math.hypot(...level.target)).toBeLessThan(2.5)
  })

  it('stands further back for a narrow picture and for a wider margin', () => {
    const dir = viewDirection(0, 10)
    const wide = frame(points, dir, { fov: 32, aspect: 4 / 3, margin }).distance
    const square = frame(points, dir, { fov: 32, aspect: 1, margin }).distance
    const narrow = frame(points, dir, { fov: 32, aspect: 0.3, margin }).distance
    expect(wide).toBeCloseTo(square, 6) // the height decides for both
    expect(narrow).toBeGreaterThan(square * 1.3)
    expect(frame(points, dir, { fov: 32, aspect: 1, margin: 0.2 }).distance).toBeGreaterThan(square * 1.2)
  })

  it('keeps the same distance all the way around, so the four views match', () => {
    const options = { fov: 32, aspect: SHEET_CELL_ASPECT, margin }
    const distances = FOUR_VIEWS.map((v) => frame(points, viewDirection(v.turn, 18), options).distance)
    for (const d of distances) expect(d).toBeCloseTo(distances[0], 3)
  })

  it('copes with a single point', () => {
    const one: Vec3[] = [[0, 0, 0]]
    expect(Number.isFinite(frame(one, viewDirection(0, 0), { fov: 32, aspect: 1, margin }).distance)).toBe(true)
  })
})

describe('the size of a picture', () => {
  it('gives the longer side the chosen size', () => {
    expect(pictureSize(2000, 'square')).toEqual({ width: 2000, height: 2000 })
    expect(pictureSize(2000, 'upright')).toEqual({ width: 1600, height: 2000 })
    expect(pictureSize(1080, 'wide')).toEqual({ width: 1080, height: 810 })
    expect(pictureSize(1080, 'tall')).toEqual({ width: 608, height: 1080 })
  })

  it('is even both ways, as video needs', () => {
    for (const shape of PICTURE_SHAPES) {
      for (const size of [720, 1080, 2000, 3000, 4000]) {
        const { width, height } = pictureSize(size, shape.value)
        expect(width % 2).toBe(0)
        expect(height % 2).toBe(0)
        expect(Math.max(width, height)).toBe(size)
      }
    }
  })
})

describe('a sheet of views', () => {
  it('sets the views side by side inside the sheet, each the shape of a tumbler', () => {
    const sheet = sheetLayout({ width: 3000, views: 4, lines: 0, heading: false, flatAspect: null })
    expect(sheet.width).toBe(3000)
    expect(sheet.cells).toHaveLength(4)
    sheet.cells.forEach((cell, i) => {
      expect(cell.w / cell.h).toBeCloseTo(SHEET_CELL_ASPECT, 9)
      expect(cell.x).toBeGreaterThanOrEqual(0)
      expect(cell.x + cell.w).toBeLessThanOrEqual(3000)
      if (i > 0) expect(cell.x).toBeGreaterThanOrEqual(sheet.cells[i - 1].x + sheet.cells[i - 1].w - 1e-6)
      // the name of a view stands under its middle
      expect(sheet.labels[i].x).toBeCloseTo(cell.x + cell.w / 2, 6)
      expect(sheet.labels[i].y).toBeGreaterThan(cell.y + cell.h)
      expect(sheet.labels[i].y).toBeLessThan(sheet.height)
    })
    expect(sheet.words).toBeNull()
    expect(sheet.flat).toBeNull()
  })

  it('grows downwards for words and the flat design, and keeps them apart', () => {
    const bare = sheetLayout({ width: 3000, views: 4, lines: 0, heading: false, flatAspect: null })
    const full = sheetLayout({ width: 3000, views: 4, lines: 4, heading: true, flatAspect: 1 })
    expect(full.height).toBeGreaterThan(bare.height)
    expect(full.words).not.toBeNull()
    expect(full.flat).not.toBeNull()
    const words = full.words as NonNullable<typeof full.words>
    const flat = full.flat as NonNullable<typeof full.flat>
    expect(flat.w / flat.h).toBeCloseTo(1, 9)
    expect(flat.x + flat.w).toBeLessThanOrEqual(3000)
    expect(flat.y + flat.h).toBeLessThan(full.height)
    expect(flat.y).toBeGreaterThan(full.cells[0].y + full.cells[0].h)
    // the words end before the flat design starts
    expect(words.x + words.width).toBeLessThan(flat.x)
    // every line stands inside the sheet
    const lastLine = words.y + full.headingSize * 0.5 + 3 * words.step
    expect(lastLine).toBeLessThan(full.height)
  })

  it('fits a design of any shape under the views', () => {
    for (const aspect of [0.2, 1, 3.2, 12]) {
      const sheet = sheetLayout({ width: 2000, views: 4, lines: 2, heading: false, flatAspect: aspect })
      const flat = sheet.flat as NonNullable<typeof sheet.flat>
      expect(flat.w / flat.h).toBeCloseTo(aspect, 6)
      expect(flat.h).toBeLessThanOrEqual(sheet.cells[0].h * 0.34 + 1e-6)
      expect(flat.x).toBeGreaterThanOrEqual(0)
      expect(flat.x + flat.w).toBeLessThanOrEqual(2000)
    }
    // without words the design stands in the middle
    const alone = sheetLayout({ width: 2000, views: 4, lines: 0, heading: false, flatAspect: 2 })
    const flat = alone.flat as NonNullable<typeof alone.flat>
    expect(flat.x + flat.w / 2).toBeCloseTo(1000, 6)
  })

  it('names the four sides a quarter turn apart, starting at the front', () => {
    expect(FOUR_VIEWS.map((v) => v.turn)).toEqual([0, 90, 180, 270])
    expect(FOUR_VIEWS[0].label).toBe('Front')
  })
})

describe('a turntable clip', () => {
  it('turns once, evenly, and stops one step short so that it loops', () => {
    const plan = clipPlan(6)
    expect(plan.frames).toBe(6 * CLIP_RATE)
    expect(plan.turnAt(0)).toBe(0)
    expect(plan.turnAt(plan.frames - 1)).toBeCloseTo(360 - 360 / plan.frames, 9)
    expect(plan.turnAt(plan.frames)).toBeCloseTo(0, 9)
    const step = plan.turnAt(1) - plan.turnAt(0)
    for (let i = 1; i < plan.frames; i++) expect(plan.turnAt(i) - plan.turnAt(i - 1)).toBeCloseTo(step, 9)
  })

  it('can start from any side', () => {
    const plan = clipPlan(4, 300)
    expect(plan.turnAt(0)).toBe(300)
    expect(plan.turnAt(plan.frames / 2)).toBeCloseTo(120, 9)
  })

  it('asks for more data for a larger clip, within limits', () => {
    expect(clipBitrate(1080, 1080)).toBeGreaterThan(clipBitrate(720, 720))
    expect(clipBitrate(100, 100)).toBe(2_000_000)
    expect(clipBitrate(8000, 8000)).toBe(16_000_000)
  })
})

describe('the colour of the words on a sheet', () => {
  it('is dark on light and light on dark', () => {
    expect(wordColour('#ffffff')).toBe('#1b1e23')
    expect(wordColour('#d9dde3')).toBe('#1b1e23')
    expect(wordColour('#181b20')).toBe('#f2f3f5')
    expect(wordColour('#1f3a5f')).toBe('#f2f3f5')
  })

  it('is dark for a see-through sheet, which is read on white, and for a colour it cannot read', () => {
    expect(wordColour(null)).toBe('#1b1e23')
    expect(wordColour('blue')).toBe('#1b1e23')
  })
})
