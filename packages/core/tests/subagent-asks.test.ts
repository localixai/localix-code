/**
 * What a subagent with a session of its own asks about the end of its chat's turn. It may work on
 * after that turn (`background`), and the daemon withdraws none of its questions then: each waits on
 * the screen until it is answered or withdrawn, holds up nothing of the chat's, and leaves the chat
 * idle again as it was.
 */
import { describe, expect, test } from 'bun:test'

import { promptKey } from '@localix-code/contracts'

import type { Driver } from './support/driver.ts'
import { must, SID } from './support/driver.ts'
import { CHILD, launched, on, opened, state } from './support/subagent.ts'

const PERMISSION = {
  method: 'session/request_permission',
  params: {
    sessionId: CHILD,
    title: 'Run ls',
    subject: { type: 'tool_call', toolCall: { toolCallId: 'ls-1', title: 'Run ls' } },
    options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
  },
}
const FORM = {
  method: 'elicitation/create',
  params: {
    sessionId: CHILD,
    mode: 'form',
    message: 'Which name?',
    requestedSchema: { type: 'object', properties: { name: { type: 'string' } } },
  },
}
const QUESTIONS = [
  {
    kind: 'permission',
    question: PERMISSION,
    answer: { kind: 'option', option: 'allow' },
    result: { outcome: { outcome: 'selected', optionId: 'allow' } },
    cancelled: { outcome: { outcome: 'cancelled' } },
  },
  {
    kind: 'form',
    question: FORM,
    answer: { kind: 'form', values: { name: 'ana' } },
    result: { action: 'accept', content: { name: 'ana' } },
    cancelled: { action: 'cancel' },
  },
] as const

const ASK = 61
const asks = (driver: Driver, question: object) =>
  driver.line({ jsonrpc: '2.0', id: ASK, ...question })
const withdraws = (driver: Driver) =>
  driver.line({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: ASK } })
const answersSent = (driver: Driver) =>
  driver.sent().flatMap((sent) => (sent.id === ASK ? [sent.result] : []))
const chat = (driver: Driver) => must(driver.view.open[SID])

/** The chat's turn ends, its subagent working on. */
const turnEnds = (driver: Driver, stopReason = 'end_turn') =>
  driver.line(
    on(SID, {
      ...state('idle', { stopReason }),
      background: [{ type: 'subagent', sessionId: CHILD }],
    }),
  )

function working(): Driver {
  const driver = opened()
  launched(driver)
  return driver
}

const prompt = (driver: Driver, key: string) =>
  driver.intent({
    type: 'prompt',
    session: SID,
    key: must(promptKey(key)),
    parts: [{ kind: 'text', text: 'and this' }],
  })

const ENDED = { state: 'idle', since: 7, stopReason: 'end_turn' }

describe.each(QUESTIONS)(
  "a subagent's $kind and the end of the chat's turn",
  ({ question, answer, result, cancelled }) => {
    const answered = (driver: Driver) =>
      driver.intent({ type: 'answer', session: SID, ask: must(chat(driver).asks[0]).id, answer })

    test('open as the turn ends, it stays until answered, and the chat is idle', () => {
      const driver = working()
      asks(driver, question)
      turnEnds(driver)
      expect(chat(driver).asks).toHaveLength(1)
      expect(chat(driver).turn.state).toBe('waiting')
      expect(answersSent(driver)).toEqual([])
      answered(driver)
      expect(answersSent(driver)).toEqual([result])
      expect(chat(driver)).toMatchObject({ asks: [], turn: ENDED })
    })

    test('asked of an idle chat, it leaves the chat idle once answered or withdrawn', () => {
      const driver = working()
      turnEnds(driver)
      asks(driver, question)
      expect(chat(driver).turn.state).toBe('waiting')
      answered(driver)
      expect(chat(driver)).toMatchObject({ turn: ENDED })
      asks(driver, question)
      withdraws(driver)
      expect(answersSent(driver)).toEqual([result, cancelled])
      expect(chat(driver)).toMatchObject({ asks: [], turn: ENDED })
    })

    test('it holds neither the queue nor a new prompt, whose turn then waits on it', () => {
      const driver = working()
      asks(driver, question)
      prompt(driver, 'k1')
      expect(chat(driver).queue).toHaveLength(1)
      turnEnds(driver)
      expect(chat(driver).queue).toEqual([])
      expect(driver.count('session/prompt')).toBe(1)
      driver.line(on(SID, state('running')))
      expect(chat(driver).turn).toMatchObject({ state: 'waiting', since: 7 })
      turnEnds(driver)
      prompt(driver, 'k2')
      expect(driver.count('session/prompt')).toBe(2)
      driver.line(on(SID, state('running')))
      answered(driver)
      expect(chat(driver).turn.state).toBe('running')
    })

    test('it outlives a turn that was cancelled, until the daemon withdraws it', () => {
      const driver = working()
      asks(driver, question)
      turnEnds(driver, 'cancelled')
      expect(chat(driver).asks).toHaveLength(1)
      withdraws(driver)
      expect(answersSent(driver)).toEqual([cancelled])
      expect(chat(driver).turn).toMatchObject({ state: 'idle', stopReason: 'cancelled' })
    })

    test('a Stop pressed while it waits in an idle chat holds no later queue', () => {
      const driver = working()
      turnEnds(driver)
      asks(driver, question)
      driver.intent({ type: 'cancel', session: SID })
      withdraws(driver)
      prompt(driver, 'k1')
      driver.line(on(SID, state('running')))
      prompt(driver, 'k2')
      turnEnds(driver)
      expect(chat(driver).queueHeld).toBe(false)
      expect(driver.count('session/prompt')).toBe(2)
    })

    test('the daemon gone, the chat it waited in is idle', () => {
      const driver = working()
      turnEnds(driver)
      asks(driver, question)
      driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
      expect(chat(driver)).toMatchObject({ asks: [], turn: ENDED })
    })
  },
)
