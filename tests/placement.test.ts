import { describe, expect, it } from 'vitest'
import type { Pt } from '../src/renderer/src/core/bezier/cubic'
import { emptyBox, extendBox } from '../src/renderer/src/core/bezier/cubic'
import {
  FILE_MARGIN,
  MARK_ARM,
  type Homography,
  type Marker,
  SAMPLE,
  SHEETS,
  applyH,
  artworkMatrix,
  cameraFrom,
  checkPoints,
  homographyFrom,
  invertH,
  liftedView,
  markerBounds,
  markerCorners,
  markerGroup,
  marksFile,
  multiplyH,
  onArtwork,
  pastMarker,
  photoPixelsPerMm,
  placedBounds,
  placedCorners,
  placedFile,
  quadFault,
  sampleMarks,
  samplePicture,
  sampleProject,
  scaleAboutH,
  scaleAt,
  seenOnLift,
  shownArea,
  straighten,
  tinted
} from '../src/renderer/src/core/placement'
import { contentBox } from '../src/renderer/src/core/svg/flatten'
import { guideStyle, scoreStyle, engraveStyle } from '../src/renderer/src/core/svg/laser'
import { rectPath } from '../src/renderer/src/core/svg/shapes'
import { applyMatrix } from '../src/renderer/src/core/svg/transform'
import type { FlatGroup } from '../src/renderer/src/core/svg/types'

const RECT: Marker = { kind: 'marks', width: 200, height: 140 }

/** A camera with everything known, for making photos of points. */
function camera(opts: { foot: Pt; height: number; aim: Pt; roll: number; focal: number; width: number; height2: number }) {
  const eye = [opts.foot.x, opts.foot.y, -opts.height]
  const unit = (v: number[]): number[] => {
    const l = Math.hypot(v[0], v[1], v[2])
    return v.map((c) => c / l)
  }
  const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const forward = unit([opts.aim.x - eye[0], opts.aim.y - eye[1], -eye[2]])
  const a = (opts.roll * Math.PI) / 180
  const up = [Math.sin(a), -Math.cos(a), 0]
  const along = dot(up, forward)
  const down = unit(up.map((c, i) => -(c - along * forward[i])))
  const right = [down[1] * forward[2] - down[2] * forward[1], down[2] * forward[0] - down[0] * forward[2], down[0] * forward[1] - down[1] * forward[0]]
  return (p: Pt, above = 0): Pt => {
    const v = [p.x - eye[0], p.y - eye[1], -above - eye[2]]
    const z = dot(v, forward)
    return { x: opts.width / 2 + (opts.focal * dot(v, right)) / z, y: opts.height2 / 2 + (opts.focal * dot(v, down)) / z }
  }
}

function near(a: Pt, b: Pt, within: number): void {
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(within)
}

describe('straightening by four points', () => {
  it('takes each of the four points to its partner', () => {
    const from = markerCorners(RECT)
    const to = [
      { x: 312, y: 208 },
      { x: 1290, y: 260 },
      { x: 1244, y: 980 },
      { x: 280, y: 905 }
    ]
    const h = homographyFrom(from, to)
    from.forEach((p, i) => near(applyH(h, p), to[i], 1e-8))
    const back = invertH(h)
    to.forEach((p, i) => near(applyH(back, p), from[i], 1e-8))
  })

  it('is exact for every other point of the surface, whatever the angle of the camera', () => {
    for (const [aim, roll, height] of [
      [{ x: 100, y: 70 }, 0, 400],
      [{ x: 40, y: 150 }, 17, 520],
      [{ x: 260, y: -40 }, -140, 330],
      [{ x: 100, y: 300 }, 90, 700]
    ] as const) {
      const see = camera({ foot: { x: 120, y: 80 }, height, aim, roll, focal: 3100, width: 4000, height2: 3000 })
      const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((c) => see(c)))
      const back = invertH(h)
      for (const p of [{ x: 57.3, y: 12.9 }, { x: 180, y: 139 }, { x: -60, y: 220 }, { x: 310, y: -45 }, ...checkPoints(RECT)]) {
        near(applyH(h, p), see(p), 1e-6)
        near(applyH(back, see(p)), p, 1e-7)
      }
    }
  })

  it('refuses four points with three in a line', () => {
    expect(() => homographyFrom(markerCorners(RECT), [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 10 }])).toThrow(/four-sided/)
  })

  it('multiplies and inverts as matrices do', () => {
    const a = homographyFrom(markerCorners(RECT), [{ x: 3, y: 4 }, { x: 90, y: 11 }, { x: 80, y: 77 }, { x: -5, y: 60 }])
    const b = scaleAboutH({ x: 20, y: -7 }, 1.3)
    const p = { x: 44, y: 91 }
    near(applyH(multiplyH(a, b), p), applyH(a, applyH(b, p)), 1e-9)
    near(applyH(multiplyH(a, invertH(a)), p), p, 1e-9)
    near(applyH(b, { x: 20, y: -7 }), { x: 20, y: -7 }, 1e-12)
    near(applyH(b, { x: 30, y: -7 }), { x: 33, y: -7 }, 1e-12)
  })

  it('says how many photo pixels a millimetre takes', () => {
    // straight down from 400 mm with a 3000 pixel lens: 7.5 pixels to the millimetre everywhere
    const see = camera({ foot: { x: 100, y: 70 }, height: 400, aim: { x: 100, y: 70 }, roll: 30, focal: 3000, width: 4000, height2: 3000 })
    const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((c) => see(c)))
    expect(scaleAt(h, { x: 10, y: 20 })).toBeCloseTo(7.5, 8)
    expect(photoPixelsPerMm(h, { x: 190, y: 130 })).toBeCloseTo(7.5, 8)
    expect(scaleAt(invertH(h), see({ x: 50, y: 50 }))).toBeCloseTo(1 / 7.5, 8)
  })

  it('tells marks in order from marks the wrong way round, crossed or too close', () => {
    const good = [{ x: 100, y: 100 }, { x: 900, y: 120 }, { x: 880, y: 700 }, { x: 90, y: 660 }]
    expect(quadFault(good)).toBeNull()
    expect(quadFault([good[0], good[3], good[2], good[1]])).toBe('mirrored')
    expect(quadFault([good[0], good[2], good[1], good[3]])).toBe('crossed')
    expect(quadFault([good[0], { x: 103, y: 100 }, good[2], good[3]])).toBe('small')
    // turned upside down is still in order: the photo may be taken from any side
    expect(quadFault([good[2], good[3], good[0], good[1]])).toBeNull()
  })
})

describe('the camera behind a photo', () => {
  const cases = [
    { foot: { x: 100, y: 70 }, aim: { x: 100, y: 70 }, roll: 0, height: 400, focal: 3000 },
    { foot: { x: 130, y: 95 }, aim: { x: 100, y: 70 }, roll: 4, height: 450, focal: 2900 },
    { foot: { x: 20, y: 200 }, aim: { x: 110, y: 60 }, roll: -25, height: 380, focal: 3400 },
    { foot: { x: 260, y: -30 }, aim: { x: 90, y: 80 }, roll: 160, height: 600, focal: 4200 },
    { foot: { x: 100, y: 330 }, aim: { x: 100, y: 60 }, roll: 0, height: 350, focal: 2600 }
  ]

  it('is found from the photo and the height of the lens', () => {
    for (const c of cases) {
      const see = camera({ ...c, width: 4000, height2: 3000 })
      const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((p) => see(p)))
      const found = cameraFrom(h, 4000, 3000, c.height)
      expect(found).not.toBeNull()
      if (!found) continue
      near(found.foot, c.foot, 1e-4)
      expect(found.height).toBeCloseTo(c.height, 5)
      expect(found.focal / c.focal).toBeCloseTo(1, 6)
      const tilt = (Math.atan(Math.hypot(c.aim.x - c.foot.x, c.aim.y - c.foot.y) / c.height) * 180) / Math.PI
      expect(found.tilt).toBeCloseTo(tilt, 4)
    }
  })

  it('goes by the measured height for a photo taken from straight above, which says nothing about its lens', () => {
    const c = cases[0]
    const see = camera({ ...c, width: 4000, height2: 3000 })
    const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((p) => see(p)))
    for (const height of [100, 250, 400, 440, 900, 1500]) {
      const found = cameraFrom(h, 4000, 3000, height)!
      expect(found.height / height).toBeCloseTo(1, 6)
      expect(found.tilt).toBeLessThan(0.01)
      near(found.foot, c.foot, 1e-3)
    }
  })

  it('goes by the photo itself where it was taken at a slant, and a height measured wrongly does little harm', () => {
    // 15 degrees off straight down; the tape said 440 where 400 was true
    const c = { foot: { x: 166, y: 158 }, aim: { x: 100, y: 70 }, roll: 5, height: 400, focal: 3000 }
    const see = camera({ ...c, width: 4000, height2: 3000 })
    const marks = markerCorners(RECT).map((p) => see(p))
    const h = homographyFrom(markerCorners(RECT), marks)
    const found = cameraFrom(h, 4000, 3000, 440, 1500)!
    expect(found.tilt).toBeGreaterThan(14)
    expect(found.height).toBeGreaterThan(395)
    expect(found.height).toBeLessThan(412)
    const back = invertH(liftedView(h, found, 18))
    for (const p of [{ x: 20, y: 20 }, { x: 180, y: 120 }, { x: 180, y: 20 }, { x: 20, y: 120 }]) near(applyH(back, see(p, 18)), p, 0.3)
    // and marks picked a pixel out do not throw it far either
    const rough = homographyFrom(markerCorners(RECT), marks.map((m, i) => ({ x: m.x + (i % 2 ? 1 : -1), y: m.y + (i < 2 ? 1 : -1) })))
    const again = cameraFrom(rough, 4000, 3000, 400, 1500)!
    expect(Math.abs(again.height - 400)).toBeLessThan(12)
  })

  it('puts the top of a thick item where it truly is', () => {
    for (const c of cases) {
      const see = camera({ ...c, width: 4000, height2: 3000 })
      const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((p) => see(p)))
      const found = cameraFrom(h, 4000, 3000, c.height)!
      for (const lift of [3, 18, 60]) {
        const top = liftedView(h, found, lift)
        const back = invertH(top)
        for (const p of [{ x: 30, y: 25 }, { x: 170, y: 110 }, { x: 100, y: 70 }, { x: 5, y: 135 }]) {
          // the photo shows the point on top of the item; read back, it is where it was put
          near(applyH(back, see(p, lift)), p, 1e-4)
          near(applyH(top, p), see(p, lift), 1e-4)
        }
        // read as if it lay on the marks' surface, the same point is out by its distance from under the camera
        const flat = applyH(invertH(h), see({ x: 170, y: 110 }, lift))
        const out = (Math.hypot(170 - c.foot.x, 110 - c.foot.y) * lift) / (c.height - lift)
        expect(Math.hypot(flat.x - 170, flat.y - 110)).toBeCloseTo(out, 4)
      }
    }
  })

  it('shows the marks nearer the point under the camera on a picture of the top', () => {
    const c = cases[1]
    const see = camera({ ...c, width: 4000, height2: 3000 })
    const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((p) => see(p)))
    const found = cameraFrom(h, 4000, 3000, c.height)!
    const top = invertH(liftedView(h, found, 18))
    for (const m of [...markerCorners(RECT), ...checkPoints(RECT)]) near(applyH(top, see(m)), seenOnLift(m, found, 18), 1e-4)
    near(seenOnLift(c.foot, found, 18), c.foot, 1e-4)
  })

  it('leaves a thin item alone and refuses one as tall as the camera', () => {
    const c = cases[0]
    const see = camera({ ...c, width: 4000, height2: 3000 })
    const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((p) => see(p)))
    const found = cameraFrom(h, 4000, 3000, c.height)!
    expect(liftedView(h, found, 0)).toBe(h)
    expect(() => liftedView(h, found, 405)).toThrow(/tall/)
    expect(cameraFrom(h, 4000, 3000, 0)).toBeNull()
  })

  it('is hardly moved by a height that is a little out', () => {
    // 20 mm out in 450: the top of an 18 mm item moves by under a tenth of a millimetre near the middle
    const c = cases[1]
    const see = camera({ ...c, width: 4000, height2: 3000 })
    const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((p) => see(p)))
    const guessed = cameraFrom(h, 4000, 3000, c.height + 20)!
    const back = invertH(liftedView(h, guessed, 18))
    const p = { x: 60, y: 40 }
    const off = applyH(back, see(p, 18))
    expect(Math.hypot(off.x - p.x, off.y - p.y)).toBeLessThan(0.25)
  })
})

describe('the straightened picture', () => {
  it('shows the sample photo at true size, the marks where they are', () => {
    const photo = samplePicture(800)
    const marks = sampleMarks(photo.width, photo.height)
    const h = homographyFrom(markerCorners(SAMPLE.marker), marks)
    const perMm = 4
    const area = { x: -10, y: -10, width: 220, height: 160 }
    const flat = straighten(photo, h, area, perMm)
    expect([flat.width, flat.height]).toEqual([880, 640])
    const at = (p: Pt): number[] => {
      const i = Math.floor((p.x - area.x) * perMm)
      const j = Math.floor((p.y - area.y) * perMm)
      return [...flat.data.subarray((j * flat.width + i) * 4, (j * flat.width + i) * 4 + 4)]
    }
    // the board is pale; a scored line is darker even where a small photo blurs it
    const dark = (c: number[]): boolean => c[0] < 200
    // scored lines are dark on the pale board: every cross and the ring around the first
    for (const c of markerCorners(SAMPLE.marker)) {
      expect(dark(at(c))).toBe(true)
      expect(dark(at({ x: c.x + MARK_ARM - 1, y: c.y }))).toBe(true)
      expect(dark(at({ x: c.x + 4.5, y: c.y + 4.5 }))).toBe(false)
    }
    for (const c of checkPoints(SAMPLE.marker)) expect(dark(at(c))).toBe(true)
    expect(dark(at({ x: 3.5 * Math.SQRT1_2, y: 3.5 * Math.SQRT1_2 }))).toBe(true)
    // every pixel is filled: the photo shows more than this part of the table
    for (let p = 3; p < flat.data.length; p += 4 * 97) expect(flat.data[p]).toBe(255)
  })

  it('shows the top of the thick slate in its true place only when its thickness is allowed for', () => {
    const photo = samplePicture(800)
    const h = homographyFrom(markerCorners(SAMPLE.marker), sampleMarks(photo.width, photo.height))
    const cam = cameraFrom(h, photo.width, photo.height, SAMPLE.cameraHeight)!
    near(cam.foot, SAMPLE.foot, 1e-3)
    const perMm = 5
    const area = { x: 0, y: 0, width: 200, height: 140 }
    /** The middle of the pale chalk dot in a picture. */
    const dotIn = (toPhoto: Homography): Pt => {
      const flat = straighten(photo, toPhoto, area, perMm)
      let sx = 0
      let sy = 0
      let n = 0
      for (let j = 0; j < flat.height; j++) {
        for (let i = 0; i < flat.width; i++) {
          const o = (j * flat.width + i) * 4
          // chalk is the only thing lighter than the board
          if (flat.data[o] > 231 && flat.data[o + 2] > 222) {
            sx += (i + 0.5) / perMm
            sy += (j + 0.5) / perMm
            n++
          }
        }
      }
      expect(n).toBeGreaterThan(40)
      return { x: sx / n, y: sy / n }
    }
    const corrected = dotIn(liftedView(h, cam, SAMPLE.thick))
    near(corrected, SAMPLE.dot.at, 0.15)
    const plain = dotIn(h)
    const out = (Math.hypot(SAMPLE.dot.at.x - SAMPLE.foot.x, SAMPLE.dot.at.y - SAMPLE.foot.y) * SAMPLE.thick) / (SAMPLE.cameraHeight - SAMPLE.thick)
    expect(Math.hypot(plain.x - SAMPLE.dot.at.x, plain.y - SAMPLE.dot.at.y)).toBeCloseTo(out, 0)
    expect(out).toBeGreaterThan(0.9)
  })

  it('leaves clear what the photo does not show', () => {
    const photo = { data: new Uint8ClampedArray(4 * 4 * 4).fill(200), width: 4, height: 4 }
    const flat = straighten(photo, [1, 0, 0, 0, 1, 0, 0, 0, 1], { x: -2, y: -2, width: 8, height: 8 }, 1)
    const alpha = (i: number, j: number): number => flat.data[(j * flat.width + i) * 4 + 3]
    expect(alpha(0, 0)).toBe(0)
    expect(alpha(7, 7)).toBe(0)
    expect(alpha(2, 2)).toBe(200)
    expect(alpha(5, 5)).toBe(200)
    expect(alpha(6, 5)).toBe(0)
  })

  it('keeps a flat colour flat and a pixel in its place', () => {
    const data = new Uint8ClampedArray(6 * 5 * 4)
    for (let p = 0; p < data.length; p += 4) data.set([10, 20, 30, 255], p)
    data.set([250, 0, 0, 255], (2 * 6 + 3) * 4)
    const same = straighten({ data, width: 6, height: 5 }, [1, 0, 0, 0, 1, 0, 0, 0, 1], { x: 0, y: 0, width: 6, height: 5 }, 1)
    expect([...same.data]).toEqual([...data])
    // twice as fine: the bright pixel covers two by two, and fades into its neighbours
    const fine = straighten({ data, width: 6, height: 5 }, [1, 0, 0, 0, 1, 0, 0, 0, 1], { x: 0, y: 0, width: 6, height: 5 }, 2)
    expect([fine.width, fine.height]).toEqual([12, 10])
    expect(fine.data[(5 * 12 + 6) * 4]).toBeGreaterThan(120)
    expect(fine.data[(0 * 12 + 0) * 4]).toBe(10)
  })

  it('knows what part of the surface a photo shows', () => {
    const see = camera({ foot: { x: 100, y: 70 }, height: 400, aim: { x: 100, y: 70 }, roll: 0, focal: 3000, width: 4000, height2: 3000 })
    const h = homographyFrom(markerCorners(RECT), markerCorners(RECT).map((p) => see(p)))
    const around = { x: 0, y: 0, width: 200, height: 140 }
    const shown = shownArea(h, 4000, 3000, around, 1000)
    // 4000 pixels at 7.5 to the millimetre, centred on the middle of the marker
    expect(shown.x).toBeCloseTo(100 - 4000 / 7.5 / 2, 4)
    expect(shown.width).toBeCloseTo(4000 / 7.5, 4)
    expect(shown.height).toBeCloseTo(3000 / 7.5, 4)
    // never further than asked for, and never less than the marker
    const held = shownArea(h, 4000, 3000, around, 50)
    expect([held.x, held.y, held.width, held.height]).toEqual([-50, -50, 300, 240])
    // a photo that looks along the table to the horizon is held to the reach
    const low = camera({ foot: { x: 100, y: 900 }, height: 120, aim: { x: 100, y: 70 }, roll: 0, focal: 1500, width: 4000, height2: 3000 })
    const far = shownArea(homographyFrom(markerCorners(RECT), markerCorners(RECT).map((p) => low(p))), 4000, 3000, around, 300)
    expect(far.width).toBeLessThanOrEqual(800 + 1e-9)
    expect(far.height).toBeLessThanOrEqual(740 + 1e-9)
  })
})

describe('the marker', () => {
  it('has its corners clockwise from the first and a check point on every side', () => {
    expect(markerCorners(RECT)).toEqual([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 140 }, { x: 0, y: 140 }])
    expect(checkPoints(RECT)).toEqual([{ x: 100, y: 0 }, { x: 200, y: 70 }, { x: 100, y: 140 }, { x: 0, y: 70 }])
    expect(quadFault(markerCorners(RECT))).toBeNull()
  })

  it('is drawn as crosses with a ring for laser marks, and as its outline for a sheet', () => {
    const marks = markerGroup(RECT, scoreStyle())
    const box = contentBox(marks)
    expect([box.minX, box.minY, box.maxX, box.maxY]).toEqual([-MARK_ARM, -MARK_ARM, 200 + MARK_ARM, 140 + MARK_ARM])
    const path = marks.children[0]
    // two lines a cross, eight crosses, and the ring
    expect(path.type === 'path' && path.subpaths.length).toBe(17)
    expect(path.type === 'path' && path.subpaths.filter((s) => s.closed).length).toBe(1)
    expect(markerBounds(RECT)).toEqual({ x: -MARK_ARM, y: -MARK_ARM, width: 200 + 2 * MARK_ARM, height: 140 + 2 * MARK_ARM })

    const sheet: Marker = { kind: 'sheet', width: SHEETS.a4.width, height: SHEETS.a4.height }
    const drawn = contentBox(markerGroup(sheet, guideStyle()))
    expect([drawn.minX, drawn.minY, drawn.maxX, drawn.maxY]).toEqual([0, 0, 297, 210])
    expect(markerBounds(sheet)).toEqual({ x: 0, y: 0, width: 297, height: 210 })
  })

  it('can be drawn where its marks show in a picture, each cross still upright', () => {
    const moved = markerGroup(RECT, guideStyle(), (p) => ({ x: p.x * 0.9 + 5, y: p.y * 0.9 + 3 }))
    const box = contentBox(moved)
    expect(box.minX).toBeCloseTo(5 - MARK_ARM, 9)
    expect(box.maxX).toBeCloseTo(185 + MARK_ARM, 9)
    expect(box.maxY).toBeCloseTo(129 + MARK_ARM, 9)
  })

  it('makes a file of the marks with room around them', () => {
    const file = marksFile(RECT, scoreStyle())
    expect([file.widthMm, file.heightMm]).toEqual([200 + 2 * MARK_ARM + 2 * FILE_MARGIN, 140 + 2 * MARK_ARM + 2 * FILE_MARGIN])
    expect(file.origin).toEqual({ x: MARK_ARM + FILE_MARGIN, y: MARK_ARM + FILE_MARGIN })
    const box = contentBox(file.group)
    expect([box.minX, box.minY]).toEqual([FILE_MARGIN, FILE_MARGIN])
    expect([box.maxX, box.maxY]).toEqual([file.widthMm - FILE_MARGIN, file.heightMm - FILE_MARGIN])
  })
})

describe('artwork in its place', () => {
  const box = extendBox(emptyBox(), rectPath(10, 20, 40, 10))

  it('is sized by its width, turned about its middle and put where its middle goes', () => {
    const m = artworkMatrix(box, { x: 100, y: 70, width: 80, turn: 0 })
    near(applyMatrix(m, { x: 30, y: 25 }), { x: 100, y: 70 }, 1e-12)
    near(applyMatrix(m, { x: 10, y: 20 }), { x: 60, y: 60 }, 1e-12)
    // a quarter turn clockwise as seen: its top left goes to the top right
    const turned = placedCorners(box, { x: 100, y: 70, width: 80, turn: 90 })
    near(turned[0], { x: 110, y: 30 }, 1e-9)
    near(turned[1], { x: 110, y: 110 }, 1e-9)
    expect(placedBounds(box, { x: 100, y: 70, width: 80, turn: 90 }).width).toBeCloseTo(20, 9)
    expect(placedBounds(box, { x: 100, y: 70, width: 80, turn: 90 }).height).toBeCloseTo(80, 9)
  })

  it('knows a point on the artwork from one beside it, turned or not', () => {
    const p = { x: 100, y: 70, width: 80, turn: 0 }
    expect(onArtwork(box, p, { x: 135, y: 78 })).toBe(true)
    expect(onArtwork(box, p, { x: 135, y: 82 })).toBe(false)
    const turned = { ...p, turn: 90 }
    expect(onArtwork(box, turned, { x: 135, y: 78 })).toBe(false)
    expect(onArtwork(box, turned, { x: 108, y: 105 })).toBe(true)
    expect(onArtwork(box, { ...p, turn: 30 }, { x: 130, y: 88 })).toBe(true)
    expect(onArtwork(box, { ...p, turn: 30 }, { x: 130, y: 60 })).toBe(false)
  })

  it('says how far it reaches past the marker', () => {
    expect(pastMarker(RECT, box, { x: 100, y: 70, width: 80, turn: 0 })).toBe(0)
    expect(pastMarker(RECT, box, { x: 30, y: 70, width: 80, turn: 0 })).toBeCloseTo(10, 9)
    expect(pastMarker(RECT, box, { x: 100, y: 136, width: 80, turn: 0 })).toBeCloseTo(6, 9)
  })

  it('goes into a file with the marker as a guide, on the same page as the marks when it lies between them', () => {
    const p = { x: 100, y: 70, width: 80, turn: 0 }
    const placed: FlatGroup = { type: 'group', children: [{ type: 'path', subpaths: rectPath(60, 60, 80, 20), style: engraveStyle() }] }
    const file = placedFile(RECT, placed, placedBounds(box, p), guideStyle())
    const marks = marksFile(RECT, scoreStyle())
    expect(file.sameAsMarks).toBe(true)
    expect([file.widthMm, file.heightMm]).toEqual([marks.widthMm, marks.heightMm])
    expect(file.origin).toEqual(marks.origin)
    // the guide lies exactly where the scored marks do
    const guide = file.group.children[0]
    expect(guide.type === 'group' && guide.id).toBe('guide')
    expect(contentBox(guide)).toEqual(contentBox(marks.group))
    const artwork = contentBox(file.group.children[1])
    expect([artwork.minX, artwork.minY, artwork.maxX, artwork.maxY]).toEqual([60 + file.origin.x, 60 + file.origin.y, 140 + file.origin.x, 80 + file.origin.y])
  })

  it('makes the page larger for artwork beside the marker, and says the pages differ', () => {
    const sheet: Marker = { kind: 'sheet', width: 85.6, height: 53.98 }
    const placed: FlatGroup = { type: 'group', children: [{ type: 'path', subpaths: rectPath(150, -30, 80, 20), style: engraveStyle() }] }
    const file = placedFile(sheet, placed, { x: 150, y: -30, width: 80, height: 20 }, guideStyle())
    expect(file.sameAsMarks).toBe(false)
    expect(file.widthMm).toBeCloseTo(230 + 2 * FILE_MARGIN, 9)
    expect(file.heightMm).toBeCloseTo(53.98 + 30 + 2 * FILE_MARGIN, 9)
    expect(file.origin).toEqual({ x: FILE_MARGIN, y: FILE_MARGIN + 30 })
    const guide = contentBox(file.group.children[0])
    expect([guide.minX, guide.minY]).toEqual([FILE_MARGIN, FILE_MARGIN + 30])
  })

  it('can be shown in one colour', () => {
    const mixed: FlatGroup = {
      type: 'group',
      children: [
        { type: 'path', subpaths: rectPath(0, 0, 5, 5), style: engraveStyle() },
        { type: 'path', subpaths: rectPath(0, 0, 5, 5), style: scoreStyle() },
        { type: 'image', href: 'data:,', matrix: [1, 0, 0, 1, 0, 0], opacity: 1 }
      ]
    }
    const shown = tinted(mixed, '#e8e4dc', 0.8)
    const [fill, line, picture] = shown.children
    expect(fill.type === 'path' && [fill.style.fill, fill.style.stroke, fill.style.opacity]).toEqual(['#e8e4dc', null, 0.8])
    expect(line.type === 'path' && [line.style.fill, line.style.stroke]).toEqual([null, '#e8e4dc'])
    expect(picture.type === 'image' && picture.opacity).toBe(0.8)
  })
})

describe('the sample photo', () => {
  it('is made by a camera that the photo itself gives away', () => {
    const marks = sampleMarks(1600, 1200)
    expect(quadFault(marks)).toBeNull()
    const h = homographyFrom(markerCorners(SAMPLE.marker), marks)
    const cam = cameraFrom(h, 1600, 1200, SAMPLE.cameraHeight)!
    near(cam.foot, SAMPLE.foot, 1e-4)
    expect(cam.focal).toBeCloseTo(SAMPLE.focal, 3)
    // the whole marker and the slate are in the picture
    for (const p of [...markerCorners(SAMPLE.marker), ...SAMPLE.slate]) {
      const q = sampleProject(p, 0, 1600, 1200)
      expect(q.x > 40 && q.x < 1560 && q.y > 40 && q.y < 1160).toBe(true)
    }
  })
})
