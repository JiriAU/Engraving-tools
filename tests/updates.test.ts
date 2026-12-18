import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import {
  RELEASES_PAGE,
  type UpdateOffer,
  type UpdateState,
  type UpdateStatus,
  classifyUpdateError,
  mayCheck,
  notesFromHtml,
  reduceUpdate,
  releaseNotes,
  sizeText,
  updateLabel,
  updateSummary
} from '../src/shared/updates'

const offer: UpdateOffer = { version: '0.6.0', date: '2026-12-20T10:00:00Z', size: 121_000_000, notes: [] }
const idle: UpdateState = { kind: 'idle' }

function run(start: UpdateState, ...events: Parameters<typeof reduceUpdate>[1][]): UpdateState {
  return events.reduce((s, e) => reduceUpdate(s, e, 1000), start)
}

describe('update states', () => {
  it('goes from a check to a download to ready to installing', () => {
    expect(run(idle, { type: 'check' })).toEqual({ kind: 'checking' })
    expect(run(idle, { type: 'check' }, { type: 'found', offer })).toEqual({ kind: 'available', offer })
    const downloading = run(idle, { type: 'check' }, { type: 'found', offer }, { type: 'download' })
    expect(downloading).toEqual({ kind: 'downloading', offer, percent: null })
    const ready = run(downloading, { type: 'progress', percent: 41.6 }, { type: 'downloaded' })
    expect(ready).toEqual({ kind: 'ready', offer })
    expect(run(ready, { type: 'install' })).toEqual({ kind: 'installing', offer })
  })

  it('says the running version is the newest when nothing newer exists', () => {
    expect(run(idle, { type: 'check' }, { type: 'none' })).toEqual({ kind: 'current', checkedAt: 1000 })
  })

  it('keeps the offer when a download fails or is cancelled, so trying again is one click', () => {
    const downloading: UpdateState = { kind: 'downloading', offer, percent: 30 }
    expect(run(downloading, { type: 'download-failed', problem: 'offline' })).toEqual({ kind: 'available', offer, failed: 'offline' })
    expect(run(downloading, { type: 'download-cancelled' })).toEqual({ kind: 'available', offer })
    expect(run({ kind: 'installing', offer }, { type: 'install-failed' })).toEqual({ kind: 'available', offer, failed: 'install' })
  })

  it('rounds progress, keeps it between 0 and 100 and never lets it go backwards', () => {
    const at = (s: UpdateState): number | null => (s.kind === 'downloading' ? s.percent : -1)
    const start: UpdateState = { kind: 'downloading', offer, percent: null }
    expect(at(run(start, { type: 'progress', percent: 12.4 }))).toBe(12)
    expect(at(run(start, { type: 'progress', percent: 250 }))).toBe(100)
    expect(at(run(start, { type: 'progress', percent: 60 }, { type: 'progress', percent: 20 }))).toBe(60)
    expect(at(run(start, { type: 'progress', percent: Number.NaN }))).toBe(null)
  })

  it('ignores events that do not fit the state', () => {
    expect(run(idle, { type: 'download' })).toEqual(idle)
    expect(run(idle, { type: 'install' })).toEqual(idle)
    expect(run(idle, { type: 'found', offer })).toEqual(idle)
    const ready: UpdateState = { kind: 'ready', offer }
    // a downloaded update is not thrown away by another check
    expect(run(ready, { type: 'check' })).toEqual(ready)
    expect(run({ kind: 'downloading', offer, percent: 5 }, { type: 'check' })).toEqual({ kind: 'downloading', offer, percent: 5 })
  })

  it('allows a check only when nothing is under way', () => {
    expect(mayCheck(idle)).toBe(true)
    expect(mayCheck({ kind: 'current', checkedAt: 1 })).toBe(true)
    expect(mayCheck({ kind: 'error', problem: 'offline' })).toBe(true)
    expect(mayCheck({ kind: 'available', offer })).toBe(true)
    expect(mayCheck({ kind: 'checking' })).toBe(false)
    expect(mayCheck({ kind: 'downloading', offer, percent: null })).toBe(false)
    expect(mayCheck({ kind: 'ready', offer })).toBe(false)
    expect(mayCheck({ kind: 'installing', offer })).toBe(false)
  })
})

describe('release notes', () => {
  it('turns the HTML GitHub sends into plain lines', () => {
    const html = '<h2>What is new</h2>\n<ul>\n<li>Names in <strong>bulk</strong></li>\n<li>Faster &amp; smaller exports</li>\n</ul>\n<p>Thanks for using the app.</p>'
    expect(notesFromHtml(html)).toEqual([
      { kind: 'heading', text: 'What is new' },
      { kind: 'item', text: 'Names in bulk' },
      { kind: 'item', text: 'Faster & smaller exports' },
      { kind: 'text', text: 'Thanks for using the app.' }
    ])
  })

  it('keeps no markup, scripts or links from the network', () => {
    const html = '<p onclick="x()">Hello <a href="https://example.com/x">there</a><script>alert(1)</script><img src=x onerror=y></p><style>p{}</style>'
    const lines = notesFromHtml(html)
    expect(lines).toEqual([{ kind: 'text', text: 'Hello there' }])
    expect(JSON.stringify(lines)).not.toMatch(/[<>]|alert|example\.com/)
  })

  it('reads plain text and Markdown too', () => {
    expect(notesFromHtml('## 0.6.0\n\n- First thing\n* Second **bold** thing\nA closing line')).toEqual([
      { kind: 'heading', text: '0.6.0' },
      { kind: 'item', text: 'First thing' },
      { kind: 'item', text: 'Second bold thing' },
      { kind: 'text', text: 'A closing line' }
    ])
  })

  it('decodes character codes and shortens very long lines', () => {
    expect(notesFromHtml('<p>5&nbsp;&#215;&nbsp;3 &#x2014; done &quot;now&quot;</p>')).toEqual([{ kind: 'text', text: '5 × 3 — done "now"' }])
    const long = notesFromHtml(`<p>${'word '.repeat(200)}</p>`)[0].text
    expect(long.length).toBeLessThanOrEqual(300)
    expect(long.endsWith('…')).toBe(true)
  })

  it('limits how many lines are kept', () => {
    const html = Array.from({ length: 100 }, (_, i) => `<li>Item ${i}</li>`).join('')
    expect(notesFromHtml(`<ul>${html}</ul>`)).toHaveLength(40)
  })

  it('gives each skipped version its own heading', () => {
    const lines = releaseNotes([
      { version: '0.7.0', note: '<h2>0.7.0</h2><ul><li>Photo prep</li></ul>' },
      { version: '0.6.0', note: '<ul><li>Names in bulk</li></ul>' }
    ])
    expect(lines).toEqual([
      { kind: 'heading', text: 'Version 0.7.0' },
      { kind: 'item', text: 'Photo prep' },
      { kind: 'heading', text: 'Version 0.6.0' },
      { kind: 'item', text: 'Names in bulk' }
    ])
  })

  it('copes with one version, one text, or nothing', () => {
    expect(releaseNotes([{ version: '0.6.0', note: '<p>Small fixes.</p>' }])).toEqual([{ kind: 'text', text: 'Small fixes.' }])
    expect(releaseNotes('<p>Small fixes.</p>')).toEqual([{ kind: 'text', text: 'Small fixes.' }])
    expect(releaseNotes(null)).toEqual([])
    expect(releaseNotes(undefined)).toEqual([])
    expect(releaseNotes([{ version: '0.6.0', note: null }, 'junk', null])).toEqual([])
  })
})

describe('what an updater error means', () => {
  const err = (code: string, message = ''): Error => Object.assign(new Error(message), { code })

  it('does not treat an empty download site as a problem', () => {
    // what the updater throws when the repository has no release yet
    expect(classifyUpdateError(err('ERR_XML_MISSED_ELEMENT', 'No published versions on GitHub'))).toBe('nothing-published')
    expect(classifyUpdateError(err('ERR_UPDATER_NO_PUBLISHED_VERSIONS', 'No published versions on GitHub'))).toBe('nothing-published')
    expect(classifyUpdateError(err('ERR_UPDATER_LATEST_VERSION_NOT_FOUND', 'Unable to find latest version on GitHub'))).toBe('nothing-published')
  })

  it('recognises a missing internet connection', () => {
    expect(classifyUpdateError(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe('offline')
    expect(classifyUpdateError(new Error('net::ERR_NAME_NOT_RESOLVED'))).toBe('offline')
    expect(classifyUpdateError(err('ENOTFOUND', 'getaddrinfo ENOTFOUND github.com'))).toBe('offline')
  })

  it('recognises a site that does not answer', () => {
    expect(classifyUpdateError(Object.assign(new Error('404'), { statusCode: 404 }))).toBe('unreachable')
    expect(classifyUpdateError(new Error('net::ERR_CONNECTION_RESET'))).toBe('unreachable')
    expect(classifyUpdateError(err('ERR_UPDATER_CHANNEL_FILE_NOT_FOUND', 'Cannot find latest.yml'))).toBe('unreachable')
  })

  it('calls everything else a failure', () => {
    expect(classifyUpdateError(new Error('sha512 checksum mismatch'))).toBe('failed')
    expect(classifyUpdateError(undefined)).toBe('failed')
    expect(classifyUpdateError('boom')).toBe('failed')
  })
})

describe('update texts', () => {
  const status = (state: UpdateState, mode: UpdateStatus['mode'] = 'installed'): UpdateStatus => ({
    version: '0.5.0',
    mode,
    state,
    asksPermission: false,
    outcome: null
  })

  it('labels the top bar marker only when there is something to do', () => {
    expect(updateLabel(null)).toBe(null)
    expect(updateLabel(status(idle))).toBe(null)
    expect(updateLabel(status({ kind: 'checking' }))).toBe(null)
    expect(updateLabel(status({ kind: 'current', checkedAt: 1 }))).toBe(null)
    expect(updateLabel(status({ kind: 'error', problem: 'offline' }))).toBe(null)
    expect(updateLabel(status({ kind: 'available', offer }))).toBe('Update available')
    expect(updateLabel(status({ kind: 'downloading', offer, percent: null }))).toBe('Downloading…')
    expect(updateLabel(status({ kind: 'downloading', offer, percent: 42 }))).toBe('Downloading… 42%')
    expect(updateLabel(status({ kind: 'ready', offer }))).toBe('Restart to update')
  })

  it('sums up where things stand', () => {
    expect(updateSummary(status({ kind: 'current', checkedAt: 1 }))).toBe('You have the newest version.')
    expect(updateSummary(status({ kind: 'available', offer }))).toBe('Version 0.6.0 is available.')
    expect(updateSummary(status(idle, 'dev'))).toMatch(/started from the source code/)
    expect(updateSummary(status({ kind: 'error', problem: 'offline' }))).toMatch(/no internet connection/)
    expect(updateSummary(status(idle, 'browser'))).toBe('')
  })

  it('writes sizes in megabytes', () => {
    expect(sizeText(121_821_673)).toBe('116 MB')
    expect(sizeText(3_500_000)).toBe('3.3 MB')
    expect(sizeText(null)).toBe(null)
    expect(sizeText(0)).toBe(null)
  })
})

describe('where updates come from', () => {
  it('points the download page at the repository the installers are published to', () => {
    const { provider, owner, repo } = pkg.build.publish
    expect(provider).toBe('github')
    expect(RELEASES_PAGE).toBe(`https://github.com/${owner}/${repo}/releases/latest`)
  })
})
