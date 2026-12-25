/**
 * The chat's queue in the dock, a story per way it stands: going on by itself behind a turn, and
 * waiting for the person after a stop, a failed turn and a restart, with a prompt that may have
 * been sent already, and with one localixd has not said it has.
 */
import type { HeldReason, QueuedPrompt, SessionView } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'

import { listState, must, session, terminal, tool } from './fixtures.ts'
import { chainItems, TEST_OUTPUT } from './scenes.ts'
import type { Story } from './story-types.ts'

const waits = (key: string, text: string): QueuedPrompt => ({
  key: must(promptKey(key)),
  parts: [{ kind: 'text', text }],
  state: 'waiting',
  editable: true,
})

const FIRST = waits('k1', 'Then update the README with the new options')
const SECOND = waits('k2', 'And add a test for the cap')

/** How the turn before a queue that waits for the person ended. */
const ENDED: Readonly<Record<HeldReason, string>> = {
  cancelled: 'cancelled',
  error: 'error',
  restarted: 'cancelled',
}

function queueStory(now: number, held: HeldReason | null, queue: readonly QueuedPrompt[]): Story {
  const turn: SessionView['turn'] = {
    state: held === null ? 'running' : 'idle',
    since: now - 9000,
    stopReason: held === null ? null : ENDED[held],
  }
  const tests = tool('run1', {
    title: 'Run tests',
    tool: 'execute',
    status: held === null ? 'running' : 'failed',
    body: [terminal('bun test', TEST_OUTPUT.slice(0, 200), null)],
    startedAt: now - 8000,
    endedAt: held === null ? null : now - 9000,
  })
  const view = session('s1', [...chainItems(now), tests], { turn, queue, queueHeld: held })
  return {
    state: { ...listState(now), open: { [view.id]: view } },
    route: { kind: 'session', session: view.id },
    beats: [],
  }
}

export const QUEUE_STORIES = {
  queue: (now: number) => queueStory(now, null, [FIRST]),
  'queue-putting': (now: number) =>
    queueStory(now, null, [FIRST, { ...SECOND, state: 'putting', editable: false }]),
  'queue-held': (now: number) => queueStory(now, 'cancelled', [FIRST, SECOND]),
  'queue-failed': (now: number) => queueStory(now, 'error', [FIRST, SECOND]),
  'queue-restarted': (now: number) => queueStory(now, 'restarted', [FIRST, SECOND]),
  'queue-unsure': (now: number) =>
    queueStory(now, 'restarted', [{ ...FIRST, state: 'unsure' }, SECOND]),
}
