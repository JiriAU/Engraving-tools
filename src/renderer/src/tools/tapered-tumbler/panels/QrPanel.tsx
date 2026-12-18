import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { type ErrorLevel, type QrMatrix, type WifiSecurity, encodeQr } from '../../../core/qr/encode'
import { MAX_WRAP_DEGREES, squareSize, wrapDegrees } from '../../../core/qr/outline'
import { Button, Field, Note, NumberInput, Readout, Segmented, Select, TextInput, Toggle } from '../../../ui/controls'
import { useArtwork } from '../artwork'
import { usePipeline } from '../pipeline'
import { qrArtwork, qrKey, qrPayload, useQrForm } from '../qr'
import { useSettings } from '../store'
import { useUnits } from '../units'

const LEVELS: { value: ErrorLevel; label: string }[] = [
  { value: 'H', label: 'Highest (30%)' },
  { value: 'Q', label: 'High (25%)' },
  { value: 'M', label: 'Medium (15%)' },
  { value: 'L', label: 'Low (7%)' }
]

const SECURITY: { value: WifiSecurity; label: string }[] = [
  { value: 'WPA', label: 'WPA / WPA2 / WPA3' },
  { value: 'WEP', label: 'WEP' },
  { value: 'nopass', label: 'None (open network)' }
]

/** Makes a QR code and hands it to the tool as the artwork. */
export function QrPanel(): ReactNode {
  const s = useSettings()
  const u = useUnits()
  const form = useQrForm()
  const artwork = useArtwork((a) => a.artwork)
  const use = useArtwork((a) => a.use)
  const { layout } = usePipeline()
  const active = artwork?.generated?.kind === 'qr'
  const [open, setOpen] = useState(active)

  const payload = qrPayload(form)
  const { level, engrave, minSquare } = s.qr
  const built = useMemo((): { qr: QrMatrix | null; error: string | null } => {
    if (!payload) return { qr: null, error: null }
    try {
      return { qr: encodeQr(payload, level), error: null }
    } catch (e) {
      return { qr: null, error: e instanceof Error ? e.message : String(e) }
    }
  }, [payload, level])
  const key = qrKey(payload, level, engrave)

  // Once the code is the artwork it follows the form, so there is no second button to forget.
  const current = artwork?.generated?.key
  useEffect(() => {
    if (active && built.qr && current !== key) use(qrArtwork(built.qr, engrave, key))
  }, [active, built.qr, current, key, engrave, use])

  if (!open) {
    return (
      <Button small onClick={() => setOpen(true)}>
        Make a QR code…
      </Button>
    )
  }

  const num = { factor: u.factor, unit: u.unit, decimals: u.decimals, step: u.step }
  const isLogo = s.variant === 'logo'
  const side = layout ? Math.min(layout.designW, layout.designH) : 0
  const square = built.qr && side > 0 ? squareSize(built.qr, side) : null
  const reach = layout && side > 0 ? wrapDegrees(side, Math.min(layout.dTop, layout.dBottom)) : null

  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-raised p-2.5">
      <Segmented
        full
        ariaLabel="What the code holds"
        value={form.kind}
        onChange={(kind) => form.patch({ kind })}
        options={[
          { value: 'text', label: 'Link or text' },
          { value: 'wifi', label: 'Wi-Fi' }
        ]}
      />
      {form.kind === 'text' ? (
        <TextInput ariaLabel="Link or text" placeholder="https://…" value={form.text} onChange={(text) => form.patch({ text })} />
      ) : (
        <>
          <TextInput ariaLabel="Network name" placeholder="Network name" value={form.ssid} onChange={(ssid) => form.patch({ ssid })} />
          {form.security !== 'nopass' && (
            <TextInput ariaLabel="Password" placeholder="Password" value={form.password} onChange={(password) => form.patch({ password })} />
          )}
          <Field label="Security">
            <Select ariaLabel="Security" value={form.security} onChange={(security) => form.patch({ security })} options={SECURITY} />
          </Field>
          <Toggle checked={form.hidden} onChange={(hidden) => form.patch({ hidden })} label="The network is hidden" />
        </>
      )}

      <Field
        label="The engraving is"
        hint={
          engrave === 'background'
            ? 'For dark coatings that engrave to a light mark: the background is engraved and the squares stay coated.'
            : 'For wood, bare steel and other surfaces that engrave dark: the squares are engraved.'
        }
      >
        <Segmented
          ariaLabel="The engraving is"
          value={engrave}
          onChange={(v) => s.patchQr({ engrave: v })}
          options={[
            { value: 'background', label: 'Lighter' },
            { value: 'squares', label: 'Darker' }
          ]}
        />
      </Field>
      <Field label="Error correction" hint="How much of the code may be unreadable. Curved, shiny surfaces scan poorly, so keep the highest unless the squares get too small.">
        <Select ariaLabel="Error correction" value={level} onChange={(v) => s.patchQr({ level: v })} options={LEVELS} />
      </Field>

      {isLogo ? (
        <Field label="Code size" hint="The side of the code on the tumbler, with its empty border. Scanners need the border.">
          <NumberInput value={Math.min(s.logo.width, s.logo.height)} onChange={(v) => s.patchLogo({ width: v, height: v })} min={1} {...num} />
        </Field>
      ) : (
        <Note tone="warn">
          A QR code is placed like a logo, and the design is set to a continuous wrap.{' '}
          <button type="button" className="underline" onClick={() => s.patch({ variant: 'logo' })}>
            Switch to Logo
          </button>
        </Note>
      )}
      <Field label="Smallest square" hint="Warns when one square of the code is narrower than this.">
        <NumberInput value={minSquare} onChange={(v) => s.patchQr({ minSquare: v })} min={0.05} {...num} step={u.unit === 'in' ? 0.005 : 0.05} />
      </Field>

      {built.error && <Note tone="bad">{built.error}</Note>}
      {built.qr && (
        <div className="flex flex-col gap-1 border-t border-line pt-2">
          <Readout label="Squares" value={`${built.qr.size} × ${built.qr.size}`} />
          {square !== null && <Readout label="One square" value={u.fmt(square, u.unit === 'in' ? 4 : 2)} />}
          {reach !== null && <Readout label="Reaches round the tumbler" value={`${reach.toFixed(0)}°`} />}
        </div>
      )}
      {square !== null && square < minSquare && (
        <Note tone="warn">
          One square is {u.fmt(square, u.unit === 'in' ? 4 : 2)} wide. Engraved squares this small tend to run together.
          Make the code larger, shorten what it holds, or lower the error correction.
        </Note>
      )}
      {built.qr && reach !== null && reach > MAX_WRAP_DEGREES && (
        <Note tone="warn">
          The code reaches {reach.toFixed(0)}° round the tumbler, more than a quarter turn. A phone sees its edges too
          much from the side to read it reliably. Make it smaller.
        </Note>
      )}

      <div className="flex items-center gap-1.5">
        {active ? (
          <p className="m-0 flex-1 text-[12px] text-good">The code is the artwork and follows what you type here.</p>
        ) : (
          <Button
            small
            variant="primary"
            disabled={!built.qr}
            onClick={() => {
              if (built.qr) use(qrArtwork(built.qr, engrave, key))
            }}
          >
            Use this code
          </Button>
        )}
        {!active && (
          <Button small variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
        )}
      </div>
    </div>
  )
}
