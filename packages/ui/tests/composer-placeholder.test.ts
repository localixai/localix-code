/**
 * The composer's placeholder says what the field takes, from one table: a new chat's invitation
 * (on a phone without its keys), a reply in a chat under way, and a queued message while the
 * agent works.
 */
import { describe, expect, test } from 'bun:test'

import { placeholderOf } from '../src/composer/composer-field.tsx'

describe('the placeholder', () => {
  test('a new chat asks for anything and names its keys', () => {
    expect(placeholderOf({ busy: false, underWay: false })).toBe(
      'Ask anything — / for commands, @ for files',
    )
  })

  test('a phone’s new chat only asks, its keys being in the + menu', () => {
    expect(placeholderOf({ busy: false, underWay: false, short: true })).toBe('Ask anything')
    expect(placeholderOf({ busy: false, underWay: true, short: true })).toBe('Reply…')
  })

  test('a chat under way asks for a reply', () => {
    expect(placeholderOf({ busy: false, underWay: true })).toBe('Reply…')
  })

  test('while the agent works, what is typed queues', () => {
    expect(placeholderOf({ busy: true, underWay: true })).toBe('Type to queue…')
    expect(placeholderOf({ busy: true, underWay: false })).toBe('Type to queue…')
  })
})
