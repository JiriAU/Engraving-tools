/**
 * The stars as seen from a place at a moment: positions for the year 2000
 * moved on by precession to the date, turned to the horizon of the place,
 * and flattened onto a circle with the zenith in the middle and the horizon
 * round the edge. North is at the top and east on the left, as the sky looks
 * when you lie on your back with your head to the north.
 *
 * Left out, as too small to see on a chart: nutation and aberration (under
 * a third of a minute of arc), the stars' own motion (a few minutes of arc a
 * century for the fastest bright ones) and refraction, which lifts stars at
 * the horizon by half a degree.
 */

import data from './sky.json'
import { J2000 } from './time'

const RAD = Math.PI / 180

export interface Catalogue {
  /** right ascension and declination in degrees for the year 2000, and magnitude: three numbers a star, brightest first */
  stars: number[]
  /** proper names by place in the list */
  names: Record<string, string>
  /** constellation, and places in the list: a line runs from each to the next */
  lines: [string, number[]][]
}

export const CATALOGUE = data as unknown as Catalogue

/** How many stars of the catalogue are no fainter than the magnitude. */
export function starsTo(catalogue: Catalogue, magnitude: number): number {
  // the list runs brightest first, so they are the first so many
  let lo = 0
  let hi = catalogue.stars.length / 3
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (catalogue.stars[mid * 3 + 2] <= magnitude) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Turns positions for the year 2000 into positions for a date. (Meeus, formula 21.4.) */
export function precession(jd: number): (ra: number, dec: number) => [number, number] {
  const t = (jd - J2000) / 36525
  const zeta = ((2306.2181 + (0.30188 + 0.017998 * t) * t) * t * RAD) / 3600
  const z = ((2306.2181 + (1.09468 + 0.018203 * t) * t) * t * RAD) / 3600
  const theta = ((2004.3109 - (0.42665 + 0.041833 * t) * t) * t * RAD) / 3600
  const ct = Math.cos(theta)
  const st = Math.sin(theta)
  return (ra, dec) => {
    const d = dec * RAD
    const a = ra * RAD + zeta
    const A = Math.cos(d) * Math.sin(a)
    const B = ct * Math.cos(d) * Math.cos(a) - st * Math.sin(d)
    const C = st * Math.cos(d) * Math.cos(a) + ct * Math.sin(d)
    return [(Math.atan2(A, B) + z) / RAD, Math.asin(Math.max(-1, Math.min(1, C))) / RAD]
  }
}

export interface Horizontal {
  /** height above the horizon, degrees */
  alt: number
  /** from north through east, degrees */
  az: number
}

/** A star's place in the sky of a place, from its position for the date and the sidereal time there. */
export function horizontal(ra: number, dec: number, sidereal: number, latitude: number): Horizontal {
  const h = (sidereal - ra) * RAD
  const d = dec * RAD
  const phi = latitude * RAD
  const up = Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(h)
  const north = Math.sin(d) * Math.cos(phi) - Math.cos(d) * Math.cos(h) * Math.sin(phi)
  const east = -Math.cos(d) * Math.sin(h)
  const az = Math.atan2(east, north) / RAD
  return { alt: Math.asin(Math.max(-1, Math.min(1, up))) / RAD, az: az < 0 ? az + 360 : az }
}

export type Projection = 'stereographic' | 'equidistant'

/** The farthest below the horizon a point is still flattened; beyond it, it is put at this depth in its direction. */
const DEEPEST = 170

/**
 * Where a point of the sky falls on a chart of the radius, the zenith at 0,0
 * and the horizon on the circle; y runs down. Stereographic keeps the shapes
 * of the constellations; equidistant keeps heights evenly spaced.
 */
export function project(p: Horizontal, radius: number, projection: Projection): { x: number; y: number } {
  const z = Math.min(90 - p.alt, DEEPEST)
  const r = projection === 'stereographic' ? radius * Math.tan((z * RAD) / 2) : (radius * z) / 90
  return { x: -r * Math.sin(p.az * RAD), y: -r * Math.cos(p.az * RAD) }
}

/** The 88 constellations by their short names. */
export const CONSTELLATIONS: Record<string, string> = {
  And: 'Andromeda', Ant: 'Antlia', Aps: 'Apus', Aqr: 'Aquarius', Aql: 'Aquila', Ara: 'Ara', Ari: 'Aries', Aur: 'Auriga',
  Boo: 'Boötes', Cae: 'Caelum', Cam: 'Camelopardalis', Cnc: 'Cancer', CVn: 'Canes Venatici', CMa: 'Canis Major', CMi: 'Canis Minor',
  Cap: 'Capricornus', Car: 'Carina', Cas: 'Cassiopeia', Cen: 'Centaurus', Cep: 'Cepheus', Cet: 'Cetus', Cha: 'Chamaeleon',
  Cir: 'Circinus', Col: 'Columba', Com: 'Coma Berenices', CrA: 'Corona Australis', CrB: 'Corona Borealis', Crv: 'Corvus',
  Crt: 'Crater', Cru: 'Crux', Cyg: 'Cygnus', Del: 'Delphinus', Dor: 'Dorado', Dra: 'Draco', Equ: 'Equuleus', Eri: 'Eridanus',
  For: 'Fornax', Gem: 'Gemini', Gru: 'Grus', Her: 'Hercules', Hor: 'Horologium', Hya: 'Hydra', Hyi: 'Hydrus', Ind: 'Indus',
  Lac: 'Lacerta', Leo: 'Leo', LMi: 'Leo Minor', Lep: 'Lepus', Lib: 'Libra', Lup: 'Lupus', Lyn: 'Lynx', Lyr: 'Lyra',
  Men: 'Mensa', Mic: 'Microscopium', Mon: 'Monoceros', Mus: 'Musca', Nor: 'Norma', Oct: 'Octans', Oph: 'Ophiuchus',
  Ori: 'Orion', Pav: 'Pavo', Peg: 'Pegasus', Per: 'Perseus', Phe: 'Phoenix', Pic: 'Pictor', Psc: 'Pisces',
  PsA: 'Piscis Austrinus', Pup: 'Puppis', Pyx: 'Pyxis', Ret: 'Reticulum', Sge: 'Sagitta', Sgr: 'Sagittarius', Sco: 'Scorpius',
  Scl: 'Sculptor', Sct: 'Scutum', Ser: 'Serpens', Sex: 'Sextans', Tau: 'Taurus', Tel: 'Telescopium', Tri: 'Triangulum',
  TrA: 'Triangulum Australe', Tuc: 'Tucana', UMa: 'Ursa Major', UMi: 'Ursa Minor', Vel: 'Vela', Vir: 'Virgo', Vol: 'Volans',
  Vul: 'Vulpecula'
}
