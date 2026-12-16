import { CupSoda, type LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'
import { TaperedTumblerTool } from '../tools/tapered-tumbler/TaperedTumblerTool'

export interface ToolDefinition {
  id: string
  name: string
  /** short label for the sidebar */
  short: string
  description: string
  icon: LucideIcon
  component: ComponentType
}

/**
 * Every tool in the app. To add one, create a folder under tools/ and add an
 * entry here; the sidebar and routing pick it up.
 */
export const TOOLS: ToolDefinition[] = [
  {
    id: 'tapered-tumbler',
    name: 'Tapered tumbler',
    short: 'Tumbler',
    description: 'Correct artwork for engraving on tapered tumblers with a rotary.',
    icon: CupSoda,
    component: TaperedTumblerTool
  }
]
