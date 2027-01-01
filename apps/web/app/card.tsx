/**
 * The small window's page (`index.html?card=1`), the window over other apps: the ui's own page of it, in
 * the person's look, over this computer's localixd and the shell's way to other apps. It is a second
 * window of Localix Code, with the same settings and the same chats. No account, no project's window
 * and no errors sent: it holds what the person has in another app, and lives as the shell shows it.
 */
import { applyPreferences, followOtherWindows } from '@localix-code/ui'

import { currentPlatform, startCardPlatform } from '../src/host/platform/index.ts'
import { followGround } from '../src/host/platform/tauri-ground.ts'
import type { SpotShell } from '../src/host/platform/tauri-spot.ts'
import { startSpot } from '../src/host/spot/spot-window.ts'

export function startCard(root: HTMLElement, shell: SpotShell): void {
  // The document is clear round the window (`page.css`), and its width says nothing of the screen,
  // so no phone's type and layout.
  const { dataset } = document.documentElement
  dataset['card'] = ''
  dataset['frame'] = ''
  applyPreferences()
  followOtherWindows()
  followGround(shell.look)
  const platform = currentPlatform()
  startCardPlatform(platform)
  const { thisMachine } = platform
  if (thisMachine === null) throw new Error('this computer has no localixd to reach')
  startSpot(root, shell, thisMachine.connect)
}
