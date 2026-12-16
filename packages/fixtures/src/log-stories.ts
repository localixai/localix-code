/**
 * The daemon's log on the machine's page, in each state it is drawn in (TERM-137): a short log as
 * it comes (followed, a warning and an error marked, a line that was not an event); a long one
 * over midnight, where the day turns, with a line longer than any window; an empty one still
 * being read, and one that holds nothing; and one whose earliest lines were not kept.
 */
import type { LogLineView, LogView } from '@localix-code/contracts'

import { agentsStory } from './agents-base.ts'
import { ACCOUNTS, machineAt } from './agents-stories.ts'
import type { Story } from './story-types.ts'

/** The machine's page with `log` open on it. */
function withLog(now: number, log: LogView): Story {
  const story = agentsStory(now, ACCOUNTS)
  return { ...story, state: { ...story.state, machine: machineAt(now), log }, screen: 'daemon' }
}

const stamp = (now: number) => (ago: number) => new Date(now - ago * 1000).toISOString()

function shortLog(now: number): readonly LogLineView[] {
  const at = stamp(now)
  return [
    { at: at(40), level: 'info', event: 'daemon.started', fields: { version: '0.9.0' } },
    { at: at(39), level: 'info', event: 'store.opened', fields: { format: '7' } },
    { at: at(30), level: 'info', event: 'client.connected', fields: { device: 'vscode' } },
    { at: at(22), level: 'warn', event: 'harness.slow_start', fields: { harness: 'codex' } },
    { at: at(9), level: 'info', event: 'session.created', fields: { harness: 'claude' } },
    { at: null, level: null, event: 'a line that was not an event', fields: {} },
    { at: at(2), level: 'error', event: 'link.lost', fields: { retry_in: '5s' } },
  ]
}

/** Events a busy machine writes, in turn. */
const BUSY = [
  ['info', 'session.prompt', { session: 's-41', parts: '3' }],
  ['info', 'terminal.opened', { terminal: 'zsh', cols: '120', rows: '32' }],
  ['info', 'files.watch', { root: '/Users/dev/code/shop', changed: '2' }],
  ['warn', 'harness.retry', { harness: 'codex', attempt: '2' }],
  ['info', 'session.update', { session: 's-41', kind: 'tool_call' }],
] as const

/** Two hundred lines from late yesterday to now, one far longer than a window is wide. */
function longLog(now: number): readonly LogLineView[] {
  const midnight = new Date(now)
  midnight.setHours(0, 0, 0, 0)
  const start = midnight.getTime() - 20 * 60 * 1000
  const step = Math.max(1, Math.floor((now - start) / 200))
  const lines: LogLineView[] = Array.from({ length: 200 }, (_, index) => {
    const [level, event, fields] = BUSY[index % BUSY.length] ?? BUSY[0]
    return { at: new Date(start + index * step).toISOString(), level, event, fields }
  })
  lines.splice(120, 0, {
    at: new Date(start + 120 * step).toISOString(),
    level: 'error',
    event: 'relay.refused',
    fields: {
      reason:
        'the access token was refused by the relay because its audience names another service',
      url: 'wss://relay.localix.ai/relay/v1/machines/m-7f3c2a9e41/link?resume=1&cursor=8812734',
    },
  })
  return lines
}

export const LOG_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  'daemon-log': (now) => withLog(now, { following: true, missed: 0, lines: shortLog(now) }),
  'daemon-log-long': (now) => withLog(now, { following: true, missed: 0, lines: longLog(now) }),
  'daemon-log-reading': (now) => withLog(now, { following: true, missed: 0, lines: [] }),
  'daemon-log-empty': (now) => withLog(now, { following: false, missed: 0, lines: [] }),
  'daemon-log-missed': (now) =>
    withLog(now, { following: true, missed: 1840, lines: shortLog(now) }),
}
