/**
 * The requests the editor's menus put into the chat, pure: a selection to explain, review or test,
 * and a failed test from the Test Explorer with its message, read from the arguments VS Code
 * hands the command.
 */
import { describe, expect, test } from 'bun:test'

import type { DraftPart } from '@localix-code/contracts'

import { testFailureArgs } from '../src/commands/command-args.ts'
import {
  explainParts,
  reviewParts,
  testFailureParts,
  testsParts,
} from '../src/commands/request-parts.ts'

const PATH = '/shop/src/cart.ts'
const LINES = { start: 14, end: 22 }
const SELECTION: DraftPart = { kind: 'ref', ref: { kind: 'selection', path: PATH, lines: LINES } }

describe('a selection asked about from the editor', () => {
  test('explain, review and tests each send the selection and say what to do with it', () => {
    for (const parts of [explainParts, reviewParts, testsParts].map((make) => make(PATH, LINES))) {
      expect(parts[0]).toEqual(SELECTION)
      expect(parts).toHaveLength(2)
      expect(parts[1]?.kind).toBe('text')
    }
    expect(explainParts(PATH, LINES)[1]).toEqual({
      kind: 'text',
      text: ' Explain this code: what it does and why.',
    })
    expect(reviewParts(PATH, LINES)[1]).toEqual({
      kind: 'text',
      text: ' Review this code: bugs, edge cases and anything unclear.',
    })
    expect(testsParts(PATH, LINES)[1]).toEqual({
      kind: 'text',
      text: ' Write tests for this code, like the tests beside it, and run them.',
    })
  })
})

describe('a failed test from the Test Explorer', () => {
  const failure = {
    test: {
      label: 'a promo code takes its share',
      uri: { fsPath: '/shop/src/cart.test.ts' },
      range: { start: { line: 30, character: 2 }, end: { line: 36, character: 4 } },
    },
    message: { message: { value: 'expected 36 to be 32.4' } },
  }

  test('its name, its lines and its message are read from what VS Code hands the command', () => {
    expect(testFailureArgs(failure)).toEqual({
      name: 'a promo code takes its share',
      path: '/shop/src/cart.test.ts',
      lines: { start: 31, end: 37 },
      message: 'expected 36 to be 32.4',
    })
    expect(testFailureArgs({ ...failure, message: { message: 'plain text' } })?.message).toBe(
      'plain text',
    )
  })

  test('a test with no place in a file is still asked about, by its name and message', () => {
    const args = testFailureArgs({ test: { label: 'suite' }, message: { message: 'boom' } })
    expect(args).toEqual({ name: 'suite', path: null, lines: null, message: 'boom' })
  })

  test('what is not a failed test is refused', () => {
    expect(testFailureArgs(undefined)).toBeNull()
    expect(testFailureArgs({ test: { label: 'x' } })).toBeNull()
    expect(testFailureArgs({ message: { message: 'boom' } })).toBeNull()
  })

  test('the request carries the test lines, the message, and what to do', () => {
    const parts = testFailureParts({
      name: 'adds up',
      path: '/shop/src/cart.test.ts',
      lines: { start: 31, end: 37 },
      message: 'expected 36 to be 32.4',
    })
    expect(parts[0]).toEqual({
      kind: 'ref',
      ref: { kind: 'selection', path: '/shop/src/cart.test.ts', lines: { start: 31, end: 37 } },
    })
    expect(parts[1]).toEqual({
      kind: 'text',
      text: ' The test "adds up" fails:\n\nexpected 36 to be 32.4\n\nFind the cause, fix it and run the test again.',
    })
  })

  test('a test without lines sends its file, one without a file only the words', () => {
    const file = testFailureParts({ name: 'n', path: '/a.test.ts', lines: null, message: 'm' })
    expect(file[0]).toEqual({ kind: 'ref', ref: { kind: 'file', path: '/a.test.ts', lines: null } })
    const bare = testFailureParts({ name: 'n', path: null, lines: null, message: 'm' })
    expect(bare).toHaveLength(1)
    expect(bare[0]?.kind).toBe('text')
  })

  test('a very long message is cut so one failure cannot fill the context', () => {
    const long = 'x'.repeat(10_000)
    const parts = testFailureParts({ name: 'n', path: null, lines: null, message: long })
    const text = parts[0]?.kind === 'text' ? parts[0].text : ''
    expect(text.length).toBeLessThan(4_200)
    expect(text).toContain('…')
  })
})
