/// <reference types="vite/client" />
import type { DesktopApi } from '../../shared/api'

declare global {
  /** The version in package.json, put in when the app is built. */
  const __APP_VERSION__: string

  interface Window {
    /** Present when running inside the desktop app; absent in a browser. */
    desktop?: DesktopApi
  }
}

export {}
