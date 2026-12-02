//! The chat's visible state follows the daemon, including reconnect and streamed turns.
import { expect, test } from 'bun:test'
import type { FileRef } from './prompt-blocks'
import { createChat } from './session'
import { hello, idle, said, used } from './test-acp'
import { sure } from '../test-page'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function harness() {
  const sent: any[] = []
  const chat = createChat({
    send: (value) => sent.push(value),
    wire: (text) => sent.push(JSON.parse(text)),
    relink: () => {},
  })
  const reply = async (method: string, result: unknown) => {
    const request = sent.findLast((m) => m.method === method)
    expect(request).toBeDefined()
    chat.frame('recv', { jsonrpc: '2.0', id: request.id, result })
    await settle()
  }
  const update = (update: object, sessionId = 'first') =>
    chat.frame('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } })
  const start = async () => {
    chat.frame('begun', { folder: '/project', version: 'test' })
    await reply('initialize', hello())
    await reply('session/new', { sessionId: 'first' })
  }
  /** The prompt is in, then its turn ends with `stopReason`. */
  const finish = async (stopReason: string, usage?: object) => {
    await reply('session/prompt', { messageId: 'u1' })
    update(idle(stopReason, usage))
    await settle()
  }
  return { sent, chat, reply, start, update, finish }
}

test('a turn keeps keyed transcript entries and sends attached files only once', async () => {
  const { sent, chat, start, update, finish } = harness()
  await start()
  const file: FileRef = { kind: 'file', path: '/project/read#me.md', lines: null }
  chat.attach([file, { ...file }])
  const turn = chat.prompt({ text: 'Read @unknown', refs: chat.take() })
  expect(sent.at(-1).params.prompt).toEqual([
    { type: 'text', text: 'Read @unknown' },
    { type: 'resource_link', uri: 'file:///project/read%23me.md', name: 'read#me.md' },
  ])
  expect(chat.snapshot().refs).toEqual([])
  const chunk = (text: string, session?: string) =>
    update(said('agent_message_chunk', { messageId: 'a1', content: { type: 'text', text } }), session)
  chunk('ignored', 'other')
  chunk('Hel')
  const first = chat.snapshot().entries[1]!
  chunk('lo')
  update(said('tool_call_update', { toolCallId: 'tool', status: 'pending' }))
  update(said('tool_call_update', { toolCallId: 'tool', status: 'completed' }))
  await finish('end_turn', used(2))
  await turn
  const state = chat.snapshot()
  expect(state.entries).toMatchObject([{ kind: 'turn' }, { id: first.id, text: 'Hello', live: false },
    { kind: 'tool', tool: { status: 'completed' } }])
  expect((first as { text: string }).text).toBe('Hel')
  expect(state.totals?.totalTokens).toBe(2)
  expect(state.busy).toBe(false)
})

test('stop cancels permission requests once and leaves the turn until the reply', async () => {
  const { sent, chat, start, finish } = harness()
  await start()
  const turn = chat.prompt('go')
  chat.frame('recv', { jsonrpc: '2.0', id: 98, method: 'session/request_permission', params: {
    sessionId: 'first', title: 'Run ls', options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] } })
  expect(chat.snapshot().asks.length).toBe(1)
  chat.stop()
  await settle()
  expect(chat.snapshot().busy).toBe(true)
  expect(chat.snapshot().asks).toEqual([])
  expect(sent.slice(-2)).toMatchObject([
    { method: 'session/cancel' },
    { id: 98, result: { outcome: { outcome: 'cancelled' } } },
  ])
  await finish('cancelled')
  await turn
  expect(chat.snapshot().entries.at(-1)).toMatchObject({ label: 'Stopped' })
})

test('an old request cannot change a new connection', async () => {
  const { chat, reply, start } = harness()
  await start()
  const turn = chat.prompt('running')
  chat.frame('closed', null)
  await start()
  await turn
  expect(chat.snapshot()).toMatchObject({ linked: true, status: null, entries: [], busy: false })
  await reply('session/list', { sessions: [{ sessionId: 'saved', cwd: '/project' }] })
  expect(chat.snapshot().sessions.map((session) => session.sessionId)).toEqual(['saved'])
})

test('what one read brought is received in order, a kind of the future let go, and an ended link not heard', async () => {
  const { sent, chat } = harness()
  chat.frame('begun', { folder: '/project', version: 'test' }, 2)
  const initialize = sent.findLast((m) => m.method === 'initialize')
  chat.frame('batch', [{ jsonrpc: '2.0', id: initialize.id, result: hello() }], 2)
  await settle()
  const created = sent.findLast((m) => m.method === 'session/new')
  chat.frame('batch', [
    { jsonrpc: '2.0', id: created.id, result: { sessionId: 'first' } },
    { jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'first', update: { sessionUpdate: '_vendor/x' } } },
    // Told in the same read as the answer that made the session: it is the new chat's.
    { jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'first',
      update: { sessionUpdate: 'session_info_update', title: 'Named' } } },
  ], 2)
  await settle()
  expect(chat.snapshot()).toMatchObject({ linked: true, session: 'first', title: 'Named', entries: [] })
  // The link before said its end late, after this one began: it changes nothing.
  chat.frame('closed', null, 1)
  expect(chat.snapshot()).toMatchObject({ linked: true, status: null })
  chat.frame('closed', null, 2)
  await settle()
  expect(chat.snapshot().linked).toBe(false)
})

test('messages queued while the agent works go one per turn; Stop pauses them and Send Now does not', async () => {
  const { sent, chat, start, finish } = harness()
  await start()
  const prompts = () => sent.filter((m) => m.method === 'session/prompt').map((m) => m.params.prompt[0].text)
  void chat.prompt('one')
  chat.enqueue('two')
  chat.enqueue('three')
  expect(chat.snapshot().queue.map((item: any) => item.text)).toEqual(['two', 'three'])
  await finish('end_turn')
  await settle()
  expect(prompts()).toEqual(['one', 'two'])
  chat.stop()
  expect(chat.snapshot()).toMatchObject({ paused: true, stopping: true })
  await finish('cancelled')
  await settle()
  expect(prompts()).toEqual(['one', 'two'])
  expect(chat.snapshot()).toMatchObject({ busy: false, stopping: false, paused: true })
  chat.resume()
  await settle()
  expect(prompts()).toEqual(['one', 'two', 'three'])
  expect(chat.snapshot()).toMatchObject({ queue: [], paused: false })
  chat.enqueue('four')
  chat.sendNow(sure(chat.snapshot().queue[0], 'the message queued').id)
  expect(sent.at(-1).method).toBe('session/cancel')
  await finish('cancelled')
  await settle()
  expect(prompts()).toEqual(['one', 'two', 'three', 'four'])
  expect(chat.snapshot().paused).toBe(false)
})

test('a link begun again after an end on purpose opens the chat that was open', async () => {
  const { sent, chat, reply, start, update, finish } = harness()
  await start()
  chat.prompt({ text: 'Hello', refs: [] })
  await finish('end_turn')
  update(said('agent_message_chunk', { content: { type: 'text', text: 'Hi' } }))
  // localixd's daemon retired after an update: the new link opens `first`, it makes no new chat.
  chat.frame('begun', { folder: '/project', version: 'test', again: true })
  await reply('initialize', hello())
  const resume = sent.findLast((m) => m.method === 'session/resume')
  expect(resume?.params).toMatchObject({ sessionId: 'first', replayFrom: { type: 'start' } })
  expect(sent.filter((m) => m.method === 'session/new')).toHaveLength(1)
  // A link that began for another reason starts a new chat, as a page loaded again does.
  chat.frame('begun', { folder: '/project', version: 'test' })
  await reply('initialize', hello())
  expect(sent.filter((m) => m.method === 'session/new')).toHaveLength(2)
})

test('an end that was no end on purpose is told as one', async () => {
  const { chat, start } = harness()
  await start()
  chat.frame('closed', { crashed: true })
  await settle()
  expect(chat.snapshot().status?.words).toBe('localixd stopped unexpectedly.')
  chat.frame('closed', { crashed: false })
  await settle()
  expect(chat.snapshot().status?.words).toBe('localixd stopped.')
})

test('what arrived before the host said the link ended is still heard, then the link is dropped', async () => {
  const { chat, start, update } = harness()
  await start()
  void chat.prompt({ text: 'Hello', refs: [] })
  update(said('agent_message_chunk', { messageId: 'a1', content: { type: 'text', text: 'Last words' } }))
  chat.frame('closed', { crashed: true })
  await settle()
  expect(JSON.stringify(chat.snapshot().entries)).toContain('Last words')
  expect(chat.snapshot()).toMatchObject({ linked: false, busy: false })
})

test('a pick on its way is known to the menu, and a move to another agent is said until it ends', async () => {
  const { chat, reply, start, update } = harness()
  await start()
  const model = { configId: 'model', name: 'Model', type: 'select', category: 'model', currentValue: 'opus', options: [
    { groupId: 'claude', name: 'Claude Code', options: [{ value: 'opus', name: 'Opus' }] },
    { groupId: 'opencode', name: 'OpenCode', options: [{ value: 'opencode', name: 'opencode' }] },
  ] }
  update({ sessionUpdate: 'config_option_update', configOptions: [model] })
  const moved = chat.choose('model', 'opencode')
  let state = chat.snapshot()
  expect(state.pending).toEqual({ configId: 'model', value: 'opencode' })
  expect(state.status).toMatchObject({ tone: 'calm', words: 'Switching to OpenCode…' })
  await reply('session/set_config_option', { configOptions: [{ ...model, currentValue: 'opencode' }] })
  await moved
  state = chat.snapshot()
  expect(state.pending).toBeNull()
  expect(state.configuring).toBe(false)
  expect(state.status).toBeNull()
})

test('a question localixd withdraws goes, and what the chat does not offer is answered as not found', async () => {
  const { sent, chat, start } = harness()
  await start()
  void chat.prompt('go')
  const options = [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }]
  chat.frame('recv', { jsonrpc: '2.0', id: 'ask-1', method: 'session/request_permission',
    params: { sessionId: 'first', title: 'Run ls', options } })
  expect(chat.snapshot().asks.map((ask) => ask.id)).toEqual(['ask-1'])
  chat.frame('recv', { jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: 'ask-1' } })
  await settle()
  expect(chat.snapshot().asks).toEqual([])
  expect(sent.find((m) => m.id === 'ask-1')).toMatchObject({ error: { code: -32800 } })
  for (const [id, method] of [['ask-2', 'elicitation/create'], ['ask-3', '_ai.localix/access/ask']] as const) {
    chat.frame('recv', { jsonrpc: '2.0', id, method, params: {} })
  }
  await settle()
  expect(sent.filter((m) => m.id === 'ask-2' || m.id === 'ask-3').map((m) => m.error.code)).toEqual([-32601, -32601])
})

test('a turn that ends in an error says why once, with a retry', async () => {
  const { chat, start, reply } = harness()
  await start()
  const turn = chat.prompt('go')
  await reply('session/prompt', { messageId: 'u1' })
  chat.frame('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'first', update: {
    sessionUpdate: 'state_update', state: 'idle', stopReason: 'error',
    error: { code: -32603, message: 'Internal error', data: { reason: 'The agent is not signed in.' } } } } })
  await turn
  expect(chat.snapshot().entries.at(-1)).toMatchObject({ kind: 'end', label: 'The reply did not finish',
    detail: 'The agent is not signed in.' })
})

test("a question a subagent's own session asks waits in the chat; another session's is cancelled", async () => {
  const { sent, chat, start, update } = harness()
  await start()
  void chat.prompt('go')
  update({ sessionUpdate: 'subagent_update', sessionId: 'child-1', title: 'Look around', description: 'explore',
    capabilities: { cancel: {} }, state: { state: 'running', background: [] } })
  const options = [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }]
  chat.frame('recv', { jsonrpc: '2.0', id: 'sub-ask', method: 'session/request_permission',
    params: { sessionId: 'child-1', title: 'Run ls', options } })
  chat.frame('recv', { jsonrpc: '2.0', id: 'other-ask', method: 'session/request_permission',
    params: { sessionId: 'someone-else', title: 'Run rm', options } })
  await settle()
  expect(chat.snapshot().asks.map((ask) => ask.id)).toEqual(['sub-ask'])
  expect(sent.find((m) => m.id === 'other-ask')).toMatchObject({ result: { outcome: { outcome: 'cancelled' } } })
  expect(sent.find((m) => m.id === 'sub-ask')).toBeUndefined()
})
