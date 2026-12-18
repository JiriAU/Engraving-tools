// Makes the star map's data file from two published catalogues. Run with:
//   node scripts/make-star-data.mjs hygdata_v40.csv.gz ConstellationLines.csv
//
// - Stars: the HYG database v4.0 by David Nash (astronexus), CC BY-SA 4.0,
//   https://github.com/astronexus/HYG-Database (hyg/CURRENT/hygdata_v40.csv.gz).
//   Every star of magnitude 6.5 or brighter is kept, with its position for the
//   year 2000, its magnitude and its proper name. As data adapted from HYG, the
//   file written here is under CC BY-SA 4.0 as well.
// - Constellation lines: ConstellationLines by Marc van der Sluys, CC BY 4.0,
//   https://github.com/MarcvdSluys/ConstellationLines (ConstellationLines.csv),
//   doi:10.5281/zenodo.10401591. They name stars by their number in the Bright
//   Star Catalogue (HR). A few of them are the fainter half of a double star that
//   HYG lists under the brighter half's number only; those are taken as the
//   brighter half, which is a few seconds of arc away.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const LIMIT = 6.5
/** HR numbers in the lines that HYG has under the other half of the double star */
const ALIAS = { 596: 595, 888: 887, 898: 897, 1190: 1189, 3206: 3207, 4058: 4057, 5506: 5505 }

const [hygPath, linesPath] = process.argv.slice(2)
if (!hygPath || !linesPath) {
  console.error('usage: node scripts/make-star-data.mjs hygdata_v40.csv.gz ConstellationLines.csv')
  process.exit(1)
}

/** One line of CSV, with quoted fields. */
function fields(line) {
  const out = []
  let at = 0
  while (at <= line.length) {
    if (line[at] === '"') {
      const end = line.indexOf('"', at + 1)
      out.push(line.slice(at + 1, end))
      at = end + 2
    } else {
      const end = line.indexOf(',', at)
      out.push(line.slice(at, end < 0 ? line.length : end))
      at = end < 0 ? line.length + 1 : end + 1
    }
  }
  return out
}

const text = gunzipSync(readFileSync(hygPath)).toString('utf8').split(/\r?\n/).filter(Boolean)
const head = fields(text[0])
const col = (name) => head.indexOf(name)
const [ID, HR, PROPER, RA, DEC, MAG] = ['id', 'hr', 'proper', 'ra', 'dec', 'mag'].map(col)
const all = text.slice(1).map(fields).filter((f) => f[ID] !== '0')

const lines = []
let last = ''
for (const row of readFileSync(linesPath, 'utf8').split(/\r?\n/).slice(1)) {
  const f = row.split(',').map((s) => s.trim())
  if (f.length < 3) continue
  // a line without a name goes on with the constellation before it
  const con = f[0] || last
  last = con
  const n = Number(f[1])
  lines.push([con, f.slice(2, 2 + n).map((s) => ALIAS[Number(s)] ?? Number(s))])
}
const needed = new Set(lines.flatMap(([, hrs]) => hrs))

const byHr = new Map(all.filter((f) => f[HR]).map((f) => [Number(f[HR]), f]))
for (const hr of needed) if (!byHr.has(hr)) throw new Error(`HR ${hr} is not in the star file`)
const kept = all.filter((f) => Number(f[MAG]) <= LIMIT || needed.has(Number(f[HR])))
kept.sort((a, b) => Number(a[MAG]) - Number(b[MAG]))
const index = new Map(kept.map((f, i) => [f, i]))

const stars = []
const names = {}
kept.forEach((f, i) => {
  stars.push(+(Number(f[RA]) * 15).toFixed(4), +Number(f[DEC]).toFixed(4), +Number(f[MAG]).toFixed(2))
  if (f[PROPER]) names[i] = f[PROPER]
})
const data = {
  about:
    'Stars of magnitude 6.5 or brighter, adapted from the HYG database v4.0 by David Nash (astronexus.com), CC BY-SA 4.0: this file is under CC BY-SA 4.0 too. ' +
    'Constellation lines from ConstellationLines by Marc van der Sluys, CC BY 4.0, doi:10.5281/zenodo.10401591. ' +
    'stars: right ascension and declination in degrees for the year 2000, and magnitude, three numbers a star, brightest first. ' +
    'names: proper names by place in the list. lines: constellation, then places in the list, a line drawn from each to the next.',
  stars,
  names,
  lines: lines.map(([con, hrs]) => [con, hrs.map((hr) => index.get(byHr.get(hr)))])
}
const out = join(dirname(fileURLToPath(import.meta.url)), '../src/renderer/src/core/starmap/sky.json')
writeFileSync(out, JSON.stringify(data))
console.log(`${kept.length} stars, ${Object.keys(names).length} names, ${lines.length} lines -> ${out}`)
