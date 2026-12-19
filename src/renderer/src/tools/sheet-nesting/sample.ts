import type { Pt } from '../../core/bezier/cubic'
import { type Region, evenOddRegion } from '../../core/shape/region'
import { regionToCurves } from '../../core/shape/fitCurves'
import { cutStyle, engraveStyle } from '../../core/svg/laser'
import type { FlatGroup } from '../../core/svg/types'

function circle(cx: number, cy: number, r: number, reverse = false): Pt[] {
  const pts = Array.from({ length: 48 }, (_, i) => ({ x: cx + r * Math.cos((i / 48) * 2 * Math.PI), y: cy + r * Math.sin((i / 48) * 2 * Math.PI) }))
  return reverse ? pts.reverse() : pts
}

function part(name: string, rings: Region, engrave: Region = []): { name: string; outline: Region; art: FlatGroup } {
  const outline = evenOddRegion(rings)
  const children: FlatGroup['children'] = [{ type: 'path', subpaths: regionToCurves(outline), style: cutStyle() }]
  if (engrave.length) children.unshift({ type: 'path', subpaths: regionToCurves(engrave), style: engraveStyle() })
  return { name, outline, art: { type: 'group', children } }
}

/** A few parts to try the tool with: an L bracket, a ring, a tag with a dot engraved, a triangle. */
export function sampleParts(): { name: string; outline: Region; art: FlatGroup }[] {
  return [
    part('bracket', [
      [
        { x: 0, y: 0 },
        { x: 120, y: 0 },
        { x: 120, y: 35 },
        { x: 35, y: 35 },
        { x: 35, y: 120 },
        { x: 0, y: 120 }
      ]
    ]),
    part('ring', [circle(45, 45, 45), circle(45, 45, 30, true)]),
    part(
      'tag',
      [
        [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 70, y: 12.5 },
          { x: 60, y: 25 },
          { x: 0, y: 25 }
        ],
        circle(60, 12.5, 3, true)
      ],
      [circle(18, 12.5, 6)]
    ),
    part('triangle', [
      [
        { x: 0, y: 70 },
        { x: 40, y: 0 },
        { x: 80, y: 70 }
      ]
    ])
  ]
}
