/**
 * The project file: a JSON text that says which tool it belongs to and carries
 * that tool's data. The tool decides what its data is.
 */

import { PROJECT_FORMAT } from '../../../shared/api'

export { PROJECT_FORMAT }
/** Raised when the file changes in a way older versions of the app cannot read. */
export const PROJECT_VERSION = 1

export interface ProjectContent {
  /** id of the tool the project was made with */
  tool: string
  data: unknown
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

export function writeProjectFile(content: ProjectContent, appVersion: string, now = new Date()): string {
  return JSON.stringify(
    {
      format: PROJECT_FORMAT,
      version: PROJECT_VERSION,
      app: appVersion,
      saved: now.toISOString(),
      tool: content.tool,
      data: content.data
    },
    null,
    1
  )
}

/** Throws with a message for the user when the text is not a project this app can open. */
export function readProjectFile(text: string): ProjectContent {
  let parsed: unknown
  try {
    parsed = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    throw new Error('This is not an Engraving Tools project file.')
  }
  if (!isRecord(parsed) || parsed.format !== PROJECT_FORMAT) throw new Error('This is not an Engraving Tools project file.')
  if (typeof parsed.version !== 'number' || parsed.version > PROJECT_VERSION) {
    throw new Error('This project was saved by a newer version of Engraving Tools. Update the app to open it.')
  }
  if (typeof parsed.tool !== 'string' || !isRecord(parsed.data)) throw new Error('This project file is damaged.')
  return { tool: parsed.tool, data: parsed.data }
}
