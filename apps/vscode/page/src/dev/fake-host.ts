/**
 * A stand-in for the extension on the dev page: answers the page's intents the way the core
 * would (`fake-turns.ts`, `fake-session.ts`), so the ui can be used by hand in a browser, and
 * plays a story's timeline.
 */
import type { HostMessage, Intent, ViewState } from '@localix-code/contracts'

import type { FakeContext, Handlers } from './fake-context.ts'
import { linkHandlers } from './fake-links.ts'
import { modelHandlers } from './fake-models.ts'
import { pickHandlers } from './fake-pick.ts'
import { sessionHandlers } from './fake-session.ts'
import { turnHandlers } from './fake-turns.ts'
import type { Beat } from '@localix-code/fixtures'

export interface FakeHost {
  readonly handle: (intent: Intent) => void
  readonly play: (beats: readonly Beat[]) => void
}

export function createFakeHost(
  send: (message: HostMessage) => void,
  read: () => ViewState,
): FakeHost {
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const context: FakeContext = {
    ops: (list) => send({ type: 'ops', ops: list }),
    send,
    read,
    later: (ms, run) => {
      const timer = setTimeout(() => {
        timers.delete(timer)
        run()
      }, ms)
      timers.add(timer)
    },
    stopAll: () => {
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
    },
  }
  const turns = turnHandlers(context)
  const handlers: Handlers = {
    ...turns,
    ...sessionHandlers(context, (intent) => turns.prompt?.(intent)),
    ...linkHandlers(context),
    ...pickHandlers(context),
    ...modelHandlers(context),
  }
  return {
    play: (beats) => {
      for (const beat of beats) context.later(beat.at, () => context.ops(beat.ops))
    },
    handle: (intent) => {
      const handler = handlers[intent.type] as ((intent: Intent) => void) | undefined
      handler?.(intent)
    },
  }
}
