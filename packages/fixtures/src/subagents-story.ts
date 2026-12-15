/**
 * A turn that launched subagents, for their cards, layer, strip and the background strip: an
 * explorer left running in the background, a planner that launched a nested reviewer and is
 * done with a report, steps inside each, and two pieces of background work (a dev server's
 * terminal and a watching tool). `?story=subagents`.
 */
import type { BackgroundWork, Item, SubagentView } from '@localix-code/contracts'

import { CWD, terminal, text, tool, user } from './fixtures.ts'

const mine = <T extends Item>(item: T, subagent: string): T => ({ ...item, subagent })

function launches(at: (s: number) => number): Item[] {
  return [
    tool('L1', {
      title: 'Explore the sync package',
      tool: 'think',
      status: 'completed',
      cancellable: true,
      startedAt: at(2),
      endedAt: at(3),
    }),
    tool('L2', {
      title: 'Plan the retry change',
      tool: 'think',
      startedAt: at(3),
      endedAt: at(40),
    }),
  ]
}

function steps(at: (s: number) => number): Item[] {
  return [
    mine(
      tool('x1', {
        title: 'Read src/sync/retry.ts',
        tool: 'read',
        startedAt: at(4),
        endedAt: at(5),
      }),
      'L1',
    ),
    mine(
      tool('x2', {
        title: 'Search withRetry',
        tool: 'search',
        startedAt: at(6),
        endedAt: null,
        status: 'running',
      }),
      'L1',
    ),
    mine(
      tool('p1', {
        title: 'Read src/sync/client.ts',
        tool: 'read',
        startedAt: at(5),
        endedAt: at(6),
      }),
      'L2',
    ),
    mine(
      tool('L3', { title: 'Review the plan', tool: 'think', startedAt: at(10), endedAt: at(30) }),
      'L2',
    ),
    mine(
      tool('r1', {
        title: 'Read src/sync/options.ts',
        tool: 'read',
        startedAt: at(12),
        endedAt: at(13),
      }),
      'L3',
    ),
    mine(text('r2', 'The cap should come from the options, not a constant.'), 'L3'),
    mine(text('p2', 'Plan: cap the wait with `maxMs`, add jitter, keep five attempts.'), 'L2'),
  ]
}

function subagents(at: (s: number) => number): SubagentView[] {
  return [
    {
      id: 'L1',
      name: 'explore',
      title: 'Explore the sync package',
      phase: 'running',
      background: true,
      parent: null,
      startedAt: at(2),
      endedAt: null,
      report: null,
      stop: 'call',
    },
    {
      id: 'L2',
      name: 'plan',
      title: 'Plan the retry change',
      phase: 'done',
      background: false,
      parent: null,
      startedAt: at(3),
      endedAt: at(40),
      report:
        'Cap the wait with `options.maxMs`, add half jitter, keep five attempts. One file: `src/sync/retry.ts`.',
      stop: 'call',
    },
    {
      id: 'L3',
      name: 'review',
      title: 'Review the plan',
      phase: 'waiting',
      background: false,
      parent: 'L2',
      startedAt: at(10),
      endedAt: null,
      report: null,
      stop: 'session',
    },
  ]
}

function background(at: (s: number) => number): BackgroundWork[] {
  return [
    {
      kind: 'terminal',
      id: 'term-dev',
      tool: 'bg1',
      title: 'bun run dev',
      lastLine: 'ready in 412 ms on http://localhost:5199',
      stoppable: true,
      startedAt: at(20),
    },
    {
      kind: 'tool',
      id: 'bg2',
      tool: 'bg2',
      title: 'Watch src/sync for changes',
      lastLine: '3 files changed',
      stoppable: false,
      startedAt: at(25),
    },
  ]
}

/** The session's items, subagents and background work, `now` the moment the page opened. */
export function subagentTurn(now: number) {
  const at = (seconds: number) => now - 120_000 + seconds * 1000
  const items: Item[] = [
    user('u1', 'Plan the retry change, and look around the sync package meanwhile.', at(0)),
    ...launches(at),
    ...steps(at),
    tool('bg1', {
      title: 'Run the dev server',
      tool: 'execute',
      status: 'running',
      body: [
        terminal('bun run dev', 'vite v8\n\n  ready in 412 ms on http://localhost:5199\n', null),
      ],
      startedAt: at(20),
      endedAt: null,
    }),
    text(
      'a1',
      `The planner is done; the explorer keeps reading ${CWD.split('/').pop() ?? ''} in the background.`,
    ),
  ]
  return { items, subagents: subagents(at), background: background(at) }
}
