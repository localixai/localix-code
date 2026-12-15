/**
 * A tab's selection as the prompt takes it: a string the tab answered, and nothing else.
 */
import { describe, expect, test } from 'bun:test'

import { selectionOf } from '../src/page-text.ts'

describe('selectionOf', () => {
  test('takes a string and treats any other answer as no selection', () => {
    expect(selectionOf('this part')).toBe('this part')
    expect(selectionOf(undefined)).toBe('')
    expect(selectionOf(null)).toBe('')
    expect(selectionOf({ text: 'a' })).toBe('')
  })
})
