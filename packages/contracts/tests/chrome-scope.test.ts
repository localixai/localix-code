/**
 * A chat's scope in Chrome travels in the relayed request's `params._meta`: read when it is a
 * fitting string, none when absent, refused when present and not one.
 */
import { describe, expect, test } from 'bun:test'

import { CHROME_SCOPE_KEY, CHROME_SCOPE_MAX, readScope, scopeMeta } from '../src/index.ts'

describe('readScope', () => {
  test('reads what scopeMeta wrote', () => {
    expect(readScope({ name: 'window', _meta: scopeMeta('chat-1') })).toEqual({
      ok: true,
      scope: 'chat-1',
    })
  })

  test('is none when the request names no scope', () => {
    for (const params of [undefined, null, 'x', [], {}, { _meta: {} }, { _meta: 3 }]) {
      expect(readScope(params)).toEqual({ ok: true, scope: null })
    }
  })

  test('refuses a scope that is empty, too long or not a string', () => {
    for (const scope of ['', 'x'.repeat(CHROME_SCOPE_MAX + 1), 7, null, {}]) {
      expect(readScope({ _meta: { [CHROME_SCOPE_KEY]: scope } })).toEqual({ ok: false })
    }
    expect(readScope({ _meta: scopeMeta('x'.repeat(CHROME_SCOPE_MAX)) }).ok).toBe(true)
  })
})
