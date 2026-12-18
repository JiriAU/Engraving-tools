import { CupSoda, NotebookPen, Ruler } from 'lucide-react'
import { KerfGaugeTool } from '../tools/kerf-gauge/KerfGaugeTool'
import { SettingsLogTool } from '../tools/settings-log/SettingsLogTool'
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
  },
  {
    id: 'kerf-gauge',
    name: 'Kerf test and fit gauge',
    short: 'Kerf',
    description: 'Measure how much the laser burns away in a material, and save it for tools that cut joints.',
    icon: Ruler,
    component: KerfGaugeTool
  },
  {
    id: 'settings-log',
    name: 'Settings log',
    short: 'Log',
    description: 'A notebook of laser settings you have tried, on what, and how they came out.',
    icon: NotebookPen,
    component: SettingsLogTool
  }
]
