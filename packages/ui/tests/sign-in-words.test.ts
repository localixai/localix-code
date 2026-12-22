/** A refused sign-in in words a person can act on, any other reason as the agent said it. */
import { expect, test } from 'bun:test'

import { plainRefusal } from '../src/home/sign-in-words.ts'

test('a key looked for in the environment says where, and what else there is', () => {
  expect(plainRefusal('Internal error: CODEX_API_KEY or OPENAI_API_KEY is not set')).toBe(
    'This way takes its key from CODEX_API_KEY or OPENAI_API_KEY on the computer, and it is not ' +
      'set there. Choose another way, or set it and try again.',
  )
  expect(plainRefusal('GEMINI_API_KEY is not set on this machine.')).toContain('GEMINI_API_KEY on')
})

test('a protocol’s lead goes, the reason stays as it was said', () => {
  expect(plainRefusal('Internal error: the browser did not come back in time')).toBe(
    'the browser did not come back in time',
  )
  expect(plainRefusal('Error: denied')).toBe('denied')
  expect(plainRefusal('Internal error:')).toBe('Internal error:')
})
