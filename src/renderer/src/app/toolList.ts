/**
 * What the tool bar shows, and finding a tool by typing. Plain functions of the tool list and of
 * what the user chose (pinned, hidden and folded), so they can be tested without a window.
 */

export interface ListedTool {
  id: string
  group: string
  name: string
  short: string
  description: string
}

export interface ListedGroup {
  id: string
  name: string
}

/** What the user chose about the tool bar. */
export interface BarChoices {
  /** tools kept at the top of the bar, in this order */
  pinned: string[]
  /** tools left out of the bar; they are still in the menu and found by name */
  hidden: string[]
  /** groups folded away */
  folded: string[]
}

export type RailEntry<T extends ListedTool> =
  | { kind: 'group'; id: string; name: string; folded: boolean; /** how many tools it holds while folded */ count: number }
  | { kind: 'tool'; tool: T; pinned: boolean }

/** The id of the group of pinned tools, which is not one of the tool groups. */
export const PINNED_GROUP = 'pinned'

/**
 * The tool bar from top to bottom: the pinned tools under a heading of their own, then every
 * group that has a tool to show, each under its heading. A folded group shows only its heading.
 * The tool on screen is always shown, even when it is hidden or its group is folded, so the bar
 * never loses track of where the user is.
 */
export function railEntries<T extends ListedTool>(tools: T[], groups: ListedGroup[], choices: BarChoices, activeId: string): RailEntry<T>[] {
  const byId = new Map(tools.map((t) => [t.id, t]))
  const pinned = choices.pinned.map((id) => byId.get(id)).filter((t): t is T => !!t)
  const pinnedIds = new Set(pinned.map((t) => t.id))
  const hidden = new Set(choices.hidden)
  const folded = new Set(choices.folded)
  const out: RailEntry<T>[] = []
  const section = (id: string, name: string, members: T[], pinnedHere: boolean): void => {
    const shown = members.filter((t) => !hidden.has(t.id) || t.id === activeId)
    if (shown.length === 0) return
    const isFolded = folded.has(id)
    out.push({ kind: 'group', id, name, folded: isFolded, count: shown.length })
    for (const tool of shown) if (!isFolded || tool.id === activeId) out.push({ kind: 'tool', tool, pinned: pinnedHere })
  }
  section(PINNED_GROUP, 'Pinned', pinned, true)
  for (const group of groups) {
    section(
      group.id,
      group.name,
      tools.filter((t) => t.group === group.id && !pinnedIds.has(t.id)),
      false
    )
  }
  return out
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/**
 * The tools that match what was typed, best first. Every word typed has to begin a word of the
 * tool's name, short name, group or description ("star" finds Star map, "qr" finds the tumbler
 * tool by its description). A match in the name counts most. Nothing typed lists every tool.
 */
export function findTools<T extends ListedTool>(tools: T[], groups: ListedGroup[], typed: string): T[] {
  const asked = words(typed)
  if (asked.length === 0) return [...tools]
  const groupName = new Map(groups.map((g) => [g.id, g.name]))
  const scored: { tool: T; score: number; index: number }[] = []
  tools.forEach((tool, index) => {
    const name = words(`${tool.name} ${tool.short}`)
    const rest = words(`${groupName.get(tool.group) ?? ''} ${tool.description}`)
    let score = 0
    for (const word of asked) {
      if (name.some((w) => w === word)) score += 4
      else if (name.some((w) => w.startsWith(word))) score += 3
      else if (rest.some((w) => w.startsWith(word))) score += 1
      else return
    }
    // the name itself starting with what was typed comes first
    if (words(tool.name)[0]?.startsWith(asked[0])) score += 2
    scored.push({ tool, score, index })
  })
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((s) => s.tool)
}

/**
 * Choices read back from storage: lists of names, each once. Names of tools or groups that no
 * longer exist are kept, and simply match nothing.
 */
export function cleanChoices(saved: unknown): BarChoices {
  const s = (saved ?? {}) as Partial<Record<keyof BarChoices, unknown>>
  const names = (list: unknown): string[] => (Array.isArray(list) ? [...new Set(list.filter((x): x is string => typeof x === 'string'))] : [])
  return { pinned: names(s.pinned), hidden: names(s.hidden), folded: names(s.folded) }
}
