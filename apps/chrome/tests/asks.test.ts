/**
 * What a right-click asks the chat beside the tab: the selected text quoted into the draft, and
 * where it waits until the panel reads it, one place per tab.
 */
import { describe, expect, test } from 'bun:test'

import { askKey, askParts, isAsk, MENU } from '../src/asks.ts'

describe('asks', () => {
  test('a selection is quoted into the draft, line by line, with room to write after it', () => {
    expect(askParts(MENU.selection, '  first line\nsecond  ')).toEqual([
      { kind: 'text', text: '> first line\n> second\n\n' },
    ])
  })

  test('the page itself puts nothing in the draft: its chip is there already', () => {
    expect(askParts(MENU.page, '')).toEqual([])
    expect(askParts(MENU.selection, '   ')).toEqual([])
    expect(askParts('someone-else', 'text')).toBeNull()
  })

  test('a long selection is cut to what a draft carries', () => {
    const [part] = askParts(MENU.selection, 'x'.repeat(50_000)) ?? []
    expect(part?.kind === 'text' && part.text.length).toBeLessThan(20_100)
  })

  test('each tab waits on its own key, and only an ask is read back', () => {
    expect(askKey(7)).toBe('ask:7')
    expect(isAsk({ parts: [{ kind: 'text', text: 'hi' }], at: 1 })).toBe(true)
    expect(isAsk({ parts: 'hi' })).toBe(false)
    expect(isAsk(null)).toBe(false)
  })
})
