// Writes THIRD-PARTY-NOTICES.txt: the licence of every library that goes into the app, as their
// authors ask, plus the star data. The installed app carries the file next to LICENSE.txt.
//
// Which libraries: every package the source code imports (they are bundled into the app), every
// runtime dependency in package.json (packed into the app as they are), and everything those depend
// on, as package-lock.json resolves it. Electron is left out: the build puts its own licences next
// to the app (LICENSE.electron.txt, LICENSES.chromium.html).
//
//   node scripts/make-notices.mjs           write the file
//   node scripts/make-notices.mjs --check   only say whether the file is current (npm run dist does this)

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const target = join(root, 'THIRD-PARTY-NOTICES.txt')
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

/** The package a bare import names: `three/examples/x.js` is `three`, `@a/b/c` is `@a/b`. */
function packageOf(specifier) {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx|mts|js|mjs)$/.test(name) ? [path] : []
  })
}

const imported = new Set()
for (const file of sourceFiles(join(root, 'src'))) {
  const text = readFileSync(file, 'utf8')
  const specifiers = [
    // import … from 'x', export … from 'x', and the closing line of an import over several lines
    ...text.matchAll(/^\s*(?:import|export|\})[^'"\n]*?\bfrom\s*['"]([^'"]+)['"]/gm),
    // import 'x'
    ...text.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm),
    // import('x')
    ...text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)
  ].map((m) => m[1])
  for (const s of specifiers) {
    if (s.startsWith('node:') || !/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(\/|$)/i.test(s)) continue
    imported.add(packageOf(s))
  }
  // JSX compiles to calls into react/jsx-runtime
  if (file.endsWith('.tsx')) imported.add('react')
}
imported.delete('electron')
const roots = [...new Set([...imported, ...Object.keys(pkg.dependencies ?? {})])]

/** Where package-lock puts `name` as seen from the package at `from` (Node's own lookup, upward). */
function resolve(from, name) {
  let base = from
  for (;;) {
    const at = base ? `${base}/node_modules/${name}` : `node_modules/${name}`
    if (lock[at]) return at
    if (!base) return null
    const cut = base.lastIndexOf('/node_modules/')
    base = cut === -1 ? '' : base.slice(0, cut)
  }
}

const found = new Map()
const missing = []
const queue = roots.map((name) => ['', name])
while (queue.length) {
  const [from, name] = queue.shift()
  const at = resolve(from, name)
  if (!at) {
    if (!from) missing.push(name)
    continue
  }
  if (found.has(at)) continue
  found.set(at, lock[at])
  const deps = { ...lock[at].dependencies, ...lock[at].optionalDependencies }
  for (const dep of Object.keys(deps)) queue.push([at, dep])
}
if (missing.length) {
  console.error(`Not installed, so its licence cannot be read: ${missing.join(', ')}. Run npm install.`)
  process.exit(1)
}

const LICENCE_FILE = /^(licen[cs]e|copying|notice)([.\-_].*)?$/i
const RULE = '-'.repeat(78)
const licenceText = (name) => readFileSync(join(root, 'scripts', 'licence-texts', `${name}.txt`), 'utf8').replace(/\r\n?/g, '\n').trim()

/** What a package carries besides its own licence, found by reading its files. */
const ALSO = {
  brotli: () =>
    `Its decoder (the dec folder) is a port of Google's Brotli and keeps Google's notice:\n` +
    `Copyright 2013 Google Inc. All Rights Reserved. Licensed under the Apache License, Version 2.0:\n\n${licenceText('Apache-2.0')}`
}

const sections = [...found.keys()]
  .map((at) => {
    const dir = join(root, ...at.split('/'))
    const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const files = readdirSync(dir)
      .filter((f) => LICENCE_FILE.test(f) && statSync(join(dir, f)).isFile())
      .sort()
    const licence = typeof meta.license === 'string' ? meta.license : (meta.licenses ?? []).map((l) => l.type).join(' OR ') || 'not stated'
    const home = meta.homepage ?? (typeof meta.repository === 'string' ? meta.repository : meta.repository?.url) ?? ''
    const texts = files.map((f) => readFileSync(join(dir, f), 'utf8').replace(/\r\n?/g, '\n').trim())
    if (!texts.length) {
      const author = (typeof meta.author === 'string' ? meta.author : meta.author?.name)?.replace(/\s*[<(].*$/, '')
      if (licence === 'MIT' && author) {
        // the standard MIT text, with the package's author as the holder
        texts.push(
          `The package has no licence file of its own; its package.json names the MIT licence and ${author} as its author.\n\n` +
            licenceText('MIT').replace('Copyright (c) [year] [fullname]', `Copyright (c) ${author}`)
        )
      } else {
        texts.push(`The package has no licence file of its own. Its package.json gives the licence as ${licence}${author ? ` and the author as ${author}` : ''}.`)
      }
    }
    if (ALSO[meta.name]) texts.push(ALSO[meta.name]())
    return { name: meta.name, version: meta.version, licence, home: home.replace(/^git\+/, ''), texts, at }
  })
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version, undefined, { numeric: true }))

const header = `Third-party notices for Engraving Tools

Engraving Tools is free software under the GNU General Public License, version 3
(LICENSE.txt). It is built on the libraries and data below, each listed with its
licence as its authors ask. Electron's own licences are in LICENSE.electron.txt
and LICENSES.chromium.html, next to the app.

This file is made by scripts/make-notices.mjs. Do not edit it by hand.

${RULE}
Star data, used by the Star map

Stars: the HYG database v4.0 by David Nash (astronexus.com), CC BY-SA 4.0,
https://github.com/astronexus/HYG-Database
Licence: https://creativecommons.org/licenses/by-sa/4.0/
The star list in the app (src/renderer/src/core/starmap/sky.json) is adapted
from it and is under CC BY-SA 4.0 as well.

Constellation lines: ConstellationLines by Marc van der Sluys, CC BY 4.0,
doi:10.5281/zenodo.10401591
Licence: https://creativecommons.org/licenses/by/4.0/

${RULE}
Libraries: ${sections.length}

${sections.map((s) => `${s.name} ${s.version} (${s.licence})`).join('\n')}
`

const body = sections
  .map((s) => [RULE, `${s.name} ${s.version}`, `Licence: ${s.licence}`, ...(s.home ? [s.home] : []), '', s.texts.join('\n\n')].join('\n'))
  .join('\n\n')

const text = `${header}\n${body}\n`

if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readFileSync(target, 'utf8').replace(/\r\n?/g, '\n') : ''
  if (current !== text) {
    console.error(`${relative(root, target)} does not match the libraries installed. Run: node scripts/make-notices.mjs`)
    process.exit(1)
  }
  console.log(`${relative(root, target)} is current (${sections.length} libraries).`)
} else {
  writeFileSync(target, text)
  console.log(`Wrote ${relative(root, target)}: ${sections.length} libraries.`)
}
