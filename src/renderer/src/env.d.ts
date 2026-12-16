/// <reference types="vite/client" />
import type { DesktopApi } from '../../shared/api'

declare global {
  interface Window {
    /** Present when running inside the desktop app; absent in a browser. */
    desktop?: DesktopApi
  }
}

export {}
