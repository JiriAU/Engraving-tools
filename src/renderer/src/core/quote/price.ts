/**
 * The price of a job. Costs are added up for the whole batch (material,
 * machine time, labour and anything else), the markup is put on top, and the
 * price of one item is rounded with the tax in it, because that is the number
 * the customer is told. Everything else follows from that number, so an item's
 * price times the quantity is exactly the total.
 */

import { describeDuration } from './duration'
import { roundMoney, smallestAmount } from './money'
import { correction, rawSeconds } from './time'
import type { MaterialLine, Money, PriceList, PricedMaterial, QuoteDraft } from './types'

export interface CostLine {
  key: 'material' | 'machine' | 'labour' | 'extra'
  label: string
  /** how the amount comes about, in a few words */
  detail: string
  /** for the whole batch */
  amount: number
}

export interface Quote {
  quantity: number
  lines: CostLine[]
  /** what the batch costs to make */
  cost: number
  /** price of the batch before tax, the tax, and both together */
  net: number
  tax: number
  total: number
  /** price of one item with the tax in it */
  each: number
  /** what is left of the price before tax once the costs are paid */
  profit: number
  /** the job's price was raised to the least a job is priced at */
  minimumUsed: boolean
  /** machine time, seconds */
  secondsEach: number
  secondsBatch: number
  /** what stops the price from being right, in words for the user */
  problems: string[]
}

function positive(v: number): number {
  return Number.isFinite(v) && v > 0 ? v : 0
}

function whole(v: number): number {
  return Math.max(1, Math.round(positive(v)))
}

/** How many pieces a sheet gives when they are laid in rows, all the same way round. */
export function sheetFit(sheetWidth: number, sheetHeight: number, width: number, height: number): number {
  if (!(width > 0 && height > 0)) return 0
  const fit = (w: number, h: number): number => Math.floor(w / width + 1e-9) * Math.floor(h / height + 1e-9)
  return Math.max(fit(sheetWidth, sheetHeight), fit(sheetHeight, sheetWidth))
}

interface MaterialCost {
  line: CostLine | null
  problem: string | null
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

function materialCost(line: MaterialLine, material: PricedMaterial | undefined, needed: number, wholeSheets: boolean): MaterialCost {
  if (line.materialId === '') return { line: null, problem: 'Choose a material for every line under Material, or take the empty line out.' }
  if (!material) return { line: null, problem: `"${line.name || 'A material'}" is no longer in the price list.` }
  if (material.kind === 'piece') {
    const count = positive(line.count)
    return {
      line: { key: 'material', label: material.name, detail: count === 1 ? 'one for each item' : `${+count.toFixed(2)} for each item`, amount: material.price * count * needed },
      problem: count > 0 ? null : `Say how many of "${material.name}" one item takes.`
    }
  }
  const width = positive(line.width)
  const height = positive(line.height)
  if (!(width > 0 && height > 0)) return { line: null, problem: `Say how much of a sheet of "${material.name}" one item takes.` }
  const fit = sheetFit(material.width, material.height, width, height)
  if (fit === 0) return { line: null, problem: `One item is larger than a sheet of "${material.name}".` }
  if (wholeSheets) {
    const sheets = Math.ceil(needed / fit - 1e-9)
    return {
      line: { key: 'material', label: material.name, detail: `${plural(sheets, 'sheet', 'sheets')}, ${fit} from each`, amount: sheets * material.price },
      problem: null
    }
  }
  const share = (width * height) / (material.width * material.height)
  const percent = share * 100
  return {
    line: {
      key: 'material',
      label: material.name,
      detail: `${percent >= 10 ? percent.toFixed(0) : percent.toFixed(1)} % of a sheet for each item`,
      amount: material.price * share * needed
    },
    problem: null
  }
}

/** Seconds one run of the laser takes: as typed in, or estimated from the artwork and corrected. */
export function runSeconds(draft: QuoteDraft, prices: PriceList): number {
  if (draft.timeSource === 'typed') return positive(draft.runSeconds)
  if (!draft.artwork) return 0
  return rawSeconds(draft.artwork, draft.steps).total * correction(prices.timing)
}

/** Price the job, for the quantity in the draft or for another one. */
export function priceQuote(draft: QuoteDraft, prices: PriceList, money: Money, quantity: number = draft.quantity): Quote {
  const count = whole(quantity)
  const problems: string[] = []
  const lines: CostLine[] = []
  const rates = prices.rates

  const needed = count * (1 + positive(draft.waste) / 100)
  for (const line of draft.materials) {
    const cost = materialCost(line, prices.materials.find((m) => m.id === line.materialId), needed, draft.wholeSheets)
    if (cost.line) lines.push(cost.line)
    if (cost.problem && !problems.includes(cost.problem)) problems.push(cost.problem)
  }

  const secondsEach = runSeconds(draft, prices) / whole(draft.perRun)
  const secondsBatch = secondsEach * count
  if (draft.timeSource === 'artwork' && !draft.artwork) problems.push('Open the artwork to estimate the machine time from, or type the time in.')
  if (secondsBatch > 0) {
    lines.push({ key: 'machine', label: 'Machine time', detail: describeDuration(secondsBatch), amount: (secondsBatch / 3600) * positive(rates.machine) })
  }

  const labourSeconds = (positive(draft.setupMinutes) + positive(draft.handlingMinutes) * count) * 60
  if (labourSeconds > 0) {
    lines.push({ key: 'labour', label: 'Your time', detail: describeDuration(labourSeconds), amount: (labourSeconds / 3600) * positive(rates.labour) })
  }

  for (const extra of draft.extras) {
    const amount = positive(extra.amount)
    if (amount === 0) continue
    lines.push({
      key: 'extra',
      label: extra.label.trim() || 'Other costs',
      detail: extra.per === 'item' ? 'for each item' : 'once for the job',
      amount: extra.per === 'item' ? amount * count : amount
    })
  }

  const cost = lines.reduce((sum, l) => sum + l.amount, 0)
  const percent = positive(draft.markup)
  const wanted = draft.markupKind === 'margin' ? cost / (1 - Math.min(percent, 95) / 100) : cost * (1 + percent / 100)
  const minimum = positive(rates.minimum)
  const minimumUsed = cost > 0 && wanted < minimum
  const before = minimumUsed ? minimum : wanted

  const smallest = smallestAmount(money.currency)
  const taxShare = positive(money.taxRate) / 100
  // a rounding step is a whole number of the smallest amounts
  const step = Math.max(smallest, roundMoney(positive(rates.roundTo), smallest))
  const each = roundMoney((before / count) * (1 + taxShare), step, minimumUsed)
  const total = roundMoney(each * count, smallest)
  const net = roundMoney(total / (1 + taxShare), smallest)
  return {
    quantity: count,
    lines,
    cost,
    net,
    tax: roundMoney(total - net, smallest),
    total,
    each,
    profit: net - cost,
    minimumUsed,
    secondsEach,
    secondsBatch,
    problems
  }
}

/** The other quantities to price, from what was typed: whole numbers, each once, smallest first, at most eight. */
export function parseLadder(text: string): number[] {
  const found = new Set<number>()
  for (const part of text.split(/[\s,;]+/)) {
    if (!/^\d{1,6}$/.test(part)) continue
    const n = Number(part)
    if (n >= 1) found.add(n)
  }
  return [...found].sort((a, b) => a - b).slice(0, 8)
}

/** The job priced at the other quantities asked for. The quantity of the quote itself is left out. */
export function priceLadder(draft: QuoteDraft, prices: PriceList, money: Money): Quote[] {
  const own = whole(draft.quantity)
  return parseLadder(draft.ladder)
    .filter((n) => n !== own)
    .map((n) => priceQuote(draft, prices, money, n))
}
