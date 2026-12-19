/**
 * Involute spur gears and racks that mesh, and a plate that holds a train of
 * gears on dowels at the right distances.
 *
 * Sizes are in millimetres, y upward. A gear is described by its module m
 * (the pitch diameter over the number of teeth), its number of teeth z and
 * the pressure angle. Its pitch radius is m z / 2; teeth reach m beyond it
 * and the spaces 1.25 m inside it. Gears that mesh share the module, and their
 * centres are m (z1 + z2) / 2 apart.
 *
 * The flank of a tooth is the involute of the base circle (radius r cos α):
 * at radius R it lies at the angle inv(φ) = tan φ − φ, φ = acos(r_base / R),
 * from where it leaves the base circle. Below the base circle the flank runs
 * straight in to the root. Backlash is made by thinning each tooth by half of
 * it along the pitch circle, so that two gears that mesh have all of it
 * between them.
 */

import { type Region, type Ring, circle, grow, regionArea, regionBounds, strokeRegion, subtract, unite } from '../shape/region'
import type { Piece } from '../crate/sheets'

export interface GearSpec {
  teeth: number
}

export interface GearOptions {
  module: number
  /** in degrees */
  pressure: number
  /** play between the teeth of two gears that mesh, along the pitch circle */
  backlash: number
  /** the gears of the train, meshing one after the other in a row */
  gears: GearSpec[]
  /** the hole in each gear, for a dowel or a bearing */
  hole: number
  rack: { teeth: number; height: number } | null
  /** a plate with holes for the dowels at the gears' centres; 0 for none */
  plateHole: number
}

export interface MadeGear {
  teeth: number
  pitch: number
  outside: number
  root: number
  base: number
  /** y upward, centred on the gear, a tooth pointing along +x */
  face: Region
  /** its centre in the train */
  x: number
}

export interface MadeRack {
  teeth: number
  length: number
  height: number
  /** y upward, the pitch line at y = 0, the first tooth centred on x = pitch / 2 */
  face: Region
}

export interface Gears {
  module: number
  gears: MadeGear[]
  /** the centre distances between each gear and the next */
  distances: number[]
  rack: MadeRack | null
  plate: Region | null
  /** how many times the last gear turns for each turn of the first */
  ratio: number
  warnings: string[]
}

/** Points along each flank, and along each arc. */
const FLANK_STEPS = 14
/** The least material round a hole, and round the plate's holes. */
const LEAST = 4
/** The plate's rim round each hole. */
const PLATE_RIM = 8

const inv = (phi: number): number => Math.tan(phi) - phi
const mm = (v: number): string => String(+v.toFixed(1))

function arc(r: number, from: number, to: number, steps: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps
    out.push({ x: r * Math.cos(a), y: r * Math.sin(a) })
  }
  return out
}

/** The outline of a gear: z teeth, centred on 0,0, the first tooth pointing along +x. */
export function gearRing(module: number, teeth: number, pressureDeg: number, backlash: number): Ring {
  const z = Math.round(teeth)
  const alpha = (pressureDeg * Math.PI) / 180
  const r = (module * z) / 2
  const rb = r * Math.cos(alpha)
  const ra = r + module
  const rf = Math.max(0.1, r - 1.25 * module)
  // half the tooth's angle at the pitch circle, thinned by half the backlash
  const half = (Math.PI * module) / 2 / 2 / r - backlash / 2 / 2 / r
  // the flank's angle from the tooth's middle, at a radius
  const flank = (R: number): number => half + inv(alpha) - inv(Math.acos(Math.min(1, rb / R)))
  const start = Math.max(rb, rf)
  const radii: number[] = []
  for (let i = 0; i <= FLANK_STEPS; i++) radii.push(start + ((ra - start) * i) / FLANK_STEPS)
  // the tip can be narrower than nothing for a gear with few teeth: stop the flanks where they meet
  const tip = Math.max(0, flank(ra))
  const ring: Ring = []
  const pitchAngle = (2 * Math.PI) / z
  for (let k = 0; k < z; k++) {
    const c = k * pitchAngle
    // the root between the last tooth and this one, then this tooth's lower flank, tip and upper flank
    const low = c - flank(start)
    const prevHigh = c - pitchAngle + flank(start)
    if (rf < rb) ring.push(...arc(rf, prevHigh, low, 4).slice(1))
    else ring.push(...arc(rf, prevHigh, low, 4).slice(1, -1))
    for (const R of radii) {
      const a = c - Math.max(0, flank(R))
      ring.push({ x: R * Math.cos(a), y: R * Math.sin(a) })
    }
    if (tip > 0) ring.push(...arc(ra, c - tip, c + tip, 3).slice(1, -1))
    for (const R of [...radii].reverse()) {
      const a = c + Math.max(0, flank(R))
      ring.push({ x: R * Math.cos(a), y: R * Math.sin(a) })
    }
    if (rf < rb) ring.push({ x: rf * Math.cos(c + flank(start)), y: rf * Math.sin(c + flank(start)) })
  }
  return ring
}

/** A rack: `teeth` teeth along x, the pitch line at y = 0, `height` of solid below the roots. */
export function rackRing(module: number, teeth: number, pressureDeg: number, backlash: number, height: number): Ring {
  const alpha = (pressureDeg * Math.PI) / 180
  const p = Math.PI * module
  const s = p / 2 - backlash / 2
  const add = module
  const ded = 1.25 * module
  const lean = Math.tan(alpha)
  const n = Math.max(1, Math.round(teeth))
  const ring: Ring = [
    { x: 0, y: -ded - height },
    { x: n * p, y: -ded - height }
  ]
  // along the top from right to left, a tooth centred on (j + 1/2) p
  for (let j = n - 1; j >= 0; j--) {
    const c = (j + 0.5) * p
    const atRoot = s / 2 + ded * lean
    const atTip = Math.max(0, s / 2 - add * lean)
    if (j === n - 1) ring.push({ x: n * p, y: -ded })
    ring.push({ x: c + atRoot, y: -ded })
    ring.push({ x: c + atTip, y: add })
    if (atTip > 0) ring.push({ x: c - atTip, y: add })
    ring.push({ x: c - atRoot, y: -ded })
  }
  ring.push({ x: 0, y: -ded })
  return ring
}

export function makeGears(o: GearOptions): Gears {
  const m = o.module
  if (!(m > 0)) throw new Error('The gears need a module, the size of their teeth.')
  if (!(o.pressure >= 14 && o.pressure <= 30)) throw new Error('The pressure angle has to be between 14 and 30 degrees: 20 is usual.')
  if (o.gears.length < 1) throw new Error('Add a gear.')
  if (!(o.backlash >= 0)) throw new Error('The backlash cannot be less than nothing.')
  if (o.backlash > (Math.PI * m) / 4) throw new Error('So much backlash leaves the teeth too thin.')
  const warnings: string[] = []
  const gears: MadeGear[] = []
  const distances: number[] = []
  let x = 0
  o.gears.forEach((g, i) => {
    const z = Math.round(g.teeth)
    if (!(z >= 6 && z <= 200)) throw new Error(`Gear ${i + 1} needs from 6 to 200 teeth.`)
    const r = (m * z) / 2
    const root = r - 1.25 * m
    if (o.hole > 0 && o.hole / 2 + LEAST > root) throw new Error(`The hole in gear ${i + 1} leaves less than ${LEAST} mm of material under the teeth. Use a smaller hole, more teeth or a larger module.`)
    if (i > 0) {
      const d = (m * (gears[i - 1].teeth + z)) / 2
      distances.push(d)
      x += d
    }
    let face: Region = [gearRing(m, z, o.pressure, o.backlash)]
    if (o.hole > 0) face = subtract(face, [circle(0, 0, o.hole / 2)])
    gears.push({ teeth: z, pitch: 2 * r, outside: 2 * (r + m), root: 2 * root, base: 2 * r * Math.cos((o.pressure * Math.PI) / 180), face, x })
  })
  const fewest = Math.min(...gears.map((g) => g.teeth))
  // fewer teeth than 2 / sin²α are cut away at the root by the gear they mesh with
  const undercut = Math.ceil(2 / Math.sin((o.pressure * Math.PI) / 180) ** 2)
  if (fewest < undercut) warnings.push(`A gear with fewer than ${undercut} teeth at ${o.pressure}° may catch on the one it meshes with. Use more teeth, or a pressure angle of 25°.`)
  if (m < 1.5) warnings.push(`Teeth this small (module ${mm(m)}) come out rough in wood: a module of 2 or more cuts cleanly.`)
  if (o.backlash < 0.1) warnings.push('With almost no backlash, wood gears bind: 0.2 mm or more turns freely.')

  let rack: MadeRack | null = null
  if (o.rack) {
    const n = Math.round(o.rack.teeth)
    if (!(n >= 2 && n <= 200)) throw new Error('A rack needs from 2 to 200 teeth.')
    if (!(o.rack.height >= LEAST)) throw new Error(`A rack needs at least ${LEAST} mm of solid under its teeth.`)
    rack = { teeth: n, length: n * Math.PI * m, height: o.rack.height + 2.25 * m, face: [rackRing(m, n, o.pressure, o.backlash, o.rack.height)] }
  }

  let plate: Region | null = null
  if (o.plateHole > 0 && gears.length > 1) {
    const w = 2 * (o.plateHole / 2 + PLATE_RIM)
    const bar = strokeRegion(
      gears.map((g) => ({ x: g.x, y: 0 })),
      false,
      w,
      true
    )
    plate = subtract(unite(bar), gears.map((g) => circle(g.x, 0, o.plateHole / 2)))
  } else if (o.plateHole > 0) {
    plate = subtract([circle(0, 0, o.plateHole / 2 + PLATE_RIM)], [circle(0, 0, o.plateHole / 2)])
  }
  const ratio = gears[gears.length - 1].teeth / gears[0].teeth
  return { module: m, gears, distances, rack, plate, ratio, warnings }
}

/**
 * Where each gear is turned to so that they mesh, the first turned `turn` radians. A tooth of a
 * gear turned by φ points at φ. Returns the turn of each gear, and how far the rack has moved.
 */
export function meshTurns(g: Gears, turn: number): { turns: number[]; rack: number } {
  const turns: number[] = [turn]
  // the share of a tooth step by which gear k's tooth is off the direction to the next gear (along +x)
  const phase = (k: number, toward: number): number => {
    const f = ((toward - turns[k]) * g.gears[k].teeth) / (2 * Math.PI)
    return f - Math.floor(f)
  }
  for (let k = 0; k + 1 < g.gears.length; k++) {
    const f = 0.5 - phase(k, 0)
    turns.push(Math.PI - (f * 2 * Math.PI) / g.gears[k + 1].teeth)
  }
  // the rack lies under the first gear: under one of its teeth there is a space in the rack
  const p = Math.PI * g.module
  const f1 = phase(0, -Math.PI / 2)
  const shift = p * (0.5 - f1) - p / 2
  return { turns, rack: shift }
}

/** Every part to cut, grown for the kerf as the crate maker's sheets take them. */
export function gearPieces(g: Gears, kerf: number): Piece[] {
  const out: Piece[] = []
  const add = (name: string, face: Region): void => {
    const grown = grow(face, kerf / 2)
    const b = regionBounds(grown) ?? { x: 0, y: 0, width: 0, height: 0 }
    out.push({ name, outline: grown.map((ring) => ring.map((p) => ({ x: p.x - b.x, y: b.y + b.height - p.y }))), width: b.width, height: b.height, area: regionArea(face) })
  }
  g.gears.forEach((gear, i) => add(`Gear ${i + 1}, ${gear.teeth} teeth`, gear.face))
  if (g.rack) add('Rack', g.rack.face)
  if (g.plate) add('Plate', g.plate)
  return out
}
