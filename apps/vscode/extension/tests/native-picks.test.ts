/**
 * The native folder picker's rows and the page menu's arguments: `data-vscode-context` parsed for a
 * file link, a message and a code block.
 */
import { describe, expect, test } from 'bun:test'

import { fileTarget, textTarget } from '../src/commands/webview-context.ts'
import { folderRows } from '../src/pick/pick-rows.ts'

test('a workspace folder is offered by its name, its path beside it, and picked by its path', () => {
  expect(folderRows([{ name: 'shop', path: '/w/shop' }])).toEqual([
    { label: 'shop', description: '/w/shop', value: '/w/shop' },
  ])
})

describe('webview context arguments', () => {
  test('a file link with lines, a folder, and nonsense', () => {
    expect(
      fileTarget({ webviewSection: 'file', path: '/w/a.ts', line: 12, endLine: 14, folder: false }),
    ).toEqual({ path: '/w/a.ts', lines: { start: 12, end: 14 }, folder: false })
    expect(fileTarget({ path: '/w/src', folder: true })).toEqual({
      path: '/w/src',
      lines: null,
      folder: true,
    })
    expect(fileTarget({ path: '/w/a.ts', line: 9, endLine: 3 })?.lines).toEqual({
      start: 9,
      end: 9,
    })
    expect(fileTarget({ path: '' })).toBeNull()
    expect(fileTarget('x')).toBeNull()
  })

  test('a message and a code block', () => {
    expect(textTarget({ webviewSection: 'message', text: 'hi' })).toEqual({
      text: 'hi',
      language: null,
    })
    expect(textTarget({ text: 'ls', language: 'sh' })).toEqual({ text: 'ls', language: 'sh' })
    expect(textTarget({ language: 'sh' })).toBeNull()
  })
})
