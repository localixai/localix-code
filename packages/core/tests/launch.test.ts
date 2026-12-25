/**
 * A chat started by its first prompt: once `session/new` answers, the session opens, the page
 * is routed to it, the prompt is sent once under its key and the page hears `launch` with no
 * error; when the session is not made, the page hears why and no prompt is sent.
 */
import { describe, expect, test } from 'bun:test'

import type { HostMessage } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'

import { Driver, must, SID, VIEW } from './support/driver.ts'
import { NEW_RESULT } from './support/fixtures.ts'

const KEY = must(promptKey('first-1'))
const PROMPT = { key: KEY, parts: [{ kind: 'text' as const, text: 'fix the build' }] }

function launching(driver: Driver): void {
  driver.event({
    kind: 'workspace',
    workspace: {
      folders: [{ name: 'w', path: '/w' }],
      problems: { errors: 0, warnings: 0 },
      changes: 0,
      git: null,
      gitKnown: true,
    },
  })
  driver.intent({ type: 'session.new', harness: null, cwd: null, prompt: PROMPT, model: null })
}

const launches = (driver: Driver): HostMessage[] =>
  driver.effects.flatMap((effect) =>
    'message' in effect && effect.view === VIEW && 'key' in effect.message ? [effect.message] : [],
  )

describe('a chat started by its first prompt', () => {
  test('the session is made, the prompt sent once under its key, the page told', () => {
    const driver = new Driver().ready()
    launching(driver)
    driver.answer('session/new', NEW_RESULT)
    expect(driver.count('_ai.localix/queue/put')).toBe(1)
    expect(driver.last('_ai.localix/queue/put')?.params).toMatchObject({
      sessionId: SID,
      key: 'first-1',
      prompt: [{ type: 'text', text: 'fix the build' }],
    })
    expect(driver.view.open[SID]?.items.at(-1)).toMatchObject({ kind: 'user', echo: 'sent' })
    expect(launches(driver)).toEqual([
      { type: 'launch', key: KEY, session: SID, error: null, signIn: false },
    ])
  })

  test('a refused session/new tells the page why and sends no prompt', () => {
    const driver = new Driver().ready()
    launching(driver)
    driver.fail('session/new', -32602, 'Invalid params', { reason: 'no such harness' })
    expect(driver.count('_ai.localix/queue/put')).toBe(0)
    expect(launches(driver)).toEqual([
      {
        type: 'launch',
        key: KEY,
        session: null,
        error: 'Could not start the chat: Refused: Invalid params (no such harness)',
        signIn: false,
      },
    ])
    // The host is told which request was refused and how, nothing of what it carried.
    expect(driver.of('refused')).toEqual([{ kind: 'refused', method: 'session/new', code: -32602 }])
  })

  test('a session/new refused for want of a sign-in says so with the reason', () => {
    const driver = new Driver().ready()
    launching(driver)
    driver.fail('session/new', -32000, 'Authentication required')
    expect(launches(driver)).toMatchObject([{ key: KEY, signIn: true }])
  })

  test('the daemon down, or ending before it answers, fails the launch', () => {
    const early = new Driver()
    launching(early)
    expect(early.count('session/new')).toBe(0)
    expect(launches(early)).toMatchObject([
      { key: KEY, error: expect.stringContaining('not running') },
    ])
    const driver = new Driver().ready()
    launching(driver)
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    expect(driver.count('_ai.localix/queue/put')).toBe(0)
    expect(launches(driver)).toMatchObject([
      { key: KEY, error: expect.stringContaining('stopped') },
    ])
  })
})
