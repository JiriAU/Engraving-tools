import { CupSoda } from 'lucide-react'
import { TumblerAppSettings } from '../tools/tapered-tumbler/AppSettings'
import { tumblerProject } from '../tools/tapered-tumbler/project'
import { TaperedTumblerTool } from '../tools/tapered-tumbler/TaperedTumblerTool'
import type { ToolDefinition } from './tool'

export type { ToolDefinition } from './tool'

/**
 * Every tool in the app. To add one, create a folder under tools/ and add an
 * entry here; the sidebar, the File menu and the Settings window pick it up.
 */
export const TOOLS: ToolDefinition[] = [
  {
    id: 'tapered-tumbler',
    name: 'Tapered tumbler',
    short: 'Tumbler',
    description: 'Correct artwork for engraving on tapered tumblers with a rotary.',
    icon: CupSoda,
    component: TaperedTumblerTool,
    project: tumblerProject,
    settings: TumblerAppSettings
  }
]
