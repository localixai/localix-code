/** The states the small window's section of Settings is drawn in. */

export interface SettingsFrame {
  readonly label: string
  /** It is on, as the person has it. */
  readonly on: boolean
}

export const SETTINGS: Readonly<Record<string, SettingsFrame>> = {
  'settings-off': { label: 'Settings, the small window off', on: false },
  'settings-on': { label: 'Settings, the small window', on: true },
}
