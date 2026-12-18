/** Reading a spreadsheet saved as CSV, for the lists that names and tags are made from. */

/**
 * The cells of a spreadsheet saved as CSV. The separator is whichever of
 * comma, semicolon and tab the file uses most; quoted cells may hold the
 * separator. Rows with nothing in them are dropped.
 */
export function parseTable(text: string): string[][] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const count = (ch: string): number => lines.reduce((n, l) => n + l.split(ch).length - 1, 0)
  const sep = [';', '\t', ','].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',')
  const cells = (line: string): string[] => {
    const out: string[] = []
    let cell = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cell += '"'
          i++
        } else if (ch === '"') quoted = false
        else cell += ch
      } else if (ch === '"' && cell === '') quoted = true
      else if (ch === sep) {
        out.push(cell)
        cell = ''
      } else cell += ch
    }
    out.push(cell)
    return out.map((c) => c.replace(/[\t|]/g, ' ').trim())
  }
  return lines.map(cells).filter((row) => row.some((c) => c !== ''))
}
