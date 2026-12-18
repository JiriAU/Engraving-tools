/**
 * The list a batch of tags is filled from, and the text each tag gets from it.
 * A row has up to three fields: a name, a second line and a number.
 */

export { parseTable } from '../text/table'

export interface TagRow {
  name: string
  second: string
  /** this tag's own number; empty to count up instead */
  number: string
}

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim()

/**
 * One tag per line. The fields follow each other after a tab (as pasted from
 * spreadsheet columns) or a vertical bar: name, second line, number. Lines
 * with nothing in them are skipped.
 */
export function parseTagList(text: string): TagRow[] {
  const rows: TagRow[] = []
  for (const line of text.split(/\r?\n/)) {
    const [name = '', second = '', number = ''] = line.split(/[\t|]/).map(clean)
    if (name !== '' || second !== '' || number !== '') rows.push({ name, second, number })
  }
  return rows
}

/** Which column of a spreadsheet feeds each field; -1 for none. */
export interface ColumnMap {
  name: number
  second: number
  number: number
  /** the first row holds headings, not a tag */
  heading: boolean
}

/** A first guess at the columns from the headings, falling back to the order name, second line, number. */
export function guessColumns(table: string[][]): ColumnMap {
  const head = (table[0] ?? []).map((c) => c.toLowerCase())
  const find = (...words: string[]): number => head.findIndex((c) => words.some((w) => c.includes(w)))
  const name = find('name')
  const number = find('number', 'serial', 'no.', 'id')
  const second = head.findIndex((c, i) => i !== name && i !== number && ['second', 'line 2', 'title', 'role', 'phone', 'text'].some((w) => c.includes(w)))
  if (name < 0 && number < 0 && second < 0) {
    const cols = Math.max(0, ...table.map((r) => r.length))
    return { name: cols > 0 ? 0 : -1, second: cols > 1 ? 1 : -1, number: cols > 2 ? 2 : -1, heading: false }
  }
  return { name, second, number, heading: true }
}

/** The list, in the form parseTagList reads, from a spreadsheet's rows. */
export function tableToList(table: string[][], map: ColumnMap): string {
  const cell = (row: string[], col: number): string => (col >= 0 ? (row[col] ?? '') : '')
  return (map.heading ? table.slice(1) : table)
    .map((row) => [cell(row, map.name), cell(row, map.second), cell(row, map.number)])
    .filter((f) => f.some((c) => c !== ''))
    .map((f) => f.join('\t').replace(/\t+$/, ''))
    .join('\n')
}

export interface Numbering {
  /** number of the first tag */
  start: number
  /** shorter numbers are filled with zeros in front to this many digits; 0 or 1 leaves them as they are */
  digits: number
}

/** The number on tag `index` (from 0): its own from the list, or counted up from the start. */
export function tagNumber(row: TagRow, index: number, n: Numbering): string {
  if (row.number !== '') return row.number
  const value = Math.round(n.start) + index
  const text = String(Math.abs(value)).padStart(Math.max(1, Math.floor(n.digits)), '0')
  return value < 0 ? `-${text}` : text
}

/** Words in curly brackets that are replaced on each tag. */
export const FIELDS = { name: '{name}', second: '{second}', number: '{number}' } as const

/** Whether a line of text draws on the list or the counter at all. */
export function usesFields(template: string): boolean {
  return /\{(name|second|number)\}/i.test(template)
}

/** A line of text with this tag's own values in place of {name}, {second} and {number}. */
export function fillText(template: string, row: TagRow, number: string): string {
  return clean(
    template.replace(/\{(name|second|number)\}/gi, (_, key: string) => {
      const k = key.toLowerCase()
      return k === 'name' ? row.name : k === 'second' ? row.second : number
    })
  )
}

/** The tags to make: one for each row of the list, or `count` alike when there is no list. */
export function tagRows(list: string, count: number): TagRow[] {
  const rows = parseTagList(list)
  if (rows.length > 0) return rows
  const n = Math.max(1, Math.min(MAX_TAGS, Math.floor(count) || 1))
  return Array.from({ length: n }, () => ({ name: '', second: '', number: '' }))
}

/** More than this in one go is almost certainly a slip of the keyboard. */
export const MAX_TAGS = 2000
