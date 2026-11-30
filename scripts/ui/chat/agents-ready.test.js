//! A chat on a machine whose agents localixd is still making ready waits and shows how far it
//! has come, then starts by itself; a step that failed is said once, with a way to try again.
import { expect, test } from 'bun:test'
import { createChat } from './session'
import { preparingStatus } from './agents-ready'

function harness() {
  const sent = []
  const chat = createChat({ send: (value) => sent.push(value), relink: () => {} })
  const last = (method) => sent.findLast((m) => m.method === method)
  const reply = async (method, result) => {
    chat.frame('recv', { id: last(method).id, result })
    await Promise.resolve(); await Promise.resolve()
  }
  const refuse = async (method, message) => {
    chat.frame('recv', { id: last(method).id, error: { code: -32602, message } })
    await Promise.resolve(); await Promise.resolve()
  }
  const note = (method, params) => chat.frame('recv', { method: `_ai.localix/harnesses/${method}`, params })
  return { sent, chat, last, reply, refuse, note }
}
const step = (harness, state, extra = {}) => ({ kind: 'adapter', harness, name: harness, version: '1.0.0', state, ...extra })
const flush = () => new Promise((done) => setTimeout(done, 0))

test('a chat with no agent yet shows the agents being installed and starts once one is ready', async () => {
  const { sent, chat, last, reply, refuse, note } = harness()
  chat.frame('begun', { folder: '/project', version: 'test' })
  await reply('initialize', { _meta: { 'ai.localix/daemon': { harnesses: [] } } })
  await reply('_ai.localix/harnesses/list', { harnesses: [],
    preparing: { steps: [step('Claude', 'running'), step('Codex', 'waiting')], done: false } })
  await flush()
  await refuse('session/new', 'no harness can run on this machine')
  await flush()
  let status = chat.snapshot().status
  expect(status.words).toBe('Getting your agents ready…')
  expect(status.detail).toBe('Installing Claude 1.0.0 (1 of 2).')
  expect(status.progress).toEqual({ done: 0, total: 2 })
  expect(status.actions).toEqual([])

  note('preparing', { steps: [step('Claude', 'done'), step('Codex', 'running')], done: false })
  status = chat.snapshot().status
  expect(status.detail).toBe('Installing Codex 1.0.0 (2 of 2).')
  expect(status.progress).toEqual({ done: 1, total: 2 })

  const starts = sent.filter((m) => m.method === 'session/new').length
  note('preparing', { steps: [step('Claude', 'done'), step('Codex', 'done')], done: true })
  note('changed', { harnesses: [{ id: 'claude', name: 'Claude', state: 'ready' }], changed: ['claude'] })
  await flush()
  expect(sent.filter((m) => m.method === 'session/new').length).toBe(starts + 1)
  await reply('session/new', { sessionId: 'first' })
  await flush()
  expect(chat.snapshot()).toMatchObject({ session: 'first', status: null, preparing: null })
  expect(chat.snapshot().harnesses.map((h) => h.id)).toEqual(['claude'])
  expect(last('session/new').params.cwd).toBe('/project')
})

test('a chat whose agents are ready does not ask whether any is being prepared', async () => {
  const { sent, chat, reply } = harness()
  chat.frame('begun', { folder: '/project', version: 'test' })
  await reply('initialize', { _meta: { 'ai.localix/daemon': { harnesses: [{ id: 'a', state: 'ready' }] } } })
  await flush()
  expect(sent.some((m) => m.method === '_ai.localix/harnesses/list')).toBe(false)
  expect(sent.some((m) => m.method === 'session/new')).toBe(true)
})

test('a chat that started is not interrupted by an agent being upgraded', async () => {
  const { chat, reply, note } = harness()
  chat.frame('begun', { folder: '/project', version: 'test' })
  await reply('initialize', { _meta: { 'ai.localix/daemon': { harnesses: [{ id: 'a', state: 'ready' }] } } })
  await flush()
  await reply('session/new', { sessionId: 'first' })
  note('preparing', { steps: [step('a', 'running')], done: false })
  expect(chat.snapshot().status).toBe(null)
})

test('an agent that could not be set up is said once, with a way to try again', async () => {
  const { sent, chat, reply, refuse, note } = harness()
  chat.frame('begun', { folder: '/project', version: 'test' })
  await reply('initialize', { _meta: { 'ai.localix/daemon': { harnesses: [] } } })
  await reply('_ai.localix/harnesses/list', { harnesses: [], preparing: { steps: [step('Codex', 'running')], done: false } })
  await flush()
  await refuse('session/new', 'no harness can run on this machine')
  await flush()
  note('preparing', { steps: [step('Codex', 'failed', { error: 'npm: EACCES' })], done: true })
  const status = chat.snapshot().status
  expect(status).toMatchObject({ tone: 'warn', words: 'Codex could not be set up.', detail: 'npm: EACCES' })
  const [label, , again] = status.actions[0]
  expect(label).toBe('Try Again')
  again()
  await flush()
  expect(sent.at(-1).method).toBe('_ai.localix/harnesses/refresh')
  await reply('_ai.localix/harnesses/refresh', { harnesses: [], changed: [] })
  await flush()
  expect(sent.at(-1).method).toBe('session/new')
})

test('a step is said in plain words', () => {
  expect(preparingStatus(null)).toBe(null)
  expect(preparingStatus({ steps: [{ kind: 'registry', state: 'running' }], done: false }).detail)
    .toBe('Reading the agents list.')
  expect(preparingStatus({ steps: [{ kind: 'runtime', state: 'running' }, step('a', 'waiting')], done: false }).detail)
    .toBe('Installing Node.js for the agents (1 of 2).')
  expect(preparingStatus({ steps: [step('a', 'done')], done: true })).toBe(null)
})
