/**
 * The workspace narrows the side first, then the panes: the side with the window to its least, then
 * out of the way (the page's one rail is the host's); the documents and the chat into one pane,
 * parting again only past the line (`panes.ts`).
 */
import { describe, expect, test } from 'bun:test'

import {
  CHAT,
  CHAT_LEAST,
  SIDE,
  SIDE_MAX,
  SIDE_MIN,
  besideChat,
  chatWidth,
  fit,
} from '../src/workspace/panes.ts'

// The widths are ported from the former Mac app (branch `archive/old-apps`,
// `apps/desktop/src/browser/split.rs`, `strip.rs`).
const NEED = 809 // the chat's 320, a gap, the documents' 488

describe('the workspace narrows the side first, then the panes', () => {
  test('the documents beside the chat need 809, and nothing merges without documents', () => {
    expect(besideChat(true)).toBe(NEED)
    expect(besideChat(false)).toBeNull()
  })

  test('a wide window shows the whole side and the two panes side by side', () => {
    expect(fit({ width: 1440, docs: true, merged: false })).toEqual({ side: SIDE, merged: false })
  })

  test('the side narrows with the window, only to its least, then steps out of the way', () => {
    expect(fit({ width: NEED + 300, docs: true, merged: false }).side).toBe(300)
    expect(fit({ width: NEED + SIDE_MIN, docs: true, merged: false }).side).toBe(SIDE_MIN)
    expect(fit({ width: NEED + SIDE_MIN - 1, docs: true, merged: false }).side).toBeNull()
  })

  test('narrower than both panes, they become one pane', () => {
    expect(fit({ width: NEED, docs: true, merged: false }).merged).toBe(false)
    expect(fit({ width: NEED - 1, docs: true, merged: false }).merged).toBe(true)
  })

  test('merged, they part again only 24 past the line, so a resize does not flicker', () => {
    expect(fit({ width: NEED + 23, docs: true, merged: true }).merged).toBe(true)
    expect(fit({ width: NEED + 24, docs: true, merged: true }).merged).toBe(false)
  })

  test('with no documents the chat alone needs its least; a phone shows the chat alone', () => {
    expect(fit({ width: 1024, docs: false, merged: false })).toEqual({ side: SIDE, merged: false })
    expect(fit({ width: CHAT_LEAST + SIDE_MIN - 1, docs: false, merged: false }).side).toBeNull()
    expect(fit({ width: 346, docs: false, merged: false })).toEqual({ side: null, merged: false })
    expect(fit({ width: 346, docs: true, merged: false })).toEqual({ side: null, merged: true })
  })
})

describe('the widths the person drags are kept within what the window allows', () => {
  test('the side as dragged, never past its widest or half the workspace', () => {
    expect(fit({ width: 1440, docs: true, merged: false, wanted: 360 }).side).toBe(360)
    expect(fit({ width: 2400, docs: true, merged: false, wanted: 900 }).side).toBe(SIDE_MAX)
    expect(fit({ width: 1000, docs: false, merged: false, wanted: 480 }).side).toBe(480)
    expect(fit({ width: 900, docs: false, merged: false, wanted: 480 }).side).toBe(450)
  })

  test('the side as dragged still gives way to the panes before it steps out', () => {
    expect(fit({ width: NEED + 300, docs: true, merged: false, wanted: 400 }).side).toBe(300)
  })

  test('the chat as dragged, between its least and what leaves the documents theirs', () => {
    expect(chatWidth(1400)).toBe(CHAT)
    expect(chatWidth(1400, 700)).toBe(700)
    expect(chatWidth(1400, 1200)).toBe(1400 - 1 - 488)
    expect(chatWidth(1400, 100)).toBe(CHAT_LEAST)
    expect(chatWidth(NEED - 50, 600)).toBe(CHAT_LEAST)
  })
})
