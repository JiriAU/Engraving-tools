/**
 * App updates: what the window and the desktop shell say to each other about them,
 * and the parts that need no window and no network, so they can be tested alone.
 */

/** Where the installers are published. Must match `build.publish` in package.json. */
export const RELEASES_PAGE = 'https://github.com/JiriAU/engraving-tools/releases/latest'

/**
 * The kind of copy that is running, as far as updating goes.
 * - installed: put in place by the installer; can update itself
 * - portable: the single exe; can look for a new version but not replace itself
 * - dev: started from the source code
 * - browser: the page hosted without the desktop shell
 * - broken: an installed copy whose updater cannot be used
 */
export type UpdateMode = 'installed' | 'portable' | 'dev' | 'browser' | 'broken'

/** Why a check or a download did not work. */
export type UpdateProblem = 'offline' | 'unreachable' | 'failed'

/** One line of the notes that come with a version. */
export interface NoteLine {
  kind: 'heading' | 'item' | 'text'
  text: string
}

/** A newer version that can be had. */
export interface UpdateOffer {
  version: string
  /** when it was published, as an ISO date, if known */
  date: string | null
  /** size of the download in bytes, if known */
  size: number | null
  notes: NoteLine[]
}

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  /** nothing newer exists */
  | { kind: 'current'; checkedAt: number }
  /** `failed` says why the last try to download or install it did not work */
  | { kind: 'available'; offer: UpdateOffer; failed?: UpdateProblem | 'install' }
  /** percent is null until the first progress arrives */
  | { kind: 'downloading'; offer: UpdateOffer; percent: number | null }
  /** downloaded; it goes in when the user restarts */
  | { kind: 'ready'; offer: UpdateOffer }
  | { kind: 'installing'; offer: UpdateOffer }
  | { kind: 'error'; problem: UpdateProblem }

/** How the last restart-to-update went, said once at the next start. */
export type UpdateOutcome = { kind: 'updated'; version: string } | { kind: 'missed'; version: string }

export interface UpdateStatus {
  /** the version that is running */
  version: string
  mode: UpdateMode
  state: UpdateState
  /** Windows will ask for permission when installing, because the app is installed for all users */
  asksPermission: boolean
  outcome: UpdateOutcome | null
}

export type UpdateEvent =
  | { type: 'check' }
  | { type: 'found'; offer: UpdateOffer }
  | { type: 'none' }
  | { type: 'check-failed'; problem: UpdateProblem }
  | { type: 'download' }
  | { type: 'progress'; percent: number }
  | { type: 'downloaded' }
  | { type: 'download-failed'; problem: UpdateProblem }
  | { type: 'download-cancelled' }
  | { type: 'install' }
  | { type: 'install-failed' }

/** True when looking for a new version may start now. */
export function mayCheck(state: UpdateState): boolean {
  return state.kind === 'idle' || state.kind === 'current' || state.kind === 'error' || state.kind === 'available'
}

/** The state after something happened. An event that does not fit the state changes nothing. */
export function reduceUpdate(state: UpdateState, event: UpdateEvent, now: number = Date.now()): UpdateState {
  switch (event.type) {
    case 'check':
      return mayCheck(state) ? { kind: 'checking' } : state
    case 'found':
      return state.kind === 'checking' ? { kind: 'available', offer: event.offer } : state
    case 'none':
      return state.kind === 'checking' ? { kind: 'current', checkedAt: now } : state
    case 'check-failed':
      return state.kind === 'checking' ? { kind: 'error', problem: event.problem } : state
    case 'download':
      return state.kind === 'available' ? { kind: 'downloading', offer: state.offer, percent: null } : state
    case 'progress': {
      if (state.kind !== 'downloading' || !Number.isFinite(event.percent)) return state
      const percent = Math.min(100, Math.max(0, Math.round(event.percent)))
      // a download never goes backwards on screen
      return { ...state, percent: Math.max(percent, state.percent ?? 0) }
    }
    case 'downloaded':
      return state.kind === 'downloading' ? { kind: 'ready', offer: state.offer } : state
    case 'download-failed':
      return state.kind === 'downloading' ? { kind: 'available', offer: state.offer, failed: event.problem } : state
    case 'download-cancelled':
      return state.kind === 'downloading' ? { kind: 'available', offer: state.offer } : state
    case 'install':
      return state.kind === 'ready' ? { kind: 'installing', offer: state.offer } : state
    case 'install-failed':
      return state.kind === 'installing' ? { kind: 'available', offer: state.offer, failed: 'install' } : state
  }
}

const MAX_NOTE_LINES = 40
const MAX_NOTE_CHARS = 300

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ''
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

function tidy(text: string): string {
  const clean = decodeEntities(text).replace(/\s+/g, ' ').trim()
  return clean.length > MAX_NOTE_CHARS ? `${clean.slice(0, MAX_NOTE_CHARS - 1).trimEnd()}…` : clean
}

/** Notes written as plain text or Markdown, line by line. */
function notesFromText(text: string): NoteLine[] {
  const lines: NoteLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    const item = /^[-*+•]\s+(.*)$/.exec(line)
    const body = tidy((heading?.[1] ?? item?.[1] ?? line).replace(/[*_`]{1,2}([^*_`]+)[*_`]{1,2}/g, '$1'))
    if (body) lines.push({ kind: heading ? 'heading' : item ? 'item' : 'text', text: body })
  }
  return lines
}

/**
 * Release notes as plain lines. GitHub hands the notes over as HTML; the page must never be
 * given HTML from the network, so only the words are kept, with what kind of line each was.
 */
export function notesFromHtml(html: string): NoteLine[] {
  if (!/<[a-z!/]/i.test(html)) return notesFromText(html).slice(0, MAX_NOTE_LINES)
  const source = html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
  const lines: NoteLine[] = []
  let kind: NoteLine['kind'] = 'text'
  let text = ''
  const flush = (): void => {
    const body = tidy(text)
    if (body) lines.push({ kind, text: body })
    text = ''
  }
  const tag = /<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi
  let at = 0
  for (let m = tag.exec(source); m; m = tag.exec(source)) {
    text += source.slice(at, m.index)
    at = m.index + m[0].length
    const closing = m[1] === '/'
    const name = m[2].toLowerCase()
    if (/^h[1-6]$/.test(name)) {
      flush()
      kind = closing ? 'text' : 'heading'
    } else if (name === 'li') {
      flush()
      kind = closing ? 'text' : 'item'
    } else if (name === 'br') {
      text += ' '
    } else if (['p', 'div', 'ul', 'ol', 'blockquote', 'pre', 'table', 'tr', 'hr'].includes(name)) {
      flush()
      // a paragraph inside a list item is still that item
      if (name !== 'p' && name !== 'div') kind = 'text'
    }
  }
  text += source.slice(at)
  flush()
  return lines.slice(0, MAX_NOTE_LINES)
}

/**
 * The notes of an update as the updater reports them: one text, or one per version when
 * several versions were skipped. Several versions each get their version as a heading.
 */
export function releaseNotes(notes: unknown): NoteLine[] {
  if (typeof notes === 'string') return notesFromHtml(notes)
  if (!Array.isArray(notes)) return []
  const parts = notes.filter(
    (n): n is { version: string; note: string | null } => !!n && typeof n === 'object' && typeof (n as { version?: unknown }).version === 'string'
  )
  const lines: NoteLine[] = []
  for (const part of parts) {
    const body = typeof part.note === 'string' ? notesFromHtml(part.note) : []
    if (parts.length > 1) lines.push({ kind: 'heading', text: `Version ${tidy(part.version)}` })
    // the notes of one version usually start with its own number as a heading: once is enough
    lines.push(...(parts.length > 1 ? body.filter((l) => !(l.kind === 'heading' && l.text.includes(part.version))) : body))
  }
  return lines.slice(0, MAX_NOTE_LINES)
}

/**
 * What an error from the updater means. "nothing-published" is not a problem: the download
 * site is there but holds no version yet, so the running one is the newest there is.
 */
export function classifyUpdateError(e: unknown): UpdateProblem | 'nothing-published' {
  const err = (e ?? {}) as { code?: unknown; message?: unknown; statusCode?: unknown }
  const code = typeof err.code === 'string' ? err.code : ''
  const message = typeof err.message === 'string' ? err.message : String(e ?? '')
  const text = `${code} ${message}`
  if (
    code === 'ERR_UPDATER_NO_PUBLISHED_VERSIONS' ||
    code === 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND' ||
    /No published versions on GitHub/i.test(message)
  ) {
    return 'nothing-published'
  }
  if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_ADDRESS_UNREACHABLE|ERR_NETWORK_ACCESS_DENIED|ENOTFOUND|EAI_AGAIN|ENETUNREACH/.test(text)) {
    return 'offline'
  }
  if (
    typeof err.statusCode === 'number' ||
    /ERR_CONNECTION_|ERR_TIMED_OUT|ERR_PROXY|ERR_SSL|ERR_CERT|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ERR_UPDATER_CHANNEL_FILE_NOT_FOUND|ERR_UPDATER_INVALID_RELEASE_FEED|HttpError/.test(text)
  ) {
    return 'unreachable'
  }
  return 'failed'
}

/** A download size in words. */
export function sizeText(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return null
  const mb = bytes / (1024 * 1024)
  return mb >= 10 ? `${Math.round(mb)} MB` : `${Math.max(0.1, Math.round(mb * 10) / 10)} MB`
}

/** Why a check could not be made, in a sentence. */
export function problemText(problem: UpdateProblem): string {
  if (problem === 'offline') return 'Could not check for updates. There seems to be no internet connection.'
  if (problem === 'unreachable') return 'Could not check for updates. The download site did not answer. Try again later.'
  return 'Could not check for updates. Try again later.'
}

/** The short label for the marker in the top bar, or null when there is nothing to do. */
export function updateLabel(status: UpdateStatus | null): string | null {
  if (!status) return null
  const s = status.state
  if (s.kind === 'available') return 'Update available'
  if (s.kind === 'downloading') return s.percent === null ? 'Downloading…' : `Downloading… ${s.percent}%`
  if (s.kind === 'ready') return 'Restart to update'
  if (s.kind === 'installing') return 'Updating…'
  return null
}

/** One line on where things stand, for Settings and About. */
export function updateSummary(status: UpdateStatus | null): string {
  if (!status) return ''
  if (status.mode === 'browser') return ''
  if (status.mode === 'dev') return 'Updates are for the installed app. This copy was started from the source code.'
  if (status.mode === 'broken') return 'This copy cannot update itself.'
  const s = status.state
  switch (s.kind) {
    case 'idle':
      return 'Not checked yet.'
    case 'checking':
      return 'Checking for a newer version…'
    case 'current':
      return 'You have the newest version.'
    case 'available':
      return `Version ${s.offer.version} is available.`
    case 'downloading':
      return s.percent === null ? `Downloading version ${s.offer.version}…` : `Downloading version ${s.offer.version}… ${s.percent}%`
    case 'ready':
      return `Version ${s.offer.version} is downloaded. Restart to install it.`
    case 'installing':
      return `Installing version ${s.offer.version}…`
    case 'error':
      return problemText(s.problem)
  }
}
