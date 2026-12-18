// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { type CutOutlineOptions, PAGE_MARGIN, cutFile, cutOutline, cutPreview, openings, placeArtwork, thinParts } from '../src/renderer/src/core/shape/cutOutline'
import { regionArea, regionOf, regionOfArtwork, unite, withoutHoles } from '../src/renderer/src/core/shape/region'
import { flattenSvg } from '../src/renderer/src/core/svg/flatten'
import { CUT_COLOR, normalizeColor, usesColor } from '../src/renderer/src/core/svg/laser'
import { parseSvg } from '../src/renderer/src/core/svg/parse'
import { serializeSvg } from '../src/renderer/src/core/svg/serialize'
import { translate } from '../src/renderer/src/core/svg/transform'
import { rectPath } from '../src/renderer/src/core/svg/shapes'

const BASE: CutOutlineOptions = { distance: 2, smooth: 0, holes: 'fill', hanger: { kind: 'none' }, minWidth: 2 }
const square = regionOf(rectPath(0, 0, 20, 20))
const frame = regionOf([...rectPath(0, 0, 30, 30), ...rectPath(5, 5, 20, 20)], 'evenodd')

describe('cut outline', () => {
  it('runs a set distance around the artwork', () => {
    const out = cutOutline(square, BASE)
    expect(out.bounds).toMatchObject({ x: -2, y: -2, width: 24, height: 24 })
    expect(out.cut).toHaveLength(1)
    expect(out.warnings).toEqual([])
    expect(out.hole).toBeNull()
  })

  it('keeps or fills the openings inside', () => {
    const kept = cutOutline(frame, { ...BASE, holes: 'keep' })
    expect(openings(kept.cut)).toHaveLength(1)
    // the 20 mm opening shrinks by the distance on every side
    expect(regionArea(kept.cut)).toBeLessThan(regionArea(withoutHoles(kept.cut)) - 200)
    const filled = cutOutline(frame, BASE)
    expect(openings(filled.cut)).toHaveLength(0)
  })

  it('says when the line makes separate pieces, and smoothing joins them', () => {
    const two = unite(regionOf(rectPath(0, 0, 10, 10)), regionOf(rectPath(16, 0, 10, 10)))
    const apart = cutOutline(two, BASE)
    expect(apart.warnings.join(' ')).toMatch(/2 separate pieces/)
    const joined = cutOutline(two, { ...BASE, smooth: 2 })
    expect(withoutHoles(joined.cut)).toHaveLength(1)
    expect(joined.warnings.join(' ')).not.toMatch(/separate/)
  })

  it('adds a tab at the top that is part of the outline, with its hole clear of the artwork', () => {
    const out = cutOutline(square, { ...BASE, hanger: { kind: 'tab', diameter: 4, rim: 2, angle: 0 } })
    expect(withoutHoles(out.cut)).toHaveLength(1)
    expect(openings(out.cut)).toHaveLength(1)
    // the old top edge is at y = -2; the hole sits just above it and the tab reaches 2 mm further
    expect(out.hole).toMatchObject({ x: 10 })
    expect(out.hole?.y).toBeCloseTo(-4, 2)
    expect(out.bounds.y).toBeCloseTo(-8, 1)
    expect(out.warnings).toEqual([])
  })

  it('turns the tab to where it is asked for', () => {
    const right = cutOutline(square, { ...BASE, hanger: { kind: 'tab', diameter: 4, rim: 2, angle: 90 } })
    expect(right.hole?.x).toBeCloseTo(24, 2)
    expect(right.hole?.y).toBeCloseTo(10, 2)
    expect(right.bounds.x + right.bounds.width).toBeCloseTo(28, 1)
  })

  it('puts a plain hole inside the outline and warns when it hits the artwork', () => {
    const tight = cutOutline(square, { ...BASE, hanger: { kind: 'hole', diameter: 4, rim: 2, angle: 0 } })
    expect(openings(tight.cut)).toHaveLength(1)
    expect(tight.warnings.join(' ')).toMatch(/runs into the artwork/)
    // with 8 mm around the artwork there is room for a 4 mm hole and its 2 mm rim
    const roomy = cutOutline(square, { ...BASE, distance: 8, hanger: { kind: 'hole', diameter: 4, rim: 2, angle: 0 } })
    expect(roomy.warnings).toEqual([])
    expect(roomy.hole?.y).toBeCloseTo(-4, 2)
  })

  it('warns about a rim too thin to hold', () => {
    const out = cutOutline(square, { ...BASE, hanger: { kind: 'tab', diameter: 4, rim: 1, angle: 0 } })
    expect(out.warnings.join(' ')).toMatch(/tears out/)
  })

  it('marks parts too thin to survive, and leaves sturdy pieces alone', () => {
    // two blocks joined by a 1 mm bridge
    const dumbbell = unite(regionOf(rectPath(0, 0, 10, 10)), regionOf(rectPath(20, 0, 10, 10)), regionOf(rectPath(9, 4.5, 12, 1)))
    const thin = thinParts(dumbbell, 2)
    expect(withoutHoles(thin)).toHaveLength(1)
    expect(regionArea(thin)).toBeGreaterThan(8)
    expect(thinParts(square, 2)).toEqual([])
    const out = cutOutline(dumbbell, { ...BASE, distance: 0.2, minWidth: 2 })
    expect(out.warnings.join(' ')).toMatch(/narrower than 2 mm/)
    expect(cutOutline(dumbbell, { ...BASE, distance: 0.2, minWidth: 1 }).thin).toEqual([])
  })

  it('refuses empty artwork and a hole of no size', () => {
    expect(() => cutOutline([], BASE)).toThrow(/nothing in the artwork/)
    expect(() => cutOutline(square, { ...BASE, hanger: { kind: 'hole', diameter: 0, rim: 2, angle: 0 } })).toThrow(/size of the hanging hole/)
  })

  it('rounds the notches where a tab meets the outline when smoothing is on', () => {
    const sharp = cutOutline(square, { ...BASE, hanger: { kind: 'tab', diameter: 4, rim: 2, angle: 0 } })
    const soft = cutOutline(square, { ...BASE, smooth: 1, hanger: { kind: 'tab', diameter: 4, rim: 2, angle: 0 } })
    expect(regionArea(soft.cut)).toBeGreaterThan(regionArea(sharp.cut))
    expect(soft.bounds.y).toBeCloseTo(sharp.bounds.y, 1)
    expect(withoutHoles(soft.cut)).toHaveLength(1)
  })
})

const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" width="2in" height="2in" viewBox="0 0 200 200">
  <path fill="#222" d="M60 40h80v60h-80z"/>
  <circle cx="100" cy="120" r="20" fill="none" stroke="red" stroke-width="4"/>
</svg>`

describe('cut outline file', () => {
  const doc = flattenSvg(parseSvg(DRAWING))

  it('brings artwork in at the size the file gives it, with its corner at zero', () => {
    const placed = placeArtwork(doc, null)
    // 200 units are 2 inches, so the 80-unit-wide drawing is 0.8 inch
    expect(placed?.width).toBeCloseTo(20.32, 6)
    expect(placed?.fileWidth).toBeCloseTo(20.32, 6)
    // from the top of the rectangle to the bottom of the circle's centre line: 40 to 140 units
    expect(placed?.height).toBeCloseTo(25.4, 6)
    const region = regionOfArtwork(placed!.group)
    // the stroke sticks out half its width (2 units = 0.508 mm) below the drawn size
    const ys = region.flat().map((p) => p.y)
    expect(Math.min(...ys)).toBeCloseTo(0, 3)
    expect(Math.max(...ys)).toBeCloseTo(25.4 + 0.508, 2)
  })

  it('resizes artwork to a width, strokes and all', () => {
    const placed = placeArtwork(doc, 40)
    expect(placed?.width).toBeCloseTo(40, 9)
    expect(placed?.height).toBeCloseTo(50, 9)
    expect(placed?.fileWidth).toBeCloseTo(20.32, 6)
  })

  it('has nothing to place when nothing is drawn', () => {
    expect(placeArtwork(flattenSvg(parseSvg('<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm"/>')), null)).toBeNull()
  })

  it('saves the artwork as it was with the cut line in red on top', () => {
    const placed = placeArtwork(doc, null)!
    const outline = cutOutline(regionOfArtwork(placed.group), { ...BASE, smooth: 1, hanger: { kind: 'tab', diameter: 4, rim: 2, angle: 0 } })
    const file = cutFile(placed.group, outline)
    expect(file.page.width).toBeCloseTo(outline.bounds.width + 2 * PAGE_MARGIN, 9)
    const svg = serializeSvg(file.group, { widthMm: file.page.width, heightMm: file.page.height, toCanvas: translate(-file.page.x, -file.page.y), dpi: 96 })
    expect(svg).toContain('fill="#222"')
    expect(svg).toContain(`stroke="${CUT_COLOR}"`)
    // the cut line is curves, not thousands of tiny lines
    const cut = /<g id="cut"[^>]*>\s*<path[^>]* d="([^"]+)"/.exec(svg)?.[1] ?? ''
    expect(cut).toContain('C')
    expect(cut.split(/[LC]/).length).toBeLessThan(80)
    // two closed lines: the outside, and the hanging hole
    expect(cut.split('Z').length - 1).toBe(2)
    // the preview is the same drawing; nothing is too thin here
    expect(cutPreview(file.group, outline)).toBe(file.group)
  })

  it('marks thin parts in the preview only', () => {
    const dumbbell = unite(regionOf(rectPath(0, 0, 10, 10)), regionOf(rectPath(20, 0, 10, 10)), regionOf(rectPath(9, 4.5, 12, 1)))
    const outline = cutOutline(dumbbell, { ...BASE, distance: 0.2 })
    const file = cutFile({ type: 'group', children: [] }, outline)
    expect(cutPreview(file.group, outline).children).toHaveLength(file.group.children.length + 1)
  })

  it('notices artwork drawn in the cut colour, however the colour is written', () => {
    expect(usesColor(doc.root, CUT_COLOR)).toBe(true)
    expect(usesColor(doc.root, '#0000ff')).toBe(false)
    expect(normalizeColor('#F00')).toBe('#ff0000')
    expect(normalizeColor('rgb(255, 0, 0)')).toBe('#ff0000')
    expect(normalizeColor('RED')).toBe('#ff0000')
    expect(normalizeColor('#123456')).toBe('#123456')
  })
})
