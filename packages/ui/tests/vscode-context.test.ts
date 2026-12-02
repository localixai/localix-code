/**
 * The `data-vscode-context` the editor's menus read: each section with its keys, the browser's own
 * items left out, lines only when there are some.
 */
import { expect, test } from 'bun:test'

import { codeContext, fileContext, messageContext } from '../src/lib/vscode-context.ts'

test('a file names its path, lines and whether it is a folder', () => {
  expect(JSON.parse(fileContext('/w/a.ts', { start: 12, end: 14 }, false))).toEqual({
    webviewSection: 'file',
    path: '/w/a.ts',
    line: 12,
    endLine: 14,
    folder: false,
    preventDefaultContextMenuItems: true,
  })
  expect(JSON.parse(fileContext('/w/src', null, true))).toEqual({
    webviewSection: 'file',
    path: '/w/src',
    folder: true,
    preventDefaultContextMenuItems: true,
  })
})

test('a message and a code block carry their text', () => {
  expect(JSON.parse(messageContext('hi'))).toEqual({
    webviewSection: 'message',
    text: 'hi',
    preventDefaultContextMenuItems: true,
  })
  expect(JSON.parse(codeContext('ls', 'sh'))).toEqual({
    webviewSection: 'code',
    text: 'ls',
    language: 'sh',
    preventDefaultContextMenuItems: true,
  })
  expect(JSON.parse(codeContext('x', null))).not.toHaveProperty('language')
})
