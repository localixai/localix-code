/**
 * The dev page's main story on a timeline: the agent thinks, reads and searches, edits a file (a
 * diff), runs the tests (a terminal whose output streams in and fails), moves its plan along, and
 * streams its answer; then the turn ends with suggested prompts.
 */
import type { PlanEntryView, SessionView, ViewOp } from '@localix-code/contracts'

import { CWD, iid, sid, terminal, text, thought, tool } from './fixtures.ts'
import { editBody, REPLY, TEST_OUTPUT } from './scenes.ts'
import type { Beat } from './story-types.ts'

const S1 = sid('s1')
const RETRY = `${CWD}/src/sync/retry.ts`
const THOUGHT =
  'The retry helper sleeps a fixed 500 ms. I should read it and its callers first, then switch to an exponential delay with a cap and some jitter so clients do not retry in lockstep.'
const STEPS = [
  'Read the retry helper and its callers',
  'Back off exponentially with jitter',
  'Run the sync tests',
  'Report what changed',
]

/** `markdown` appended to item `id` three words at a time from `start`, every `step` ms. */
function streamText(id: string, markdown: string, start: number, step = 45): Beat[] {
  const words = markdown.match(/\S+\s*/g) ?? []
  const beats: Beat[] = []
  for (let at = 0; at < words.length; at += 3) {
    const op: ViewOp = {
      op: 'item.append',
      session: S1,
      id: iid(id),
      text: words.slice(at, at + 3).join(''),
      terminal: null,
    }
    beats.push({ at: start + (at / 3) * step, ops: [op] })
  }
  return beats
}

const put = (at: number, item: SessionView['items'][number]): Beat => ({
  at,
  ops: [{ op: 'item.put', session: S1, item }],
})
const meta = (at: number, fields: Partial<SessionView>): Beat => ({
  at,
  ops: [{ op: 'session.meta', id: S1, meta: fields }],
})

function plan(done: number): PlanEntryView[] {
  return STEPS.map((entry, index) => ({
    text: entry,
    status: index < done ? 'completed' : index === done ? 'in_progress' : 'pending',
    priority: 'medium',
  }))
}

function thinking(t0: number): Beat[] {
  return [
    meta(0, { turn: { state: 'running', since: t0, stopReason: null }, plan: plan(0) }),
    put(100, thought('th1', '', t0 + 100, null)),
    ...streamText('th1', THOUGHT, 200, 60),
    put(1900, thought('th1', THOUGHT, t0 + 100, t0 + 1900)),
  ]
}

function reading(t0: number): Beat[] {
  const read = {
    title: 'Read retry.ts',
    tool: 'read' as const,
    locations: [{ path: RETRY, line: null }],
    startedAt: t0 + 2000,
  }
  const edit = tool('edit1', {
    title: 'Edit retry.ts',
    tool: 'edit',
    status: 'running',
    locations: [{ path: RETRY, line: 17 }],
    startedAt: t0 + 3200,
    endedAt: null,
  })
  return [
    put(2000, tool('read1', { ...read, status: 'running', endedAt: null })),
    put(2500, tool('read1', { ...read, endedAt: t0 + 2400 })),
    put(
      2600,
      tool('grep1', {
        title: 'Search',
        tool: 'search',
        input: '{\n  "pattern": "withRetry\\\\("\n}',
        startedAt: t0 + 2600,
        endedAt: t0 + 3000,
      }),
    ),
    meta(3100, { plan: plan(1) }),
    put(3200, edit),
    put(4600, { ...edit, status: 'completed', body: [editBody()], endedAt: t0 + 4600 }),
  ]
}

function testing(t0: number): Beat[] {
  const run = tool('run1', {
    title: 'Run tests',
    tool: 'execute',
    status: 'running',
    body: [terminal('bun test src/sync', '', null)],
    startedAt: t0 + 5200,
    endedAt: null,
    cancellable: true,
  })
  const lines = TEST_OUTPUT.split('\n')
  const appends = lines.map((line, index): Beat => ({
    at: 5400 + index * 160,
    ops: [{ op: 'item.append', session: S1, id: iid('run1'), text: `${line}\n`, terminal: 't-17' }],
  }))
  const done = {
    ...run,
    status: 'failed' as const,
    cancellable: false,
    body: [terminal('bun test src/sync', `${TEST_OUTPUT}\n`, 1)],
    endedAt: t0 + 7400,
  }
  return [
    meta(5100, { plan: plan(2) }),
    put(5200, run),
    ...appends,
    put(5500 + lines.length * 160, done),
  ]
}

function answering(t0: number): Beat[] {
  return [
    meta(7600, { plan: plan(3) }),
    put(7700, text('ans1', '', true)),
    ...streamText('ans1', REPLY, 7800),
    put(11_000, text('ans1', REPLY, false)),
    meta(11_100, {
      turn: { state: 'idle', since: t0 + 11_100, stopReason: 'end_turn' },
      plan: plan(4),
      suggestions: ['Apply the fix and rerun the tests', 'Show me the callers'],
    }),
  ]
}

export function streamBeats(now: number): Beat[] {
  return [...thinking(now), ...reading(now), ...testing(now), ...answering(now)]
}
