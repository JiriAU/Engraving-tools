// Starts the built app, drives it through its debugging port and reports what it finds.
// It checks the things unit tests cannot: that the window loads from disk, that the desktop
// bridge works, that the guide can be walked through, and that an image is warped by the
// background worker.
//
// Run with: npm run smoke            (builds first, then checks the app in out/)
//       or: node scripts/smoke-check.mjs "dist/win-unpacked/Engraving Tools.exe"
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const port = 9333
const packaged = process.argv[2]
const exe = packaged ? resolve(packaged) : join(root, 'node_modules/electron/dist/electron.exe')
const args = [...(packaged ? [] : ['.']), `--remote-debugging-port=${port}`]
const shots = mkdtempSync(join(tmpdir(), 'engraving-tools-smoke-'))

const app = spawn(exe, args, { cwd: root, stdio: 'ignore' })
const failures = []

async function findPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const page = list.find((t) => t.type === 'page')
      if (page) return page
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('The app did not start.')
}

try {
  const page = await findPage()
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, fail) => {
    ws.onopen = ok
    ws.onerror = fail
  })
  let id = 0
  const pending = new Map()
  const problems = []
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    } else if (msg.method === 'Runtime.exceptionThrown') {
      problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      problems.push(msg.params.args.map((a) => a.value ?? a.description).join(' '))
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      problems.push(msg.params.entry.text)
    }
  }
  const send = (method, params = {}) =>
    new Promise((ok) => {
      const n = ++id
      pending.set(n, ok)
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluation failed')
    return r.result?.result?.value
  }
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(shots, `${name}.png`), Buffer.from(r.result.data, 'base64'))
  }
  const check = (label, ok, detail = '') => {
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
    if (!ok) failures.push(label)
  }

  await send('Runtime.enable')
  await send('Log.enable')
  await send('Page.enable')
  await new Promise((r) => setTimeout(r, 1500))

  const url = await evaluate('location.href')
  check('loads from disk', url.startsWith('file:'), url)
  const stepCount = await evaluate('document.querySelectorAll("button[data-step]").length')
  check('guide rendered', stepCount === 6, `${stepCount} steps`)
  const firstView = await evaluate(`(() => {
    const c = document.querySelector('canvas')
    const open = document.querySelector('button[data-step][aria-current="step"]')?.dataset.step
    return open + ':' + (c ? c.width * c.height > 0 : false)
  })()`)
  check('opens at the tumbler step with the 3D preview', firstView === 'tumbler:true', firstView)

  const bridge = await evaluate('window.desktop ? Object.keys(window.desktop).sort().join(",") : ""')
  check('desktop bridge present', bridge === 'loadPresets,openFile,saveFile,savePresets', bridge)
  check('page has no Node access', (await evaluate('typeof require + typeof process')) === 'undefinedundefined')

  // Presets: only write when there is nothing of the user's to disturb.
  const presets = await evaluate(`(async () => {
    const before = await window.desktop.loadPresets()
    const empty = JSON.stringify({ version: 1, presets: [] })
    const hasOwn = before !== null && (JSON.parse(before).presets ?? []).length > 0
    if (hasOwn) return 'kept'
    const test = JSON.stringify({ version: 1, presets: [{ id: 'smoke', name: 'smoke', profile: { rows: [] } }] })
    await window.desktop.savePresets(test)
    const after = await window.desktop.loadPresets()
    await window.desktop.savePresets(empty)
    return after === test ? 'round-trip' : 'mismatch'
  })()`)
  check('presets file reads and writes', presets !== 'mismatch', presets)
  await shot('1-start')

  // Walk the guide with its Next buttons as far as the artwork step.
  const walked = await evaluate(`(async () => {
    const seen = []
    for (let i = 0; i < 3; i++) {
      const next = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Next:'))
      if (!next || next.disabled) break
      next.click()
      await new Promise((r) => setTimeout(r, 400))
      seen.push(document.querySelector('button[data-step][aria-current="step"]')?.dataset.step)
    }
    return seen.join(',')
  })()`)
  check('Next walks through the steps', walked === 'design,template,artwork', walked)

  const images = await evaluate(`(async () => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 600
    const g = c.getContext('2d')
    const grad = g.createLinearGradient(0, 0, 900, 600); grad.addColorStop(0, '#111'); grad.addColorStop(1, '#eee')
    g.fillStyle = grad; g.fillRect(0, 0, 900, 600)
    g.fillStyle = '#d22'; g.beginPath(); g.arc(450, 300, 200, 0, 7); g.fill()
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'smoke.png', { type: 'image/png' }))
    document.querySelector('.border-dashed').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 250))
      const n = document.querySelectorAll('svg[role="img"] image').length
      if (n >= 2) return n
    }
    return document.querySelectorAll('svg[role="img"] image').length
  })()`)
  check('image artwork is warped by the worker', images >= 2, `${images} images drawn`)
  await shot('2-image')

  const canvas = await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('button[role="radio"]')].find((b) => b.textContent === 'On tumbler')
    btn.click()
    await new Promise((r) => setTimeout(r, 2500))
    const c = document.querySelector('canvas')
    return c ? c.width * c.height : 0
  })()`)
  check('3D preview draws', canvas > 0)
  await shot('3-tumbler')

  const lastStep = await evaluate(`(async () => {
    document.querySelector('button[data-step="export"]').click()
    await new Promise((r) => setTimeout(r, 600))
    const save = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save distorted SVG')
    return !!save && !save.disabled
  })()`)
  check('export step is ready to save', lastStep)
  await shot('4-export')

  // leave the app as it was found: artwork removed
  await evaluate(`(async () => {
    document.querySelector('button[data-step="artwork"]').click()
    await new Promise((r) => setTimeout(r, 300))
    document.querySelector('button[title="Remove artwork"]')?.click()
  })()`)

  check('no errors in the console', problems.length === 0, problems.slice(0, 3).join(' | '))
  ws.close()
} catch (e) {
  console.log(`FAIL  ${e instanceof Error ? e.message : e}`)
  failures.push('run')
} finally {
  app.kill()
}

console.log(`\nScreenshots: ${shots}`)
console.log(failures.length === 0 ? 'All checks passed.' : `${failures.length} check(s) failed.`)
process.exit(failures.length === 0 ? 0 : 1)
