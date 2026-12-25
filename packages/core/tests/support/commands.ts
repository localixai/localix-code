/**
 * Random runs of the core for its properties: the daemon's messages from the protocol page,
 * answers (or refusals) to whatever request is pending, the process ending, coming back and
 * greeting, and the pages' intents. A command is plain data so fast-check can shrink a failing run.
 */
import { askId, harnessId, itemId, promptKey } from '@localix-code/contracts'
import * as fc from 'fast-check'

import type { Driver } from './driver.ts'
import { must, SID, VIEW } from './driver.ts'
import {
  ANSWER_CHUNK,
  CREATED,
  DELETED,
  ECHO,
  HISTORY_RESULT,
  IDLE,
  initResult,
  LINK,
  LINK_DONE,
  LIST_RESULT,
  NEW_RESULT,
  PERMISSION,
  REPLAY_COMPLETE,
  REPLAYED_USER,
  PAGE_RESULT,
  RUNNING,
  update,
  USAGE_RESULT,
} from './fixtures.ts'
import { greeted } from './wire.ts'

/** An update as the daemon sends it to a client that watches: every one has its cursor. */
const live = (body: Record<string, unknown>): string =>
  update(body, { 'ai.localix/cursor': 'Kq3vX9mT2bLw:8' })

/** A subagent launched, its own steps and text, its report and end; background work listed. */
const SUBAGENT_LINES = [
  live({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'task',
    title: 'Explore',
    status: 'in_progress',
    _meta: { 'ai.localix/subagent': { launch: { name: 'explore' }, background: true } },
  }),
  live({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'th',
    content: { type: 'text', text: 'sub' },
    _meta: { 'ai.localix/subagent': { parent: 'task' } },
  }),
  live({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'step',
    status: 'completed',
    _meta: { 'ai.localix/subagent': { parent: 'task', report: 'done' } },
  }),
  live({ sessionUpdate: 'tool_call_update', toolCallId: 'task', status: 'completed' }),
  live({
    sessionUpdate: 'state_update',
    state: 'running',
    background: [
      { type: 'terminal', terminalId: 't1' },
      { type: 'tool_call', toolCallId: 'task' },
    ],
  }),
  live({ sessionUpdate: 'terminal_update', terminalId: 't1', exitStatus: { exitCode: 0 } }),
]

/** localixd tells the chat's queue: these prompts, and why it stands. */
const queueLine = (prompts: readonly { key: string; state: string }[], reason?: string) =>
  JSON.stringify({
    jsonrpc: '2.0',
    method: '_ai.localix/queue/changed',
    params: {
      sessionId: SID,
      queue: {
        prompts: prompts.map((each) => ({
          ...each,
          prompt: [{ type: 'text', text: each.key }],
          at: 1,
        })),
        stands: 1,
        ...(reason === undefined ? {} : { held: { reason } }),
      },
    },
  })

const LINES = [
  ANSWER_CHUNK,
  CREATED,
  DELETED,
  ECHO('k1'),
  IDLE(),
  IDLE('cancelled'),
  LINK,
  LINK_DONE,
  PERMISSION,
  REPLAY_COMPLETE,
  REPLAYED_USER,
  RUNNING,
  '{"jsonrpc":"2.0","method":"$/cancel_request","params":{"requestId":41}}',
  live({
    sessionUpdate: 'agent_thought_chunk',
    messageId: 'th',
    content: { type: 'text', text: 'hm' },
  }),
  live({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'call-1',
    status: 'in_progress',
    content: [{ type: 'terminal', terminalId: 't1' }],
  }),
  live({ sessionUpdate: 'terminal_output_chunk', terminalId: 't1', data: 'out' }),
  ...SUBAGENT_LINES,
  live({
    sessionUpdate: 'plan_update',
    plan: {
      type: 'items',
      planId: 'p',
      entries: [{ content: 'a', priority: 'high', status: 'cancelled' }],
    },
  }),
  live({
    sessionUpdate: 'subagent_update',
    sessionId: 'child',
    title: 'Child',
    state: { state: 'running' },
  }),
  live({ sessionUpdate: 'session_info_update', title: 'T' }),
  live({ sessionUpdate: 'notice', severity: 'warning', title: 'careful' }),
  live({ sessionUpdate: 'compaction_update', compactionId: 'c', status: 'in_progress' }),
  live({
    sessionUpdate: 'compaction_summary_chunk',
    compactionId: 'c',
    content: { type: 'text', text: 's' },
  }),
  '{"jsonrpc":"2.0","method":"_ai.localix/session/gap","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","reason":"restart"}}',
  queueLine([]),
  queueLine([
    { key: 'k1', state: 'sending' },
    { key: 'k2', state: 'waiting' },
  ]),
  queueLine(
    [
      { key: 'k2', state: 'waiting' },
      { key: 'k3', state: 'unsure' },
    ],
    'restarted',
  ),
  'not json at all',
]

const RESULTS: Readonly<Record<string, unknown>> = {
  'session/list': LIST_RESULT,
  'session/resume': PAGE_RESULT,
  'session/new': NEW_RESULT,
  '_ai.localix/queue/put': { state: 'sending' },
  '_ai.localix/queue/remove': { removed: true, state: 'removed' },
  '_ai.localix/queue/now': { state: 'waiting' },
  '_ai.localix/queue/resume': {},
  '_ai.localix/session/history': HISTORY_RESULT,
  '_ai.localix/usage/list': USAGE_RESULT,
}

const keys = ['k1', 'k2', 'k3'].map((raw) => must(promptKey(raw)))

export type Command =
  | { readonly line: number }
  | { readonly answer: number; readonly fail: boolean }
  | {
      readonly host:
        | 'spawned'
        | 'connected'
        | 'exited'
        | 'due'
        | 'retry'
        | 'missing'
        | 'unsupported'
        | 'opened'
        | 'closed'
    }
  | { readonly intent: number; readonly pick: number }

export const command: fc.Arbitrary<Command> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ line: fc.nat({ max: LINES.length - 1 }) }) },
  { weight: 3, arbitrary: fc.record({ answer: fc.nat(), fail: fc.boolean() }) },
  {
    weight: 1,
    arbitrary: fc.record({
      host: fc.constantFrom(
        'spawned',
        'connected',
        'exited',
        'due',
        'retry',
        'missing',
        'unsupported',
        'opened',
        'closed',
      ),
    }),
  },
  { weight: 3, arbitrary: fc.record({ intent: fc.nat({ max: 13 }), pick: fc.nat({ max: 2 }) }) },
)

function intentOf(driver: Driver, which: number, pick: number): void {
  const key = keys[pick] ?? must(keys[0])
  const intents = [
    () => driver.intent({ type: 'session.open', id: SID }),
    () =>
      driver.intent({ type: 'prompt', session: SID, key, parts: [{ kind: 'text', text: key }] }),
    () => driver.intent({ type: 'cancel', session: SID }),
    () => driver.intent({ type: 'queue.remove', session: SID, key }),
    () =>
      driver.intent({
        type: 'answer',
        session: SID,
        ask: must(askId(pick ? 'q-7' : '41')),
        answer: { kind: 'option', option: 'allow' },
      }),
    () => driver.intent({ type: 'history.older', session: SID }),
    () =>
      driver.intent({ type: 'option', session: SID, option: 'model', value: 'claude-acp/smart' }),
    () =>
      driver.intent({
        type: 'route',
        route: pick ? { kind: 'home' } : { kind: 'session', session: SID },
      }),
    () =>
      driver.event({
        kind: 'workspace',
        workspace: {
          folders: [{ name: 'w', path: '/w' }],
          problems: { errors: 0, warnings: 0 },
          changes: 0,
          git: null,
          gitKnown: true,
        },
      }),
    () =>
      driver.intent({
        type: 'session.new',
        harness: must(harnessId('claude-acp')),
        cwd: '/w',
        prompt: null,
        model: null,
      }),
    () => driver.intent({ type: 'queue.edit', session: SID, key }),
    () => driver.intent({ type: 'queue.now', session: SID, key }),
    () => driver.intent({ type: 'queue.resume', session: SID }),
    () => driver.intent({ type: 'queue.merge', session: SID, key }),
  ]
  intents[which]?.()
  if (which === 0)
    driver.intent({
      type: 'diff.open',
      session: SID,
      tools: [must(itemId('call-1'))],
      path: '/w/a',
    })
}

const HOST = {
  spawned: { kind: 'spawned' },
  connected: greeted(initResult()),
  exited: { kind: 'exited', code: 1, signal: null, stderr: 'x' },
  due: { kind: 'due' },
  retry: { kind: 'retry' },
  missing: { kind: 'missing', searched: [] },
  unsupported: { kind: 'unsupported', system: 'win32-x64', systems: ['linux-x64'] },
  opened: { kind: 'view.opened', view: VIEW, route: null },
  closed: { kind: 'view.closed', view: VIEW, returns: true },
} as const

export function run(driver: Driver, each: Command): void {
  if ('line' in each) {
    driver.line(LINES[each.line] ?? '')
  } else if ('answer' in each) {
    const pending = Object.keys(driver.state.calls.pending).map(Number)
    const id = pending[each.answer % Math.max(1, pending.length)]
    const method = driver.sent().find((sent) => sent.method && sent.id === id)?.method
    if (id === undefined || method === undefined) return
    const body = each.fail
      ? { error: { code: -32602, message: 'Invalid params' } }
      : { result: RESULTS[method] ?? {} }
    driver.line({ jsonrpc: '2.0', id, ...body })
  } else if ('host' in each) {
    driver.event(HOST[each.host])
  } else {
    intentOf(driver, each.intent, each.pick)
  }
}
