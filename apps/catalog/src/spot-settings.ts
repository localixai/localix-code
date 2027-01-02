/** The states the small window's section of Settings is drawn in, and a shell that has such a window and does nothing. */
import type { setSmallWindow } from '@localix-code/ui'

const none = () => undefined

export const NO_SHELL: Parameters<typeof setSmallWindow>[0] = {
  there: () => Promise.resolve({ before: false }),
  hear: () => none,
  on: none,
  full: none,
  open: none,
  now: none,
}

export interface SettingsFrame {
  readonly label: string
  /** It is on, as the person has it. */
  readonly on: boolean
}

export const SETTINGS: Readonly<Record<string, SettingsFrame>> = {
  'settings-off': { label: 'Settings, the small window off', on: false },
  'settings-on': { label: 'Settings, the small window', on: true },
}
