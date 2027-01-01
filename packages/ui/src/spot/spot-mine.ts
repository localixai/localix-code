/**
 * What the drawn window asks for that is the window's own to answer, where in Localix Code it is the
 * page's: a message is of the app it goes from, and another agent's model begins a chat that stands here.
 */
import type { Intent, DraftPart } from '@localix-code/contracts'

import type { SpotNow } from './spot-port.ts'

export type Mine = {
  readonly [T in Intent['type']]?: (intent: Extract<Intent, { type: T }>) => void
}

interface Window {
  readonly send: (parts: readonly DraftPart[]) => void
  readonly anew: (of: Pick<SpotNow, 'harness' | 'options'>) => void
}

export const mineOf = (window: Window): Mine => ({
  prompt: ({ parts }) => window.send(parts),
  'session.new': ({ model, harness }) => {
    if (model === null) return
    const { option, value } = model
    window.anew({ harness, options: [{ option, value }] })
  },
})
