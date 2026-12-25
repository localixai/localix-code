/**
 * What an app adds to the Web's one Settings page (`AppSettings`), the same on every system its
 * shell runs on: its own updates through the shell's `update_*` commands
 * (`src/host/app-updates.ts`), the hand's touches where the shell plays them, About's links opened
 * outside the app. Each system gives its shell (`phone.tsx`, `this-computer-window.tsx`).
 */
import { consoleLog } from '@localix-code/runtime'
import type { AppSettings } from '@localix-code/ui'

import type { ShellCalls } from '../src/host/platform/port.ts'
import { shellUpdates } from '../src/host/app-updates.ts'

export interface OwnedAppSettings {
  readonly app: AppSettings
  readonly dispose: () => void
}

export async function appSettings(deps: {
  readonly shell: ShellCalls
  readonly browse: (url: string) => Promise<void>
  readonly haptics: boolean
}): Promise<OwnedAppSettings> {
  const updates = shellUpdates(deps.shell)
  // The app runs without its updates' state: Settings then shows no Updates.
  const loaded = await updates.load().then(
    () => true,
    (error: unknown) => {
      updates.dispose()
      consoleLog.warn(`the app's updates: ${String(error)}`)
      return false
    },
  )
  return {
    app: {
      version: updates.snapshot()?.version ?? '',
      updates: loaded ? updates : null,
      haptics: deps.haptics,
      device: navigator.userAgent,
      open: (url) =>
        void deps
          .browse(url)
          .catch((error: unknown) => consoleLog.warn(`${url}: ${String(error)}`)),
    },
    dispose: () => updates.dispose(),
  }
}
