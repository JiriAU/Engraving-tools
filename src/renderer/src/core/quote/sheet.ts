/**
 * The quote as the customer gets it: one page with who it is from, what is
 * made, how many, and the price. What the job costs to make stays out of it.
 * The page is plain HTML with its styles inside, so it can be shown, printed
 * and turned into a PDF as it is; the same quote as plain text goes into an
 * email or a message.
 */

import { formatMoney } from './money'
import type { Quote } from './price'
import type { Money, QuoteDraft } from './types'

export type Paper = 'A4' | 'Letter'

export interface SheetDetails {
  /** who the quote is from */
  business: string
  /** lines under the name: address, phone, email, business number */
  contact: string
  /** days the price holds; 0 leaves the line out */
  validDays: number
  /** lines at the foot of every quote: how to order, how to pay */
  footer: string
  date: Date
  paper: Paper
  locale?: string
}

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

function linesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '')
}

function longDate(date: Date, locale?: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

function validUntil(sheet: SheetDetails): Date | null {
  if (!(sheet.validDays > 0)) return null
  const until = new Date(sheet.date)
  until.setDate(until.getDate() + Math.round(sheet.validDays))
  return until
}

function taxLabel(money: Money): string {
  return `${money.taxName.trim() || 'Tax'} ${+money.taxRate.toFixed(2)} %`
}

interface Told {
  title: string
  date: string
  until: string | null
  each: string
  total: string
  net: string
  tax: string
  taxed: boolean
  others: { quantity: number; each: string; total: string }[]
}

function tell(draft: QuoteDraft, quote: Quote, ladder: Quote[], money: Money, sheet: SheetDetails): Told {
  const m = (v: number): string => formatMoney(v, money.currency, sheet.locale)
  const until = validUntil(sheet)
  return {
    title: draft.title.trim() || 'Laser work',
    date: longDate(sheet.date, sheet.locale),
    until: until ? longDate(until, sheet.locale) : null,
    each: m(quote.each),
    total: m(quote.total),
    net: m(quote.net),
    tax: m(quote.tax),
    taxed: money.taxRate > 0,
    others: ladder.map((q) => ({ quantity: q.quantity, each: m(q.each), total: m(q.total) }))
  }
}

const STYLE = `
*{box-sizing:border-box}
html{background:#fff}
body{margin:0;color:#1b1e23;font:11pt/1.45 "Segoe UI","Helvetica Neue",Helvetica,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@media screen{body{padding:18mm}}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:12mm}
.from{font-size:10pt;color:#4a5058}
.from b{display:block;font-size:16pt;line-height:1.2;color:#1b1e23;margin-bottom:1.5mm}
.what{text-align:right;font-size:10pt;color:#4a5058;white-space:nowrap}
.what b{display:block;font-size:20pt;line-height:1.1;letter-spacing:.14em;color:#1b1e23;margin-bottom:2mm}
.for{margin-top:12mm;font-size:10pt;color:#4a5058}
.for b{display:block;font-size:12pt;color:#1b1e23}
table{width:100%;border-collapse:collapse;margin-top:9mm}
th{font-size:8.5pt;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6b727c;text-align:left;padding:0 0 2mm;border-bottom:.4mm solid #1b1e23}
td{padding:3mm 0;border-bottom:.2mm solid #d5d9de;vertical-align:top}
.n{text-align:right;white-space:nowrap;padding-left:6mm;font-variant-numeric:tabular-nums}
.sums{margin:5mm 0 0 auto;width:74mm;border-collapse:collapse}
.sums td{border:0;padding:1mm 0;color:#4a5058}
.sums .total td{border-top:.4mm solid #1b1e23;padding-top:2.5mm;font-size:13pt;font-weight:600;color:#1b1e23}
h2{font-size:8.5pt;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6b727c;margin:10mm 0 2mm}
p{margin:0 0 1.2mm}
.foot{margin-top:12mm;padding-top:4mm;border-top:.2mm solid #d5d9de;font-size:9.5pt;color:#4a5058}
`

/** The quote as a page of HTML for the customer. */
export function quoteSheetHtml(draft: QuoteDraft, quote: Quote, ladder: Quote[], money: Money, sheet: SheetDetails): string {
  const t = tell(draft, quote, ladder, money, sheet)
  const business = sheet.business.trim()
  const contact = linesOf(sheet.contact)
  const reference = draft.reference.trim()
  const customer = draft.customer.trim()
  const notes = linesOf(draft.notes)
  const footer = linesOf(sheet.footer)
  const each = t.taxed ? `Each, with ${esc(money.taxName.trim() || 'tax')}` : 'Each'
  const parts: string[] = []
  parts.push(
    '<div class="top">',
    `<div class="from">${business ? `<b>${esc(business)}</b>` : ''}${contact.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`,
    `<div class="what"><b>QUOTE</b>${reference ? `<div>No. ${esc(reference)}</div>` : ''}<div>${esc(t.date)}</div>${t.until ? `<div>Valid until ${esc(t.until)}</div>` : ''}</div>`,
    '</div>'
  )
  if (customer) parts.push(`<div class="for">For<b>${esc(customer)}</b></div>`)
  parts.push(
    `<table><thead><tr><th>Description</th><th class="n">Quantity</th><th class="n">${each}</th><th class="n">Amount</th></tr></thead>`,
    `<tbody><tr><td>${esc(t.title)}</td><td class="n">${quote.quantity}</td><td class="n">${esc(t.each)}</td><td class="n">${esc(t.total)}</td></tr></tbody></table>`
  )
  parts.push('<table class="sums">')
  if (t.taxed) {
    parts.push(
      `<tr><td>Before ${esc(money.taxName.trim() || 'tax')}</td><td class="n">${esc(t.net)}</td></tr>`,
      `<tr><td>${esc(taxLabel(money))}</td><td class="n">${esc(t.tax)}</td></tr>`
    )
  }
  parts.push(`<tr class="total"><td>Total</td><td class="n">${esc(t.total)}</td></tr></table>`)
  if (t.others.length > 0) {
    parts.push(
      '<h2>Other quantities</h2>',
      `<table style="margin-top:0;width:auto"><tbody>${t.others
        .map((o) => `<tr><td style="padding-right:10mm">${o.quantity}</td><td class="n">${esc(o.each)} each</td><td class="n">${esc(o.total)}</td></tr>`)
        .join('')}</tbody></table>`
    )
  }
  if (notes.length > 0) parts.push('<h2>Notes</h2>', ...notes.map((l) => `<p>${esc(l)}</p>`))
  if (footer.length > 0) parts.push(`<div class="foot">${footer.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`)
  const name = ['Quote', reference, t.title].filter(Boolean).join(' ')
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    // nothing is fetched and nothing runs: the page is only what is written in it
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    `<title>${esc(name)}</title>`,
    `<style>@page{size:${sheet.paper};margin:18mm}${STYLE}</style>`,
    '</head><body>',
    ...parts,
    '</body></html>'
  ].join('\n')
}

/** The same quote as plain text, for an email or a message. */
export function quoteText(draft: QuoteDraft, quote: Quote, ladder: Quote[], money: Money, sheet: SheetDetails): string {
  const t = tell(draft, quote, ladder, money, sheet)
  const reference = draft.reference.trim()
  const customer = draft.customer.trim()
  const out: string[] = []
  out.push(reference ? `Quote ${reference}, ${t.date}` : `Quote, ${t.date}`)
  if (customer) out.push(`For ${customer}`)
  out.push('')
  out.push(`${t.title}`)
  out.push(quote.quantity === 1 ? `1 item: ${t.total}` : `${quote.quantity} at ${t.each} each: ${t.total}`)
  if (t.taxed) out.push(`The price includes ${taxLabel(money)}: ${t.tax}`)
  if (t.others.length > 0) {
    out.push('')
    out.push('Other quantities:')
    for (const o of t.others) out.push(`${o.quantity} at ${o.each} each: ${o.total}`)
  }
  const notes = linesOf(draft.notes)
  if (notes.length > 0) out.push('', ...notes)
  if (t.until) out.push('', `This price holds until ${t.until}.`)
  const footer = linesOf(sheet.footer)
  if (footer.length > 0) out.push('', ...footer)
  const from = [sheet.business.trim(), ...linesOf(sheet.contact)].filter(Boolean)
  if (from.length > 0) out.push('', ...from)
  return out.join('\n')
}
