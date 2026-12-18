// Publishes the version that `npm run dist` built, as a GitHub Release. Installed copies of the
// app find new versions there and update themselves from it.
//
//   npm run release               publish
//   npm run release -- --dry-run  only say what would be published, or why not
//   node scripts/release.mjs --stamp   (run by `npm run dist`) note which commit dist/ was built from
//
// It refuses unless the files in dist/ were built from exactly the commit that is on GitHub, and
// it lists every reason at once. The release is made as a draft, checked, and only then published:
// until that last step no installed copy can see it.
//
// This script never builds, and must never start electron-builder: inside an npm script named
// "release" electron-builder uploads by itself.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = pkg.version
const { owner, repo: repoName } = pkg.build.publish
const repo = `${owner}/${repoName}`
const tag = `v${version}`
const stampPath = join(dist, 'build-info.json')

const installer = `Engraving-Tools-Setup-${version}.exe`
const files = [installer, `${installer}.blockmap`, 'latest.yml', `Engraving-Tools-${version}-portable.exe`]

/** Run a program and give back what it printed, or null when it failed. */
function run(program, args) {
  try {
    return execFileSync(program, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    return null
  }
}
const git = (...args) => run('git', args)
const gh = (...args) => run('gh', args)

/** The notes for one version: what stands under its `## <version>` heading in CHANGELOG.md. */
export function notesFor(changelog, wanted) {
  const lines = changelog.split(/\r?\n/)
  const start = lines.findIndex((l) => new RegExp(`^##\\s+v?${wanted.replaceAll('.', '\\.')}(\\s|$)`).test(l))
  if (start < 0) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => /^##\s/.test(l))
  return (end < 0 ? rest : rest.slice(0, end)).join('\n').trim()
}

/** 1 when a is the newer version, -1 when b is, 0 when they are the same. */
export function compareVersions(a, b) {
  const pa = a.replace(/^v/, '').split(/[.-]/).map(Number)
  const pb = b.replace(/^v/, '').split(/[.-]/).map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d !== 0) return d > 0 ? 1 : -1
  }
  return 0
}

function stamp() {
  if (!existsSync(dist)) throw new Error('There is no dist folder to stamp. Run npm run dist.')
  const info = { version, commit: git('rev-parse', 'HEAD'), clean: git('status', '--porcelain') === '', at: new Date().toISOString() }
  writeFileSync(stampPath, `${JSON.stringify(info, null, 2)}\n`)
  console.log(`dist/ is version ${version}, built from ${info.commit?.slice(0, 7)}${info.clean ? '' : ' with changes that are not committed'}.`)
}

/** Everything that stands in the way of publishing, as sentences. Empty when nothing does. */
function reasons() {
  const why = []
  const head = git('rev-parse', 'HEAD')

  if (gh('auth', 'status') === null) why.push('The GitHub command line tool (gh) is missing or not signed in.')
  if (git('status', '--porcelain') !== '') why.push('There are changes that are not committed.')
  git('fetch', 'origin', 'main', '--quiet')
  if (head === null || git('rev-parse', 'origin/main') !== head) why.push('This commit is not what main on GitHub holds. Merge and push first.')

  let built = null
  try {
    built = JSON.parse(readFileSync(stampPath, 'utf8'))
  } catch {
    why.push('dist/ has no build note. Run npm run dist.')
  }
  if (built) {
    if (built.version !== version) why.push(`dist/ holds version ${built.version}, but package.json says ${version}. Run npm run dist.`)
    if (built.commit !== head) why.push('dist/ was built from another commit. Run npm run dist.')
    if (built.clean !== true) why.push('dist/ was built while there were changes that were not committed. Run npm run dist.')
  }

  const missing = files.filter((f) => !existsSync(join(dist, f)))
  for (const f of missing) why.push(`dist/${f} is missing.`)
  if (missing.length === 0) {
    const yml = readFileSync(join(dist, 'latest.yml'), 'utf8')
    const field = (name) => new RegExp(`^${name}:\\s*'?([^'\\r\\n]+)'?\\s*$`, 'm').exec(yml)?.[1]
    const size = Number(/^\s+size:\s*(\d+)\s*$/m.exec(yml)?.[1])
    const sha = createHash('sha512').update(readFileSync(join(dist, installer))).digest('base64')
    if (field('version') !== version) why.push(`dist/latest.yml describes version ${field('version')}, not ${version}.`)
    if (field('path') !== installer) why.push(`dist/latest.yml names ${field('path')}, not ${installer}.`)
    if (size !== statSync(join(dist, installer)).size || field('sha512') !== sha) {
      why.push('dist/latest.yml does not match the installer beside it. Run npm run dist.')
    }
  }

  const changelog = existsSync(join(root, 'CHANGELOG.md')) ? readFileSync(join(root, 'CHANGELOG.md'), 'utf8') : ''
  if (!notesFor(changelog, version)) why.push(`CHANGELOG.md has no notes under "## ${version}".`)

  if (gh('repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility') !== 'PUBLIC') {
    why.push(`The repository ${repo} is not public, so installed copies could not download from it.`)
  }
  if (gh('release', 'view', tag, '-R', repo, '--json', 'tagName') !== null) why.push(`Version ${version} is already released.`)
  if (git('ls-remote', '--tags', 'origin', tag)) why.push(`The tag ${tag} already exists on GitHub.`)
  const latest = gh('api', `repos/${repo}/releases/latest`, '--jq', '.tag_name')
  if (latest && compareVersions(version, latest) <= 0) why.push(`Version ${version} is not newer than the last release, ${latest}.`)

  return why
}

function publish(dryRun) {
  const why = reasons()
  if (why.length > 0) {
    console.log(`Version ${version} cannot be released yet:`)
    for (const w of why) console.log(`  - ${w}`)
    process.exitCode = 1
    return
  }
  const notes = notesFor(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), version)
  const head = git('rev-parse', 'HEAD')
  console.log(`Version ${version}, from commit ${head.slice(0, 7)}, to ${repo}:`)
  for (const f of files) console.log(`  ${f}  (${(statSync(join(dist, f)).size / 1048576).toFixed(1)} MB)`)
  console.log(`\nNotes:\n${notes}\n`)
  if (dryRun) {
    console.log('Dry run: nothing was published.')
    return
  }

  const notesFile = join(mkdtempSync(join(tmpdir(), 'engraving-tools-release-')), 'notes.md')
  writeFileSync(notesFile, notes)
  const paths = files.map((f) => join(dist, f))
  // a draft has no tag yet and no installed copy can see it
  execFileSync('gh', ['release', 'create', tag, '-R', repo, '--target', head, '--draft', '--title', `Engraving Tools ${version}`, '--notes-file', notesFile, ...paths], {
    cwd: root,
    stdio: 'inherit'
  })
  const uploaded = JSON.parse(gh('release', 'view', tag, '-R', repo, '--json', 'assets') ?? '{"assets":[]}').assets
  const wrong = files.filter((f) => uploaded.find((a) => a.name === f)?.size !== statSync(join(dist, f)).size)
  if (wrong.length > 0) {
    console.log(`The upload is not complete (${wrong.join(', ')}). The release was left as a draft: delete it on GitHub and try again.`)
    process.exitCode = 1
    return
  }
  execFileSync('gh', ['release', 'edit', tag, '-R', repo, '--draft=false', '--latest'], { cwd: root, stdio: 'inherit' })
  const now = gh('api', `repos/${repo}/releases/latest`, '--jq', '.tag_name')
  if (now !== tag) {
    console.log(`Published, but GitHub names ${now} as the latest release, not ${tag}. Check the Releases page.`)
    process.exitCode = 1
    return
  }
  git('fetch', 'origin', '--tags', '--quiet')
  console.log(`Released: https://github.com/${repo}/releases/tag/${tag}`)
}

// only when run as a script, so the two helpers above can be tested
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--stamp')) stamp()
  else publish(process.argv.includes('--dry-run'))
}
