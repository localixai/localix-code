/**
 * How long a press, a key or a move sent to a tab waits for Chrome's word that the page heard it.
 * That word comes from the page: one that draws nothing (a tab behind another) or works on without
 * a pause may never give it, and the agent's call would wait with it.
 */
import type { Send } from './debug.ts'
import { field } from './field.ts'
import { bounded } from './probe-link.ts'

/** A page that is only slow answers sooner, on a busy laptop too. */
const HEARD_MS = 5000

/** What the agent is told: it was sent, and whether it did anything is the page's to show. */
export const UNHEARD =
  'the page did not say it heard this in time: it may be busy. Read the page before you try again, since it may have been done'

/** The inputs that change nothing by being made twice. */
const AGAIN: ReadonlySet<unknown> = new Set(['mouseMoved'])

/** `send` with every input bounded: a move, which changes nothing by being made twice, is sent once
 *  more before the call fails. */
export function heardInput(send: Send, ms: number = HEARD_MS): Send {
  return async (method, ...params) => {
    if (!method.startsWith('Input.dispatch')) return send(method, ...params)
    for (let left = AGAIN.has(field(params[0], 'type')) ? 2 : 1; left > 0; left--) {
      try {
        return await bounded(send(method, ...params), ms, UNHEARD)
      } catch (error) {
        if (left === 1 || !(error instanceof Error) || error.message !== UNHEARD) throw error
      }
    }
    throw new Error(UNHEARD)
  }
}
