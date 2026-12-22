/**
 * A chat opened again while a subagent of it works, as localixd sends it (recorded from a daemon of
 * this tree with a scripted agent): the page begins with the subagent's announcement and its last
 * state and ends with what the idle chat keeps running, a question names its chat, and older
 * history names the session of each update that is a subagent's, its state said by the chat.
 */
import { describe, expect, test } from 'bun:test'

import { Driver, must, plain, SID } from './support/driver.ts'
import { pageResult, S } from './support/fixtures.ts'

const CHILD = 'child-1'
const CHAT_KEY = 'ai.localix/chat'

const of = (sessionId: string, update: object) => ({
  params: { sessionId, update, _meta: { 'ai.localix/at': 1_797_970_631_072 } },
})
const announced = (title: string) => ({
  sessionUpdate: 'subagent_update',
  sessionId: CHILD,
  title,
  description: 'explore',
  capabilities: { cancel: {} },
})
const state = (value: string, more: object = {}) => ({
  sessionUpdate: 'state_update',
  state: value,
  background: [],
  ...more,
})
const step = (id: string) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: id,
  title: 'ls',
  kind: 'execute',
  status: 'completed',
})
const said = (kind: 'user' | 'agent', id: string, text: string) => ({
  sessionUpdate: `${kind}_message`,
  messageId: id,
  content: [{ type: 'text', text }],
})
const TURN = [of(S, said('user', 'u2', 'and?')), of(S, said('agent', 'a2', 'ok'))]
const KEPT = of(
  S,
  state('idle', {
    stopReason: 'end_turn',
    background: [{ type: 'subagent', sessionId: CHILD }],
  }),
)

function opened(updates: Parameters<typeof pageResult>[0]): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult(updates))
  return driver
}

const chat = (driver: Driver) => must(driver.view.open[SID])
const itemsOf = (driver: Driver, subagent: string | null) =>
  plain(chat(driver).items.flatMap((item) => (item.subagent === subagent ? [item.id] : [])))

const PERMISSION = {
  id: 'q1',
  method: 'session/request_permission',
  params: {
    sessionId: CHILD,
    title: 'Run rm?',
    subject: { type: 'tool_call', toolCall: { toolCallId: 'c-rm', title: 'rm x' } },
    options: [{ optionId: 'y', name: 'Yes', kind: 'allow_once' }],
    _meta: { [CHAT_KEY]: S },
  },
}
const FORM = {
  id: 'q1',
  method: 'elicitation/create',
  params: {
    sessionId: CHILD,
    mode: 'form',
    message: 'Which name?',
    requestedSchema: { type: 'object', properties: { name: { type: 'string' } } },
    _meta: { [CHAT_KEY]: S },
  },
}
const asks = (driver: Driver, question: object) => driver.line({ jsonrpc: '2.0', ...question })
const answers = (driver: Driver) =>
  driver.sent().flatMap((sent) => (sent.id === 'q1' ? [sent.result] : []))

describe('a chat opened again while its subagent works', () => {
  test('its page shows the quiet subagent and what the chat keeps running', () => {
    const driver = opened([of(S, announced('Dig')), of(CHILD, state('running')), ...TURN, KEPT])
    const { subagents, background, turn } = chat(driver)
    expect(subagents).toMatchObject([
      { id: CHILD, title: 'Dig', name: 'explore', phase: 'running', stop: 'session' },
    ])
    expect(background).toMatchObject([{ kind: 'subagent', id: CHILD }])
    expect(turn).toMatchObject({ state: 'idle', stopReason: 'end_turn' })
  })

  test.each([
    {
      kind: 'permission',
      question: PERMISSION,
      answer: { kind: 'option', option: 'y' },
      result: { outcome: { outcome: 'selected', optionId: 'y' } },
    },
    {
      kind: 'form',
      question: FORM,
      answer: { kind: 'form', values: { name: 'ana' } },
      result: { action: 'accept', content: { name: 'ana' } },
    },
  ] as const)(
    'a $kind that names the chat is shown in it, of a subagent never announced here too',
    ({ question, answer, result }) => {
      const driver = opened(TURN)
      asks(driver, question)
      expect(answers(driver)).toEqual([])
      const ask = must(chat(driver).asks[0])
      driver.intent({ type: 'answer', session: SID, ask: ask.id, answer })
      expect(answers(driver)).toEqual([result])
      expect(chat(driver)).toMatchObject({ asks: [], turn: { state: 'idle' } })
    },
  )

  test('one that names a chat not open here, or none, is not answered for the person', () => {
    const driver = opened(TURN)
    const { _meta: _none, ...unnamed } = PERMISSION.params
    asks(driver, { ...PERMISSION, params: { ...PERMISSION.params, _meta: { [CHAT_KEY]: 's-2' } } })
    asks(driver, { ...PERMISSION, id: 'q2', params: unnamed })
    expect(driver.sent().filter((sent) => sent.id === 'q1' || sent.id === 'q2')).toEqual([])
    expect(chat(driver).asks).toEqual([])
  })
})

const theirs = { _meta: { 'ai.localix/session': CHILD } }
const says = (value: string, more: object = {}) => ({
  sessionUpdate: 'subagent_update',
  sessionId: CHILD,
  state: { state: value, ...more },
})

describe('older history with a subagent in it', () => {
  test("a subagent's older steps are its own, the chat's stay the chat's", () => {
    const driver = opened([of(S, announced('Dig')), ...TURN, of(CHILD, state('idle'))])
    driver.intent({ type: 'history.older', session: SID })
    driver.answer('_ai.localix/session/history', {
      complete: true,
      updates: [
        said('user', 'u1', 'look'),
        { ...announced('Dig'), state: { state: 'running' } },
        { ...step('c-1'), ...theirs },
        step('own-1'),
        says('running'),
        said('agent', 'a1', 'ok'),
      ],
    })
    expect(itemsOf(driver, CHILD)).toEqual(['c-1'])
    expect(itemsOf(driver, null)).toEqual(['u1', 'own-1', 'a1', 'u2', 'a2'])
    // What it was then says nothing of now, nor of the chat's turn.
    expect(chat(driver).subagents).toMatchObject([{ id: CHILD, phase: 'done' }])
    expect(chat(driver).turn.state).toBe('idle')
  })

  test('a subagent met only there is known with its steps', () => {
    const driver = opened(TURN)
    driver.intent({ type: 'history.older', session: SID })
    driver.answer('_ai.localix/session/history', {
      complete: true,
      updates: [announced('Dig'), { ...step('c-1'), ...theirs }, says('idle')],
    })
    expect(itemsOf(driver, CHILD)).toEqual(['c-1'])
    expect(chat(driver).subagents).toMatchObject([{ id: CHILD, title: 'Dig', phase: 'done' }])
  })

  // The apps before the key fold every update as the chat's own: what they meet must say nothing
  // false of the chat (localixd D9).
  test('a client that does not know the key reads no end or failure of the chat in it', () => {
    const driver = opened(TURN)
    const { turn } = chat(driver)
    driver.intent({ type: 'history.older', session: SID })
    const running = { ...step('own-1'), status: 'in_progress' }
    const message = {
      sessionUpdate: 'session_message',
      messageId: 'r-1',
      senderSessionId: CHILD,
      recipientSessionId: S,
      content: [{ type: 'text', text: 'found it' }],
    }
    driver.answer('_ai.localix/session/history', {
      complete: true,
      updates: [
        said('user', 'u1', 'look'),
        announced('Dig'),
        running,
        step('c-1'),
        message,
        says('idle', { stopReason: 'error', error: { code: -32603, message: 'it stopped' } }),
        said('agent', 'a1', 'ok'),
      ],
    })
    expect(itemsOf(driver, null)).toEqual(['u1', 'own-1', 'c-1', 'a1', 'u2', 'a2'])
    expect(chat(driver).items.some((item) => item.kind === 'notice')).toBe(false)
    expect(chat(driver).turn).toEqual(turn)
    expect(chat(driver).subagents).toMatchObject([
      { title: 'Dig', phase: 'failed', report: 'found it' },
    ])
  })
})
