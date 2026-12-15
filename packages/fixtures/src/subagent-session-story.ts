/**
 * A subagent that runs as its own ACP v2 session, as one recorded turn sent it: no launching call
 * in the chat, its task as its first item, its steps its own, Stop by its session.
 */
import type { Item, SubagentView } from '@localix-code/contracts'

import { text, tool, user } from './fixtures.ts'

const CHILD = 'a642484ba0b2d4eda'

const mine = <T extends Item>(item: T): T => ({ ...item, subagent: CHILD })

/** The chat's items and its one subagent session, `now` the moment the page opened. */
export function subagentSessionTurn(now: number) {
  const at = (seconds: number) => now - 60_000 + seconds * 1000
  const items: Item[] = [
    user('u1', 'Find where the retry is configured, with a subagent.', at(0)),
    mine(
      user('task', 'Find where the retry options are read and report the file and line.', at(2)),
    ),
    mine(
      tool('s1', {
        title: 'Search maxMs',
        tool: 'search',
        startedAt: at(3),
        endedAt: at(4),
      }),
    ),
    mine(
      tool('s2', {
        title: 'Read src/sync/options.ts',
        tool: 'read',
        status: 'running',
        startedAt: at(5),
        endedAt: null,
      }),
    ),
    text('a1', 'A subagent is looking for it.'),
  ]
  const subagents: SubagentView[] = [
    {
      id: CHILD,
      name: 'general-purpose',
      title: 'Find the retry options',
      phase: 'running',
      background: false,
      parent: null,
      startedAt: at(2),
      endedAt: null,
      report: null,
      stop: 'session',
    },
  ]
  return { items, subagents, background: [] }
}
