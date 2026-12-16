/**
 * A sign-in the person stops: a browser page closed, a key not given. Its `auth/login` is given up
 * (`$/cancel_request` on the wire, as the SDK sends it), what it asked is answered as cancelled,
 * and the agent is free at once, with nothing said: stopping is no failure. A sign-in runs beside
 * an install, one sign-in at a time; a new one takes the place of the one left behind.
 */
import { describe, expect, test } from 'bun:test'

import { askId, harnessId } from '@localix-code/contracts'

import { Driver, must } from './support/driver.ts'

const CLI = must(harnessId('localix-cli'))
const CODEX = must(harnessId('codex-acp'))

function signingIn(driver = new Driver().ready()): { driver: Driver; login: number | string } {
  driver.intent({ type: 'agent.signin', id: CLI, method: 'openrouter' })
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

describe('stopping a sign-in', () => {
  test('its auth/login is cancelled on the wire and the agent is free, nothing said', () => {
    const { driver, login } = signingIn()
    driver.intent({ type: 'agent.signin.cancel', id: CLI })
    expect(driver.last('$/cancel_request')).toEqual({
      jsonrpc: '2.0',
      method: '$/cancel_request',
      params: { requestId: login },
    })
    expect(driver.view.agents.busy).toEqual({})
    expect(driver.view.agents.failed).toBeNull()
  })

  test('a link still open is answered as cancelled and goes', () => {
    const { driver, login } = signingIn()
    driver.line(link(login))
    driver.intent({ type: 'agent.signin.cancel', id: CLI })
    expect(driver.sent()).toContainEqual({
      jsonrpc: '2.0',
      id: 'e-1',
      result: { action: 'cancel' },
    })
    expect(driver.view.agents.asking).toBeNull()
  })

  test('the late answer of a cancelled sign-in is dropped, and Sign In works again', () => {
    const { driver } = signingIn()
    driver.intent({ type: 'agent.signin.cancel', id: CLI })
    driver.fail('auth/login', -32800, 'the request was cancelled')
    expect(driver.view.agents.failed).toBeNull()
    driver.intent({ type: 'agent.signin', id: CLI, method: 'openrouter' })
    expect(driver.count('auth/login')).toBe(2)
    expect(driver.view.agents.busy).toEqual({ [CLI]: 'signin' })
  })

  test('the agent answering cancelled is no failure either', () => {
    const { driver } = signingIn()
    driver.fail('auth/login', -32800, 'The sign-in was cancelled')
    expect(driver.view.agents.busy).toEqual({})
    expect(driver.view.agents.failed).toBeNull()
  })

  test('a real failure is still said, with its agent', () => {
    const { driver } = signingIn()
    driver.fail('auth/login', -32000, 'The browser did not come back in time')
    expect(driver.view.agents.failed).toEqual({
      id: CLI,
      action: 'signin',
      message: 'The browser did not come back in time',
    })
  })

  test('cancelling an agent that is not signing in sends nothing', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agent.signin.cancel', id: CLI })
    expect(driver.count('$/cancel_request')).toBe(0)
  })
})

describe('what runs at once', () => {
  test('a sign-in runs while another agent is installed', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agent.add', id: CODEX, force: false })
    signingIn(driver)
    expect(driver.view.agents.busy).toEqual({ [CODEX]: 'add', [CLI]: 'signin' })
  })

  test('a second install waits for the first, as the daemon runs them', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agent.add', id: CODEX, force: false })
    driver.intent({ type: 'agent.add', id: CLI, force: false })
    expect(driver.count('_ai.localix/harnesses/add')).toBe(1)
  })

  test('a new sign-in takes the place of the one left behind', () => {
    const { driver, login } = signingIn()
    driver.line(link(login))
    driver.intent({ type: 'agent.signin', id: CODEX, method: 'chatgpt' })
    expect(driver.last('$/cancel_request')?.params).toEqual({ requestId: login })
    expect(driver.view.agents.busy).toEqual({ [CODEX]: 'signin' })
    expect(driver.view.agents.asking).toBeNull()
  })

  test('a question asked after the switch belongs to the new sign-in', () => {
    const { driver } = signingIn()
    driver.intent({ type: 'agent.signin', id: CODEX, method: 'chatgpt' })
    const login = driver.last('auth/login')?.id ?? -1
    driver.line(link(login))
    expect(driver.view.agents.asking?.id).toBe(CODEX)
    expect(driver.view.agents.asking?.ask.id).toBe(must(askId('e-1')))
  })
})
