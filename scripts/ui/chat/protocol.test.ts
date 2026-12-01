//! The chat's protocol layer: what it narrows, projects and waits for, read from the SDK's types.
import { expect, test } from 'bun:test'
import type { KnownStateUpdate, RequestPermissionRequest, StateUpdate } from '@localix-ai/localixd-sdk'
import { askOf, isLoose, listed, markerOf, optionsOf } from './protocol'
import { shown } from './transcript'
import { createTurns } from './turns'

test('a permission is asked about its call, a command as the call that runs it, or its title alone (a subject of the future too)', () => {
  const options = [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] as RequestPermissionRequest['options']
  const call = askOf(7, { sessionId: 's', title: 'Run ls', options,
    subject: { type: 'tool_call', toolCall: { toolCallId: 'c1', rawInput: { command: 'ls' } } } })
  expect(call).toMatchObject({ id: 7, toolCall: { toolCallId: 'c1', title: 'Run ls', rawInput: { command: 'ls' } } })
  const command = askOf('r', { sessionId: 's', title: 'Run it', options,
    subject: { type: 'command', command: 'rm -rf build', cwd: '/p', toolCallId: 'c2' } })
  expect(command.toolCall).toMatchObject({ toolCallId: 'c2', title: 'Run it', rawInput: { command: 'rm -rf build' } })
  expect(askOf(1, { sessionId: 's', title: 'Go on', options }).toolCall).toEqual({ toolCallId: '', title: 'Go on' })
  const future = { type: '_vendor/place', where: '/p' } as unknown as RequestPermissionRequest['subject']
  expect(askOf(2, { sessionId: 's', title: 'Go there', options, subject: future }).toolCall)
    .toEqual({ toolCallId: '', title: 'Go there' })
})

test('our _meta is read by its schema: a listed chat\'s agent and turn, a loose mode, a marker that does not fit', () => {
  const chat = listed({ sessionId: 's', cwd: '/p', _meta: {
    'ai.localix/harness': { id: 'claude', name: 'Claude Code' }, 'ai.localix/turn': { state: 'running' } } })
  expect(chat).toMatchObject({ harness: { name: 'Claude Code' }, turn: { state: 'running' } })
  expect(listed({ sessionId: 's', cwd: '/p' })).toMatchObject({ harness: null, turn: null })
  expect(isLoose({ value: 'yolo', name: 'Full', _meta: { 'ai.localix/approvals': false } })).toBe(true)
  expect(isLoose({ value: 'ask', name: 'Ask' })).toBe(false)
  expect(markerOf({ _meta: { 'ai.localix/subagent': { parent: 'p' } } })).toEqual({ parent: 'p' })
  expect(markerOf({ _meta: { 'ai.localix/subagent': { report: true } } })).toBeNull()
})

test('an option is keyed by its config id', () => {
  expect(optionsOf([{ configId: 'mode', name: 'Mode', type: 'boolean', currentValue: true }])[0]?.id).toBe('mode')
  expect(optionsOf(undefined)).toEqual([])
})

test('a diff is drawn as its patch, or as its changes listed when it carries none', () => {
  const patch = '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new'
  expect(shown({ type: 'diff', changes: [{ operation: 'modify', path: '/p/x' }], patch: { format: 'git_patch', text: patch } }))
    .toEqual({ type: 'content', content: { type: 'text', text: patch } })
  expect(shown({ type: 'diff', changes: [{ operation: 'add', path: '/p/a' }, { operation: 'move', oldPath: '/p/b', path: '/p/c' }] } as never))
    .toEqual({ type: 'content', content: { type: 'text', text: 'add /p/a\nmove /p/b -> /p/c' } })
  const text = { type: 'content', content: { type: 'text', text: 'ok' } } as const
  expect(shown(text)).toBe(text)
})

const state = (update: StateUpdate) => update as KnownStateUpdate

test('a turn ends with its idle state, once it ran or when the state says why it stopped', async () => {
  const turns = createTurns()
  const first = turns.arm('s')
  // Background work that ended is no end of the turn just sent.
  expect(turns.heard('s', state({ state: 'idle', background: [] }))).toBe(false)
  expect(turns.heard('other', state({ state: 'running' }))).toBe(false)
  expect(turns.heard('s', state({ state: 'running' }))).toBe(false)
  const usage = { totalTokens: 3, inputTokens: 2, outputTokens: 1 }
  expect(turns.heard('s', state({ state: 'idle', stopReason: 'end_turn', usage }))).toBe(true)
  expect(await first).toEqual({ stopReason: 'end_turn', usage, error: null })
  const failed = turns.arm('s')
  turns.heard('s', state({ state: 'idle', stopReason: 'error', error: { code: -32603, message: 'boom' } }))
  expect((await failed).error).toMatchObject({ message: 'boom' })
  const dropped = turns.arm('s')
  turns.drop(new Error('the link ended'))
  await expect(dropped).rejects.toThrow('the link ended')
})
