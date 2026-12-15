/**
 * A `serve` older than the `acp` that reached it, kept because ending it would end its work
 * (TERM-133, `ai.localix/outdated` on the `initialize` answer): the connection's view says which
 * versions met and whether it was idle, so the window can offer the person a restart; a current
 * one says nothing, and an idleness this client does not know reads as unknown.
 */
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'
import { initResult } from './support/fixtures.ts'

function greet(outdated: unknown) {
  const driver = new Driver()
  driver.event({ kind: 'spawned' })
  const answer = initResult()
  const told = outdated === undefined ? {} : { 'ai.localix/outdated': outdated }
  driver.event({ kind: 'connected', answer: { ...answer, _meta: { ...answer['_meta'], ...told } } })
  return driver.view.connection
}

describe('an older serve kept', () => {
  test('is told with both versions and whether it was idle', () => {
    const connection = greet({ serveVersion: '0.8.0', acpVersion: '0.9.0', idle: 'no' })
    expect(connection.phase).toBe('ready')
    expect(connection.outdated).toEqual({ serve: '0.8.0', acp: '0.9.0', idle: 'no' })
  })

  test('with no version of its own, or an idleness not known here, says so', () => {
    expect(greet({ acpVersion: '0.9.0', idle: 'later' }).outdated).toEqual({
      serve: null,
      acp: '0.9.0',
      idle: 'unknown',
    })
  })

  test('a current serve says nothing', () => {
    expect(greet(undefined).outdated).toBeUndefined()
  })
})
