/**
 * A question of a chat no view here has open: one read only for a prompt (`handover.ts`), or one
 * let go to make room for others, which localixd still sends this client as a watcher. The first
 * answer to a question is the agent's, so this client answers none it cannot show: the question
 * waits, for another device or for the chat to be opened here, and goes when localixd withdraws it.
 */
import { describe, expect, test } from 'bun:test'

import type { PromptPart, SessionId } from '@localix-code/contracts'
import { promptKey, sessionId } from '@localix-code/contracts'

import { Driver, must, SID } from './support/driver.ts'
import { pageResult } from './support/fixtures.ts'

const OTHER = must(sessionId('chat-2'))
const ASK = 'q-1'

const row = (driver: Driver, id: string, turn = 'idle') =>
  driver.line({
    jsonrpc: '2.0',
    method: '_ai.localix/sessions/changed',
    params: {
      op: 'created',
      sessionId: id,
      session: {
        sessionId: id,
        cwd: '/w',
        updatedAt: '2026-11-29T12:00:00.000Z',
        _meta: { 'ai.localix/turn': { state: turn }, 'ai.localix/origin': 'made' },
      },
      cursor: 'Lm2pQ7xR4vNa:13',
    },
  })

const update = (session: string, body: object) => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { sessionId: session, update: body },
})
const SAID = update(OTHER, {
  sessionUpdate: 'user_message_chunk',
  messageId: 'm1',
  content: { type: 'text', text: 'old' },
})

function opened(id: SessionId = SID): Driver {
  const driver = new Driver().ready()
  if (id !== SID) row(driver, id)
  driver.intent({ type: 'session.open', id })
  driver.answer('session/resume', pageResult([]))
  return driver
}

/** The other chat read for a prompt, its turn waiting on its question, so it is not closed. */
function read(): Driver {
  const driver = opened()
  row(driver, OTHER, 'waiting')
  const part: PromptPart = {
    kind: 'context',
    source: 'session',
    label: 'Earlier chat',
    text: '',
    ref: OTHER,
  }
  driver.intent({ type: 'prompt', session: SID, key: must(promptKey('k1')), parts: [part] })
  driver.answer('session/resume', pageResult([SAID]))
  return driver
}

const QUESTIONS = [
  {
    kind: 'permission',
    question: {
      method: 'session/request_permission',
      params: {
        title: 'Run ls',
        subject: { type: 'tool_call', toolCall: { toolCallId: 'ls-1', title: 'Run ls' } },
        options: [{ optionId: 'yes', name: 'Yes', kind: 'allow_once' }],
      },
    },
    answer: { kind: 'option', option: 'yes' },
    result: { outcome: { outcome: 'selected', optionId: 'yes' } },
    cancelled: { outcome: { outcome: 'cancelled' } },
  },
  {
    kind: 'form',
    question: {
      method: 'elicitation/create',
      params: {
        mode: 'form',
        message: 'Which name?',
        requestedSchema: { type: 'object', properties: { name: { type: 'string' } } },
      },
    },
    answer: { kind: 'form', values: { name: 'ana' } },
    result: { action: 'accept', content: { name: 'ana' } },
    cancelled: { action: 'cancel' },
  },
] as const

const answers = (driver: Driver) =>
  driver.sent().flatMap((sent) => (sent.id === ASK ? [sent.result] : []))
const withdrawn = (driver: Driver) =>
  driver.line({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: ASK } })
const asksOf = (driver: Driver, chat: SessionId) => driver.view.open[chat]?.asks ?? []

describe.each(QUESTIONS)(
  'a $kind of a chat not open here',
  ({ question, answer, result, cancelled }) => {
    const asks = (driver: Driver, session: string) =>
      driver.line({
        jsonrpc: '2.0',
        id: ASK,
        method: question.method,
        params: { sessionId: session, ...question.params },
      })

    test('read for a prompt: it is not answered, and the person is told of it', () => {
      const driver = read()
      asks(driver, OTHER)
      expect(answers(driver)).toEqual([])
      expect(driver.of('notify')).toMatchObject([{ session: OTHER }])
    })

    test('it is shown once the chat is opened here, and answered then', () => {
      const driver = read()
      asks(driver, OTHER)
      driver.intent({ type: 'session.open', id: OTHER })
      expect(asksOf(driver, OTHER)).toEqual([])
      driver.answer('session/resume', pageResult([SAID]))
      expect(asksOf(driver, OTHER)).toHaveLength(1)
      const ask = must(asksOf(driver, OTHER)[0]).id
      driver.intent({ type: 'answer', session: OTHER, ask, answer })
      expect(answers(driver)).toEqual([result])
    })

    test('answered elsewhere, it is gone here', () => {
      const driver = read()
      asks(driver, OTHER)
      withdrawn(driver)
      expect(answers(driver)).toEqual([cancelled])
      driver.intent({ type: 'session.open', id: OTHER })
      driver.answer('session/resume', pageResult([SAID]))
      expect(asksOf(driver, OTHER)).toEqual([])
    })

    test('it went with the daemon', () => {
      const driver = read()
      asks(driver, OTHER)
      driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
      expect(driver.state.unshown).toEqual({})
    })

    test('a chat let go to make room for others keeps its question', () => {
      const driver = opened(OTHER)
      for (let n = 0; n < 9; n += 1) {
        row(driver, `more-${n}`)
        driver.intent({ type: 'session.open', id: must(sessionId(`more-${n}`)) })
        driver.answer('session/resume', pageResult([]))
      }
      expect(driver.view.open[OTHER]).toBeUndefined()
      asks(driver, OTHER)
      expect(answers(driver)).toEqual([])
    })
  },
)

test("a subagent's question no word ties to a chat waits until one announces it", () => {
  const driver = opened()
  const [permission] = QUESTIONS
  const { method, params } = permission.question
  driver.line({ jsonrpc: '2.0', id: ASK, method, params: { sessionId: 'child-1', ...params } })
  expect(answers(driver)).toEqual([])
  expect(driver.of('notify')).toEqual([])
  driver.line(update(SID, { sessionUpdate: 'subagent_update', sessionId: 'child-1', title: 'Dig' }))
  expect(asksOf(driver, SID)).toHaveLength(1)
})
