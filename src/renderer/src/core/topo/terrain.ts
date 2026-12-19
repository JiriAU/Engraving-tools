/**
 * Elevations for a topographic map, from Terrain Tiles on AWS: square tiles
 * of the Web Mercator map, 256 pixels across, each pixel's height in metres
 * coded in its colour (terrarium: height = red * 256 + green + blue / 256 -
 * 32768). The heights are gathered from several sources (SRTM, GMTED,
 * national surveys and others), each with its own credit: TERRAIN_CREDIT.
 */

export const TERRAIN_CREDIT =
  'Elevations: Terrain Tiles on AWS (Mapzen/Tilezen), from SRTM, GMTED2010 and ETOPO1 (data courtesy of the U.S. Geological Survey and NOAA), with national surveys where available (such as © Commonwealth of Australia (Geoscience Australia), Copernicus EU-DEM, © Kartverket, LINZ, Environment Agency)'

export const TILE = 256
/** Terrain tiles go no finer than this. */
export const MAX_ZOOM = 15

export interface LatLon {
  lat: number
  lon: number
}

/** Where a point lies on the whole map at a zoom, in pixels. */
export function worldPixel(p: LatLon, z: number): { x: number; y: number } {
  const n = TILE * 2 ** z
  const lat = Math.max(-85.05112878, Math.min(85.05112878, p.lat))
  const s = Math.sin((lat * Math.PI) / 180)
  return { x: ((p.lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n }
}

/** Metres on the ground one pixel covers at a zoom and latitude. */
export function metresPerPixel(lat: number, z: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z
}

export interface TilePlan {
  z: number
  tiles: { x: number; y: number }[]
}

/**
 * The tiles that cover the area `across` by `down` metres round the centre,
 * at the zoom that gives about `pixels` pixels across it (no more than 16 tiles).
 */
export function planTiles(centre: LatLon, across: number, down: number, pixels = 400): TilePlan {
  let z = Math.round(Math.log2((156543.03392 * Math.cos((centre.lat * Math.PI) / 180) * pixels) / across))
  z = Math.max(1, Math.min(MAX_ZOOM, z))
  for (;;) {
    const c = worldPixel(centre, z)
    const mpp = metresPerPixel(centre.lat, z)
    const hx = across / 2 / mpp
    const hy = down / 2 / mpp
    const x0 = Math.floor((c.x - hx) / TILE)
    const x1 = Math.floor((c.x + hx) / TILE)
    const y0 = Math.max(0, Math.floor((c.y - hy) / TILE))
    const y1 = Math.min(2 ** z - 1, Math.floor((c.y + hy) / TILE))
    const tiles: { x: number; y: number }[] = []
    const n = 2 ** z
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.push({ x: ((x % n) + n) % n, y })
    if (tiles.length <= 16 || z <= 1) return { z, tiles }
    z--
  }
}

/** Heights in metres from a terrarium tile's pixels (RGBA, 256 x 256). */
export function decodeTerrarium(rgba: Uint8ClampedArray | Uint8Array): Float32Array {
  const out = new Float32Array(rgba.length / 4)
  for (let i = 0; i < out.length; i++) out[i] = rgba[4 * i] * 256 + rgba[4 * i + 1] + rgba[4 * i + 2] / 256 - 32768
  return out
}

/** The heights of an area: `nx` by `ny` points spread evenly over it, row 0 at the top (north). */
export interface ElevationGrid {
  nx: number
  ny: number
  values: Float32Array
  /** metres on the ground from the first point of a row to the last */
  across: number
  down: number
}

/**
 * Sample the tiles at points spread evenly over the area round the centre,
 * reading between pixels. `tiles` holds each tile's heights by "x/y"; a
 * missing tile gives NaN.
 */
export function sampleGrid(centre: LatLon, across: number, down: number, nx: number, ny: number, plan: TilePlan, tiles: Map<string, Float32Array>): ElevationGrid {
  const { z } = plan
  const c = worldPixel(centre, z)
  const mpp = metresPerPixel(centre.lat, z)
  const n = 2 ** z * TILE
  const pixel = (px: number, py: number): number => {
    const wx = ((Math.floor(px) % n) + n) % n
    const wy = Math.max(0, Math.min(n - 1, Math.floor(py)))
    const tile = tiles.get(`${Math.floor(wx / TILE)}/${Math.floor(wy / TILE)}`)
    return tile ? tile[(wy % TILE) * TILE + (wx % TILE)] : NaN
  }
  const values = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const px = c.x + ((i / (nx - 1) - 0.5) * across) / mpp - 0.5
      const py = c.y + ((j / (ny - 1) - 0.5) * down) / mpp - 0.5
      const fx = px - Math.floor(px)
      const fy = py - Math.floor(py)
      const a = pixel(px, py)
      const b = pixel(px + 1, py)
      const d = pixel(px, py + 1)
      const e = pixel(px + 1, py + 1)
      values[j * nx + i] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy
    }
  }
  return { nx, ny, values, across, down }
}
