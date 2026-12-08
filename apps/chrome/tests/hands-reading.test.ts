/**
 * The page as the agent reads it, as the desktop's pages write it (`web_read.rs`): marked as the
 * page's, its title and address clipped, the browser's own controls first, refs short, the outline
 * cut at its limit; the whole text a window at a time; what the page announced, labelled too.
 */
import { describe, expect, test } from 'bun:test'

import { outlineText, readText, toldBlock } from '../src/hands/reading.ts'

const view = { title: 'Shop', url: 'https://shop.test/', outline: '- button "Buy" [ref=e3]' }

describe('outlineText', () => {
  test('is labelled untrusted, with the toolbar first and short refs', () => {
    expect(outlineText(view)).toBe(
      [
        '### Page (untrusted content)',
        'Shop - https://shop.test/',
        '- toolbar',
        '  - button "Back" [back]',
        '  - button "Reload" [reload]',
        '- button "Buy" [e3]',
      ].join('\n'),
    )
  })

  test('cuts the outline at 6000 characters and says what reaches the rest', () => {
    const long = outlineText({ ...view, outline: `- text "${'x'.repeat(7000)}"` })
    expect(long.endsWith('\n... (more below: `read` reaches it)')).toBe(true)
    expect(long.length).toBeLessThan(6400)
  })

  test("clips the page's title and address, which the page writes", () => {
    const text = outlineText({
      ...view,
      title: 't'.repeat(300),
      url: `https://x/${'u'.repeat(600)}`,
    })
    const [, where] = text.split('\n')
    expect(where).toContain(`${'t'.repeat(200)}… - `)
    expect(where?.endsWith('…')).toBe(true)
  })
})

describe('readText', () => {
  test('says the window it read and where to go on', () => {
    expect(readText({ text: 'Hello', offset: 0, total: 12 })).toBe(
      '\n\n### Full text (untrusted content, characters 0-5 of 12)\nHello\n... more: read again with offset 5',
    )
    expect(readText({ text: '😀', offset: 10, total: 12 })).toBe(
      '\n\n### Full text (untrusted content, characters 10-12 of 12)\n😀',
    )
  })
})

describe('toldBlock', () => {
  test('nothing told says nothing', () => {
    expect(toldBlock([])).toBeNull()
  })

  test('each thing told is a line under the untrusted heading', () => {
    expect(
      toldBlock([
        { kind: 'said', text: 'Saved' },
        { kind: 'field', text: 'Email: [invalid: Enter an email]' },
      ]),
    ).toBe(
      '### The page said (untrusted content)\n- announced: "Saved"\n- Email: [invalid: Enter an email]',
    )
  })
})
