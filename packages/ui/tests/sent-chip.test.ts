/**
 * What a click on a chip of a sent message opens: a page at its address, wherever the host shows
 * pages; every other gathered context, and a page sent before its address was kept, opens the
 * text that was sent instead (null here).
 */
import { describe, expect, test } from 'bun:test'

import type { PromptPart } from '@localix-code/contracts'

import { sentOpens } from '../src/session/items/sent-opens.ts'

type Context = Extract<PromptPart, { kind: 'context' }>
const part = (over: Partial<Context>): Context => ({
  kind: 'context',
  source: 'page',
  label: 'Docs',
  text: 'Page: Docs',
  ref: 'https://e.com/docs',
  ...over,
})

describe('sentOpens', () => {
  test('a page with its address shows it, the page it came from not known any more', () => {
    expect(sentOpens(part({}))).toEqual({
      type: 'ref.show',
      ref: { kind: 'page', target: null, url: 'https://e.com/docs', label: 'Docs', epoch: null },
    })
  })

  test("comments on a page's elements open the page they are on", () => {
    expect(sentOpens(part({ source: 'element', label: 'Comments on Docs' }))).toEqual({
      type: 'ref.show',
      ref: {
        kind: 'page',
        target: null,
        url: 'https://e.com/docs',
        label: 'https://e.com/docs',
        epoch: null,
      },
    })
  })

  test('a page sent without its address, and every other source, opens nothing', () => {
    expect(sentOpens(part({ ref: null }))).toBeNull()
    expect(sentOpens(part({ source: 'terminal', ref: null }))).toBeNull()
    expect(sentOpens(part({ source: 'session', ref: 's1' }))).toBeNull()
  })
})
