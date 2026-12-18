/** Names in bulk inside the tumbler tool: the chosen font, ready for use, and the settings as the text code wants them. */

import { useEffect, useState } from 'react'
import { useFonts } from '../../app/fonts'
import type { TextFont } from '../../core/text/font'
import type { NameStyle } from '../../core/text/names'
import type { Settings } from './store'

export function nameStyle(n: Settings['names']): NameStyle {
  return { capHeight: n.capHeight, second: n.second, secondHeight: n.secondHeight, dx: n.dx, dy: n.dy, maxWidth: n.maxWidth, rule: n.rule }
}

export interface ChosenFont {
  font: TextFont | null
  /** why there is no font, once that is known */
  error: string | null
  loading: boolean
}

/** The font with this id, opened in the background. An empty id means none is wanted. */
export function useChosenFont(id: string): ChosenFont {
  const open = useFonts((s) => s.open)
  const [state, setState] = useState<ChosenFont & { id: string }>({ id: '', font: null, error: null, loading: false })
  useEffect(() => {
    if (id === '') return
    let cancelled = false
    setState((s) => (s.id === id && s.font ? s : { id, font: null, error: null, loading: true }))
    open(id)
      .then((font) => !cancelled && setState({ id, font, error: null, loading: false }))
      .catch((e: unknown) => !cancelled && setState({ id, font: null, error: e instanceof Error ? e.message : String(e), loading: false }))
    return () => {
      cancelled = true
    }
  }, [id, open])
  if (id === '' || state.id !== id) return { font: null, error: null, loading: id !== '' }
  return { font: state.font, error: state.error, loading: state.loading }
}
