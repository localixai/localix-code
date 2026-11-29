/**
 * Random runs of the core for its properties: wire lines from the protocol page cut anywhere,
 * answers (or refusals) to whatever request is pending, the process ending and coming back, and
 * the pages' intents. A command is plain data so fast-check can shrink a failing run.
 */
import { askId, harnessId, itemId, promptKey } from '@localix-acp/contracts'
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
  PENDING,
  PERMISSION,
  REPLAY_COMPLETE,
  REPLAYED_USER,
  RESUME_RESULT,
  RUNNING,
  SINCE_RESULT,
  update,
  USAGE_RESULT,
} from './fixtures.ts'

/** A subagent launched, its own steps and text, its report and end; background work listed. */
const SUBAGENT_LINES = [
  update({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'task',
    title: 'Explore',
    status: 'in_progress',
    _meta: { 'ai.localix/subagent': { launch: { name: 'explore' }, background: true } },
  }),
  update({
    sessionUpdate: 'agent_message_chunk',
    messageId: 'th',
    content: { type: 'text', text: 'sub' },
    _meta: { 'ai.localix/subagent': { parent: 'task' } },
  }),
  update({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'step',
    status: 'completed',
    _meta: { 'ai.localix/subagent': { parent: 'task', report: 'done' } },
  }),
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'task', status: 'completed' }),
  update({
    sessionUpdate: 'state_update',
    state: 'running',
    background: [
      { type: 'terminal', terminalId: 't1' },
      { type: 'tool_call', toolCallId: 'task' },
    ],
  }),
  update({ sessionUpdate: 'terminal_update', terminalId: 't1', exitStatus: { exitCode: 0 } }),
]

const LINES = [
  ANSWER_CHUNK,
  CREATED,
  DELETED,
  ECHO('k1'),
  IDLE(),
  IDLE('cancelled'),
  LINK,
  LINK_DONE,
  PENDING,
  PERMISSION,
  REPLAY_COMPLETE,
  REPLAYED_USER,
  RUNNING,
  '{"jsonrpc":"2.0","method":"$/cancel_request","params":{"id":41}}',
  update({
    sessionUpdate: 'agent_thought_chunk',
    messageId: 'th',
    content: { type: 'text', text: 'hm' },
  }),
  update({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'call-1',
    status: 'in_progress',
    content: [{ type: 'terminal', terminalId: 't1' }],
  }),
  update({ sessionUpdate: 'terminal_output_chunk', terminalId: 't1', data: 'out' }),
  ...SUBAGENT_LINES,
  update({
    sessionUpdate: 'plan_update',
    plan: {
      type: 'items',
      planId: 'p',
      entries: [{ content: 'a', priority: 'high', status: 'cancelled' }],
    },
  }),
  update({ sessionUpdate: 'session_info_update', title: 'T' }),
  update({ sessionUpdate: 'notice', severity: 'warning', title: 'careful' }),
  update({ sessionUpdate: 'compaction_update', compactionId: 'c', status: 'in_progress' }),
  update({
    sessionUpdate: 'compaction_summary_chunk',
    compactionId: 'c',
    content: { type: 'text', text: 's' },
  }),
  '{"jsonrpc":"2.0","method":"_ai.localix/session/gap","params":{"sessionId":"6f1c2a9e-3b7d-4e21-9c4f-8a2d5e7b1c03","reason":"restart"}}',
  'not json at all',
]

const RESULTS: Readonly<Record<string, unknown>> = {
  initialize: initResult(),
  'session/list': LIST_RESULT,
  'session/resume': RESUME_RESULT,
  'session/new': NEW_RESULT,
  'session/prompt': { messageId: 'lxd1-u1' },
  '_ai.localix/session/history': HISTORY_RESULT,
  '_ai.localix/sessions/since': SINCE_RESULT,
  '_ai.localix/usage/list': USAGE_RESULT,
}

const keys = ['k1', 'k2', 'k3'].map((raw) => must(promptKey(raw)))

export type Command =
  | { readonly line: number; readonly cut: number }
  | { readonly answer: number; readonly fail: boolean }
  | { readonly host: 'spawned' | 'exited' | 'due' | 'retry' | 'missing' | 'opened' | 'closed' }
  | { readonly intent: number; readonly pick: number }

export const command: fc.Arbitrary<Command> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ line: fc.nat({ max: LINES.length - 1 }), cut: fc.nat() }) },
  { weight: 3, arbitrary: fc.record({ answer: fc.nat(), fail: fc.boolean() }) },
  {
    weight: 1,
    arbitrary: fc.record({
      host: fc.constantFrom('spawned', 'exited', 'due', 'retry', 'missing', 'opened', 'closed'),
    }),
  },
  { weight: 3, arbitrary: fc.record({ intent: fc.nat({ max: 9 }), pick: fc.nat({ max: 2 }) }) },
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
        },
      }),
    () =>
      driver.intent({
        type: 'session.new',
        harness: must(harnessId('claude-acp')),
        cwd: '/w',
        prompt: null,
      }),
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
  exited: { kind: 'exited', code: 1, signal: null, stderr: 'x' },
  due: { kind: 'due' },
  retry: { kind: 'retry' },
  missing: { kind: 'missing', searched: [] },
  opened: { kind: 'view.opened', view: VIEW, route: null },
  closed: { kind: 'view.closed', view: VIEW, returns: true },
} as const

export function run(driver: Driver, each: Command): void {
  if ('line' in each) {
    const text = `${LINES[each.line] ?? ''}\n`
    const at = each.cut % text.length
    driver.event({ kind: 'data', chunk: text.slice(0, at) })
    driver.event({ kind: 'data', chunk: text.slice(at) })
  } else if ('answer' in each) {
    const pending = [...driver.state.peer.pending.entries()]
    const [id, request] = pending[each.answer % Math.max(1, pending.length)] ?? []
    if (id === undefined || !request) return
    const body = each.fail
      ? { error: { code: -32602, message: 'Invalid params' } }
      : { result: RESULTS[request.method] ?? {} }
    driver.line({ jsonrpc: '2.0', id, ...body })
  } else if ('host' in each) {
    driver.event(HOST[each.host])
  } else {
    intentOf(driver, each.intent, each.pick)
  }
}
