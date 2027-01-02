/** The app around a frame's page, with an update of its own that waits for the person, or did not go. */
import type { AppSettings, AppUpdate } from '@localix-code/ui'

const none = () => undefined
const TO = '0.24.0'

export function updatingApp(how: string): AppSettings {
  const app: AppUpdate =
    how === 'failed'
      ? { state: 'failed', to: TO, why: 'The disk has no room for it.' }
      : { state: 'ready', to: TO }
  const state = {
    version: '0.23.0',
    app,
    checking: false,
    checked: 0,
    error: null,
    signed: true,
    finish: 'restart',
  } as const
  return {
    version: state.version,
    device: '',
    haptics: false,
    open: none,
    updates: {
      subscribe: () => none,
      snapshot: () => state,
      check: () => Promise.resolve(),
      updateApp: () => Promise.resolve(),
    },
  }
}
