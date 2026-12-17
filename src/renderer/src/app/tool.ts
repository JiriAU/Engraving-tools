import type { LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'

/** How a tool takes part in saving and opening project files. */
export interface ToolProject {
  /** What a project file holds for this tool. Must survive JSON. */
  write(): unknown
  /**
   * Put a saved project in place of what is on screen. Throws when the data
   * cannot be used at all, and then leaves everything as it was. Resolves to
   * the parts that could not be read, as sentences for the user.
   */
  read(data: unknown): Promise<string[]>
  /** Back to a project nobody has touched. */
  clear(): void
  /** A text that changes whenever the project's content does. */
  key(): string
  /** The key of a project nobody has touched. */
  blankKey(): string
  /** Call `onChange` whenever the key may have changed. Returns the function that stops it. */
  watch(onChange: () => void): () => void
  /** A file name to offer for a project that has none yet, without the ending. */
  suggestName(): string
}

export interface ToolDefinition {
  id: string
  name: string
  /** short label for the sidebar */
  short: string
  description: string
  icon: LucideIcon
  component: ComponentType
  /** Present when the tool's work can be saved as a project. */
  project?: ToolProject
  /** The tool's part of the Settings window: what stays the same for every project. */
  settings?: ComponentType
}
