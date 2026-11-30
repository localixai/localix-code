//! The chat's visible state follows the daemon, including reconnect and streamed turns.
import { expect, test } from 'bun:test'
import { createChat } from './session'

function harness() {
  const sent = []
  const chat = createChat({ send: (value) => sent.push(value) })
  const reply = async (method, result) => {
    const request = sent.findLast((m) => m.method === method)
    expect(request).toBeDefined()
    chat.frame('recv', { id: request.id, result })
    await Promise.resolve()
  }
  const start = async () => {
    chat.frame('begun', { folder: '/project', version: 'test' })
    await reply('initialize', {})
    await reply('session/new', { sessionId: 'first' })
  }
  const update = (update, sessionId = 'first') =>
    chat.frame('recv', { method: 'session/update', params: { sessionId, update } })
  return { sent, chat, reply, start, update }
}

test('a turn keeps keyed transcript entries and sends attached files only once', async () => {
  const { sent, chat, reply, start, update } = harness()
  await start()
  const file = { kind: 'file', path: '/project/read#me.md', lines: null }
  chat.attach([file, { ...file }])
  const turn = chat.prompt({ text: 'Read @unknown', refs: chat.take() })
  expect(sent.at(-1).params.prompt).toEqual([
    { type: 'text', text: 'Read @unknown' },
    { type: 'resource_link', uri: 'file:///project/read%23me.md', name: 'read#me.md' },
  ])
  expect(chat.snapshot().refs).toEqual([])
  const chunk = (text, session) => update({
    sessionUpdate: 'agent_message_chunk', content: { type: 'text', text },
  }, session)
  chunk('ignored', 'other')
  chunk('Hel')
  const first = chat.snapshot().entries[1]
  chunk('lo')
  update({ sessionUpdate: 'tool_call', toolCallId: 'tool', status: 'pending' })
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', status: 'completed' })
  await reply('session/prompt', { stopReason: 'end_turn', usage: { totalTokens: 2 } })
  await turn
  const state = chat.snapshot()
  expect(state.entries).toMatchObject([{ kind: 'turn' }, { id: first.id, text: 'Hello', live: false },
    { kind: 'tool', tool: { status: 'completed' } }])
  expect(first.text).toBe('Hel')
  expect(state.totals.totalTokens).toBe(2)
  expect(state.busy).toBe(false)
})

test('stop cancels permission requests once and leaves the turn until the reply', async () => {
  const { sent, chat, reply, start } = harness()
  await start()
  const turn = chat.prompt('go')
  chat.frame('recv', { id: 98, method: 'session/request_permission', params: { sessionId: 'first' } })
  expect(chat.snapshot().asks.length).toBe(1)
  chat.stop()
  expect(chat.snapshot().busy).toBe(true)
  expect(chat.snapshot().asks).toEqual([])
  expect(sent.slice(-2)).toMatchObject([
    { method: 'session/cancel' },
    { id: 98, result: { outcome: { outcome: 'cancelled' } } },
  ])
  await reply('session/prompt', { stopReason: 'cancelled' })
  await turn
  expect(chat.snapshot().entries.at(-1).label).toBe('Stopped')
})

test('an old request cannot change a new connection', async () => {
  const { chat, reply, start } = harness()
  await start()
  const turn = chat.prompt('running')
  chat.frame('closed')
  await start()
  await turn
  expect(chat.snapshot()).toMatchObject({ linked: true, status: null, entries: [], busy: false })
  await reply('session/list', { sessions: [{ sessionId: 'saved' }] })
  expect(chat.snapshot().sessions).toEqual([{ sessionId: 'saved' }])
})

test('what one read brought is received in order, and an ended link is not heard', async () => {
  const { sent, chat } = harness()
  chat.frame('begun', { folder: '/project', version: 'test' }, 2)
  const initialize = sent.findLast((m) => m.method === 'initialize')
  chat.frame('batch', [{ id: initialize.id, result: {} }], 2)
  await Promise.resolve()
  const created = sent.findLast((m) => m.method === 'session/new')
  chat.frame('batch', [
    { id: created.id, result: { sessionId: 'first' } },
    { method: 'session/update', params: { sessionId: 'first', update: { sessionUpdate: 'x' } } },
  ], 2)
  await Promise.resolve()
  expect(chat.snapshot()).toMatchObject({ linked: true, session: 'first' })
  // The link before said its end late, after this one began: it changes nothing.
  chat.frame('closed', null, 1)
  expect(chat.snapshot()).toMatchObject({ linked: true, status: null })
  chat.frame('closed', null, 2)
  expect(chat.snapshot().linked).toBe(false)
})

test('messages queued while the agent works go one per turn; Stop pauses them and Send Now does not', async () => {
  const { sent, chat, reply, start } = harness()
  await start()
  const prompts = () => sent.filter((m) => m.method === 'session/prompt').map((m) => m.params.prompt[0].text)
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  void chat.prompt('one')
  chat.enqueue('two')
  chat.enqueue('three')
  expect(chat.snapshot().queue.map((item) => item.text)).toEqual(['two', 'three'])
  await reply('session/prompt', { stopReason: 'end_turn' })
  await settle()
  expect(prompts()).toEqual(['one', 'two'])
  chat.stop()
  expect(chat.snapshot()).toMatchObject({ paused: true, stopping: true })
  await reply('session/prompt', { stopReason: 'cancelled' })
  await settle()
  expect(prompts()).toEqual(['one', 'two'])
  expect(chat.snapshot()).toMatchObject({ busy: false, stopping: false, paused: true })
  chat.resume()
  expect(prompts()).toEqual(['one', 'two', 'three'])
  expect(chat.snapshot()).toMatchObject({ queue: [], paused: false })
  chat.enqueue('four')
  chat.sendNow(chat.snapshot().queue[0].id)
  expect(sent.at(-1).method).toBe('session/cancel')
  await reply('session/prompt', { stopReason: 'cancelled' })
  await settle()
  expect(prompts()).toEqual(['one', 'two', 'three', 'four'])
  expect(chat.snapshot().paused).toBe(false)
})

test('a link begun again after an end on purpose opens the chat that was open', async () => {
  const { sent, chat, reply, start, update } = harness()
  await start()
  chat.prompt({ text: 'Hello', refs: [] })
  await reply('session/prompt', { stopReason: 'end_turn' })
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } })
  // localixd's daemon retired after an update: the new link opens `first`, it makes no new chat.
  chat.frame('begun', { folder: '/project', version: 'test', again: true })
  await reply('initialize', {})
  const load = sent.findLast((m) => m.method === 'session/load')
  expect(load?.params.sessionId).toBe('first')
  expect(sent.filter((m) => m.method === 'session/new')).toHaveLength(1)
  // A link that began for another reason starts a new chat, as a page loaded again does.
  chat.frame('begun', { folder: '/project', version: 'test' })
  await reply('initialize', {})
  expect(sent.filter((m) => m.method === 'session/new')).toHaveLength(2)
})

test('an end that was no end on purpose is told as one', async () => {
  const { chat, start } = harness()
  await start()
  chat.frame('closed', { crashed: true })
  expect(chat.snapshot().status.words).toBe('localixd stopped unexpectedly.')
  chat.frame('closed', { crashed: false })
  expect(chat.snapshot().status.words).toBe('localixd stopped.')
})

test('a pick on its way is known to the menu, and a move to another agent is said until it ends', async () => {
  const { chat, reply, start } = harness()
  await start()
  const model = { id: 'model', category: 'model', currentValue: 'opus', options: [
    { group: 'claude', name: 'Claude Code', options: [{ value: 'opus', name: 'Opus' }] },
    { group: 'opencode', name: 'OpenCode', options: [{ value: 'opencode', name: 'opencode' }] },
  ] }
  chat.frame('recv', { method: 'session/update', params: { sessionId: 'first',
    update: { sessionUpdate: 'config_option_update', configOptions: [model] } } })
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
