/**
 * The editor's keys reach the pages as the manifest contributes them, from the manifest itself:
 * no second table to keep in step.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { contributedBindings, editorOwn } from '../src/own-keys.ts'

const manifest: unknown = JSON.parse(
  readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8'),
)

test("the extension's own keybindings are what the pages are told", () => {
  expect(contributedBindings(manifest)).toEqual({
    'localix.focus': { key: 'ctrl+shift+alt+l', mac: 'ctrl+cmd+l' },
    'localix.addSelection': { key: 'ctrl+shift+alt+k', mac: 'ctrl+cmd+k' },
  })
})

test('a manifest without keys, or an entry without one, gives none for it', () => {
  expect(contributedBindings(null)).toEqual({})
  expect(contributedBindings({ contributes: { keybindings: [{ command: 'a' }] } })).toEqual({})
  expect(
    contributedBindings({ contributes: { keybindings: [{ command: 'a', key: 'ctrl+a' }] } }),
  ).toEqual({ a: { key: 'ctrl+a', mac: 'ctrl+a' } })
})

test('the editor asks for Shift on a drag it would not pass on', () => {
  expect(editorOwn(manifest).dropHint).toContain('Shift')
})
