//! A file's picture is found as the side's tree finds it: name, start of name, longest extension.
import { expect, test } from 'bun:test'
import { glyphKey } from './glyph-table'

const table = {
  file: 'file', folder: 'folder',
  names: { 'package.json': 'npm', dockerfile: 'docker' },
  starts: { '.e': 'short', 'tsconfig.': 'tsconfig', '.env': 'dotenv' },
  exts: { ts: 'ts', 'd.ts': 'tsdef', rs: 'rust', md: 'markdown' },
  svgs: {},
}

test('a picture is the whole name first, then a start of it, then the longest extension, then a file', () => {
  expect(glyphKey(table, 'Package.json')).toBe('npm')
  expect(glyphKey(table, 'Dockerfile')).toBe('docker')
  expect(glyphKey(table, 'tsconfig.base.json')).toBe('tsconfig')
  expect(glyphKey(table, '.env.local')).toBe('dotenv')
  expect(glyphKey(table, 'types.d.ts')).toBe('tsdef')
  expect(glyphKey(table, 'main.TS')).toBe('ts')
  expect(glyphKey(table, 'lib.rs')).toBe('rust')
  expect(glyphKey(table, 'notes')).toBe('file')
  expect(glyphKey(table, '.md')).toBe('file')
  expect(glyphKey(table, 'src', true)).toBe('folder')
})

test('with no table from the host there is no picture, and the page draws its line glyph', () => {
  expect(glyphKey(null, 'a.rs')).toBeNull()
  expect(glyphKey(undefined, 'src', true)).toBeNull()
})
