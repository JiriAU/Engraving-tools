/** Names in bulk inside the tumbler tool: the settings as the text code wants them. */

import type { NameStyle } from '../../core/text/names'
import type { Settings } from './store'

export { type ChosenFont, useChosenFont } from '../../app/fonts'

export function nameStyle(n: Settings['names']): NameStyle {
  return { capHeight: n.capHeight, second: n.second, secondHeight: n.secondHeight, dx: n.dx, dy: n.dy, maxWidth: n.maxWidth, rule: n.rule }
}
