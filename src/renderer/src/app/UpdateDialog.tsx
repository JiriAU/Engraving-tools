import { ArrowDownToLine } from 'lucide-react'
import type { ReactNode } from 'react'
import { type NoteLine, type UpdateStatus, problemText, sizeText, updateLabel, updateSummary } from '../../../shared/updates'
import { isDesktop } from '../platform'
import { Button, Note, Progress, Toggle } from '../ui/controls'
import { Dialog } from '../ui/Dialog'
import { useApp } from './appStore'
import { cancelDownload, checkNow, downloadUpdate, openDownloadPage, restartToUpdate, useUpdates } from './updateStore'

function Text(props: { children: ReactNode }): ReactNode {
  return <p className="m-0 leading-snug">{props.children}</p>
}

function Small(props: { children: ReactNode }): ReactNode {
  return <p className="m-0 text-[12px] leading-snug text-faint">{props.children}</p>
}

/** What changed, as the release notes say it. Plain words only: nothing from the network is shown as markup. */
function Notes(props: { lines: NoteLine[] }): ReactNode {
  return (
    <div data-update-notes className="flex flex-col gap-1.5">
      <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">What is new</div>
      {props.lines.length === 0 ? (
        <Small>No notes were written for this version.</Small>
      ) : (
        <div className="flex max-h-[220px] flex-col gap-1 overflow-y-auto rounded-md border border-line bg-raised px-3 py-2 text-[12.5px] leading-snug">
          {props.lines.map((line, i) =>
            line.kind === 'heading' ? (
              <div key={i} className="mt-1 font-semibold first:mt-0">
                {line.text}
              </div>
            ) : line.kind === 'item' ? (
              <div key={i} className="flex gap-2 text-muted">
                <span aria-hidden className="text-faint">
                  •
                </span>
                <span>{line.text}</span>
              </div>
            ) : (
              <div key={i} className="text-muted">
                {line.text}
              </div>
            )
          )}
        </div>
      )}
    </div>
  )
}

function whyFailed(failed: 'offline' | 'unreachable' | 'failed' | 'install'): string {
  if (failed === 'install') return 'The update could not be started. Download it again.'
  if (failed === 'offline') return 'The download stopped because the internet connection was lost. Try again.'
  return 'The download did not finish. Try again.'
}

/** The body and the buttons for where the update stands. */
function parts(status: UpdateStatus | null, onClose: () => void): { body: ReactNode; footer: ReactNode } {
  const close = (primary = true): ReactNode => (
    <Button variant={primary ? 'primary' : 'default'} autoFocus={primary} onClick={onClose}>
      Close
    </Button>
  )
  const later = (
    <Button variant="ghost" onClick={onClose}>
      Later
    </Button>
  )
  const downloadPage = (
    <Button variant="primary" autoFocus onClick={openDownloadPage}>
      Open the download page
    </Button>
  )

  if (!status) return { body: <Text>Checking for a newer version…</Text>, footer: close() }

  if (status.mode === 'dev' || status.mode === 'browser') {
    return { body: <Text>{updateSummary(status) || 'This page is always the newest version.'}</Text>, footer: close() }
  }
  if (status.mode === 'broken') {
    return {
      body: <Text>This copy cannot update itself. Get the newest version from the download page.</Text>,
      footer: (
        <>
          {close(false)}
          {downloadPage}
        </>
      )
    }
  }

  const s = status.state
  switch (s.kind) {
    case 'idle':
    case 'checking':
      return {
        body: (
          <>
            <Text>Checking for a newer version…</Text>
            <Progress value={null} label="Checking for a newer version" />
          </>
        ),
        footer: close()
      }
    case 'current':
      return {
        body: (
          <>
            <Text>You have the newest version.</Text>
            <Small>Version {status.version}</Small>
          </>
        ),
        footer: (
          <>
            <Button onClick={checkNow}>Check again</Button>
            {close()}
          </>
        )
      }
    case 'error':
      return {
        body: <Note tone="warn">{problemText(s.problem)}</Note>,
        footer: (
          <>
            {close(false)}
            <Button variant="primary" autoFocus onClick={checkNow}>
              Try again
            </Button>
          </>
        )
      }
    case 'available': {
      const size = sizeText(s.offer.size)
      const portable = status.mode === 'portable'
      return {
        body: (
          <>
            <Text>
              Version {s.offer.version} is available. You have {status.version}.
            </Text>
            {s.failed && !portable && <Note tone="warn">{whyFailed(s.failed)}</Note>}
            <Notes lines={s.offer.notes} />
            {portable ? (
              <Note>
                This is the portable version, which cannot update itself. Get the new file from the download page and use it in place of
                this one.
              </Note>
            ) : (
              <Small>{size ? `The download is up to ${size}. ` : ''}Nothing is installed until you say so.</Small>
            )}
          </>
        ),
        footer: portable ? (
          <>
            {later}
            {downloadPage}
          </>
        ) : (
          <>
            {later}
            <Button variant="primary" autoFocus onClick={downloadUpdate}>
              {s.failed ? (s.failed === 'install' ? 'Download' : 'Try again') : 'Download'}
            </Button>
          </>
        )
      }
    }
    case 'downloading':
      return {
        body: (
          <>
            <Text>
              Downloading version {s.offer.version}…{s.percent !== null && <span className="tabular text-muted"> {s.percent}%</span>}
            </Text>
            <Progress value={s.percent} label={`Downloading version ${s.offer.version}`} />
            <Small>You can keep working. This window can be closed; the download goes on.</Small>
          </>
        ),
        footer: (
          <>
            <Button variant="ghost" onClick={cancelDownload}>
              Cancel download
            </Button>
            <div className="flex-1" />
            {close()}
          </>
        )
      }
    case 'ready':
      return {
        body: (
          <>
            <Text>
              Version {s.offer.version} is downloaded. To install it, the app closes, updates itself and opens again by itself. That takes
              about a minute.
            </Text>
            {status.asksPermission && (
              <Note>Windows will ask for permission first, because the app is installed for everyone who uses this computer.</Note>
            )}
            <Small>Later keeps this version running. Nothing is installed until you choose Restart now.</Small>
          </>
        ),
        footer: (
          <>
            {later}
            <Button
              variant="primary"
              autoFocus
              onClick={() => {
                // the question whether to save first is a window of its own: this one makes room for it
                onClose()
                void restartToUpdate()
              }}
            >
              Restart now
            </Button>
          </>
        )
      }
    case 'installing':
      return {
        body: (
          <>
            <Text>Installing version {s.offer.version}. The app closes in a moment and opens again by itself.</Text>
            <Progress value={null} label={`Installing version ${s.offer.version}`} />
          </>
        ),
        footer: null
      }
  }
}

/** The window that says where app updates stand and offers the next step. */
export function UpdateDialog(props: { onClose: () => void }): ReactNode {
  const status = useUpdates((s) => s.status)
  const { body, footer } = parts(status, props.onClose)
  return (
    <Dialog title="Updates" width={460} onClose={props.onClose} footer={footer}>
      <div data-update-state={status ? `${status.mode}:${status.state.kind}` : 'none'} className="flex flex-col gap-2.5">
        {body}
      </div>
    </Dialog>
  )
}

/** In the top bar, only while there is something to do about an update. */
export function UpdatePill(props: { onOpen: () => void }): ReactNode {
  const label = useUpdates((s) => updateLabel(s.status))
  if (!label) return null
  return (
    <button
      type="button"
      data-update-pill
      title="Updates"
      onClick={props.onOpen}
      className="mr-1 flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 text-[12px] font-medium whitespace-nowrap text-accent hover:brightness-125"
    >
      <ArrowDownToLine size={12} strokeWidth={2.5} />
      <span className="tabular">{label}</span>
    </button>
  )
}

/** The app's own part of the Settings window. */
export function UpdateSettings(): ReactNode {
  const status = useUpdates((s) => s.status)
  const checkOnStart = useApp((s) => s.checkOnStart)
  const setCheckOnStart = useApp((s) => s.setCheckOnStart)
  if (!isDesktop) return null
  const canCheck = status?.mode === 'installed' || status?.mode === 'portable'
  const busy = status?.state.kind === 'checking' || status?.state.kind === 'downloading' || status?.state.kind === 'installing'
  return (
    <div data-settings="updates" className="mt-1.5 flex flex-col gap-2.5 border-t border-line pt-3">
      <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">Updates</div>
      <Toggle checked={checkOnStart} onChange={setCheckOnStart} label="Check for updates when the app starts" />
      <Small>
        Asks GitHub for the newest version number when the app starts, and again after a day if it stays open. Nothing is downloaded or
        installed until you say so.
      </Small>
      <div className="flex items-center justify-between gap-3">
        <span data-update-summary className="min-w-0 text-[12.5px] leading-snug text-muted">
          {updateSummary(status)}
        </span>
        {canCheck && (
          <Button small disabled={busy} onClick={checkNow}>
            Check now
          </Button>
        )}
      </div>
    </div>
  )
}

/** One line under the version in About. */
export function UpdateLine(): ReactNode {
  const summary = useUpdates((s) => updateSummary(s.status))
  if (!summary) return null
  return (
    <div data-update-summary className="text-[12px] leading-snug text-faint">
      {summary}
    </div>
  )
}
