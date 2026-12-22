/**
 * An agent signed in through the daemon asks the person what it cannot do on its own machine
 * (ACP's elicitation tied to the `auth/login` request, `requestId`): a link to open, or a form (a
 * key, a code). The question belongs to that sign-in, not to a chat: it is shown with the agent
 * (`view.agents.asking`) and answered like any question; the link's completion, the login's end
 * or the daemon going away takes it away.
 */
import { describe, expect, test } from 'bun:test'

import { askId, harnessId } from '@localix-code/contracts'

import { Driver, must } from './support/driver.ts'

const CLAUDE = must(harnessId('claude-acp'))

function signingIn(): { driver: Driver; login: number | string } {
  const driver = new Driver().ready()
  driver.intent({ type: 'agent.signin', id: CLAUDE, method: 'openrouter' })
  const login = driver.last('auth/login')?.id
  if (login === undefined) throw new Error('no auth/login was sent')
  return { driver, login }
}

const link = (requestId: number | string) => ({
  jsonrpc: '2.0',
  id: 'e-1',
  method: 'elicitation/create',
  params: {
    requestId,
    mode: 'url',
    elicitationId: 'el-1',
    message: 'Sign in to OpenRouter',
    url: 'https://openrouter.ai/auth?x=1',
  },
})

describe('a sign-in that asks', () => {
  test('a link the sign-in asks for is shown with its agent, and accepted', () => {
    const { driver, login } = signingIn()
    driver.line(link(login))
    expect(driver.view.agents.asking).toEqual({
      id: CLAUDE,
      ask: {
        kind: 'link',
        id: must(askId('e-1')),
        message: 'Sign in to OpenRouter',
        url: 'https://openrouter.ai/auth?x=1',
      },
    })
    driver.intent({
      type: 'answer',
      session: null,
      ask: must(askId('e-1')),
      answer: { kind: 'accept' },
    })
    expect(driver.sent().at(-1)).toEqual({
      jsonrpc: '2.0',
      id: 'e-1',
      result: { action: 'accept' },
    })
    // Opened: the sign-in goes on in the browser, the agent still busy signing in.
    expect(driver.view.agents.asking).toBeNull()
    expect(driver.view.agents.busy).toEqual({ [CLAUDE]: 'signin' })
  })

  test('the request is numbered on the wire, not by the core: the running sign-in takes it', () => {
    const { driver, login } = signingIn()
    driver.line(link(Number(login) + 977))
    expect(driver.view.agents.asking?.id).toBe(CLAUDE)
  })

  test('the link’s completion takes it away', () => {
    const { driver, login } = signingIn()
    driver.line(link(login))
    driver.line({
      jsonrpc: '2.0',
      method: 'elicitation/complete',
      params: { elicitationId: 'el-1' },
    })
    expect(driver.view.agents.asking).toBeNull()
  })
})

describe('a sign-in that asks a key', () => {
  test('a key asked by a form is answered with the value', () => {
    const { driver, login } = signingIn()
    driver.line({
      jsonrpc: '2.0',
      id: 'e-2',
      method: 'elicitation/create',
      params: {
        requestId: login,
        mode: 'form',
        message: 'Your OpenRouter key',
        requestedSchema: {
          type: 'object',
          properties: {
            key: { type: 'string', title: 'Key', _meta: { 'ai.localix/secret': true } },
          },
          required: ['key'],
        },
      },
    })
    expect(driver.view.agents.asking?.ask.kind).toBe('form')
    // A key is typed hidden: the agent marks it secret.
    const ask = driver.view.agents.asking?.ask
    expect(ask && 'fields' in ask ? ask.fields.map((field) => field.secret) : null).toEqual([true])
    driver.intent({
      type: 'answer',
      session: null,
      ask: must(askId('e-2')),
      answer: { kind: 'form', values: { key: 'sk-or-1' } },
    })
    expect(driver.sent().at(-1)).toEqual({
      jsonrpc: '2.0',
      id: 'e-2',
      result: { action: 'accept', content: { key: 'sk-or-1' } },
    })
    expect(driver.view.agents.asking).toBeNull()
  })
})

const open = (driver: Driver) =>
  driver.intent({
    type: 'answer',
    session: null,
    ask: must(askId('e-1')),
    answer: { kind: 'accept' },
  })

describe('a sign-in page the person opened', () => {
  test('its agent waits for the browser, with the page kept to open again', () => {
    const { driver, login } = signingIn()
    driver.line(link(login))
    open(driver)
    expect(driver.view.agents.asking).toBeNull()
    expect(driver.view.agents.waiting).toEqual({
      id: CLAUDE,
      url: 'https://openrouter.ai/auth?x=1',
      message: 'Sign in to OpenRouter',
    })
  })

  test('the login’s end, or the person cancelling, ends the wait', () => {
    const ended = signingIn()
    ended.driver.line(link(ended.login))
    open(ended.driver)
    ended.driver.answer('auth/login', {})
    expect(ended.driver.view.agents.waiting).toBeNull()
    const cancelled = signingIn()
    cancelled.driver.line(link(cancelled.login))
    open(cancelled.driver)
    cancelled.driver.intent({ type: 'agent.signin.cancel', id: CLAUDE })
    expect(cancelled.driver.view.agents.waiting).toBeNull()
  })

  test('a page declined is not waited on', () => {
    const { driver, login } = signingIn()
    driver.line(link(login))
    driver.intent({
      type: 'answer',
      session: null,
      ask: must(askId('e-1')),
      answer: { kind: 'decline' },
    })
    expect(driver.view.agents.waiting).toBeNull()
  })
})

describe('what ends a sign-in question', () => {
  test('the login’s end takes its question away', () => {
    const { driver, login } = signingIn()
    driver.line(link(login))
    driver.answer('auth/login', {})
    expect(driver.view.agents.asking).toBeNull()
  })

  test('a question tied to a request while no sign-in runs is declined', () => {
    const { driver, login } = signingIn()
    driver.answer('auth/login', {})
    driver.line(link(login))
    expect(driver.view.agents.asking).toBeNull()
    expect(driver.sent().at(-1)).toEqual({
      jsonrpc: '2.0',
      id: 'e-1',
      result: { action: 'decline' },
    })
  })
})
