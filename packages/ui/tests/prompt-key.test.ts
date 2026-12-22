/**
 * A new prompt's key: a UUID wherever the page runs, also where the browser offers no
 * `crypto.randomUUID` (a page loaded from a string, as the app's window loads the chat, is no
 * secure context), and a new one each time.
 */
import { afterEach, describe, expect, test } from 'bun:test'

import { newPromptKey } from '../src/lib/prompt-key.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const own = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID')

afterEach(() => {
  if (own) Object.defineProperty(globalThis.crypto, 'randomUUID', own)
  // Where it is the prototype's, what the test put over it goes.
  else Reflect.deleteProperty(globalThis.crypto, 'randomUUID')
})

describe('newPromptKey', () => {
  test('a UUID, a new one each time', () => {
    const [a, b] = [newPromptKey(), newPromptKey()]
    expect(a).toMatch(UUID)
    expect(b).toMatch(UUID)
    expect(a).not.toBe(b)
  })

  test('a UUID where the page has no randomUUID', () => {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true })
    expect(newPromptKey()).toMatch(UUID)
  })
})
