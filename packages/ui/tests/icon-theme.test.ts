/**
 * Which icon of the editor's theme a path gets: exact name, longest extension, the language its
 * extension means, then the theme's default; folders by name, then the folder icon.
 */
import { expect, test } from 'bun:test'

import type { FileIconDef, FileIconTheme } from '@localix-code/contracts'

import { extensionsOf, iconFor, indexTheme } from '../src/lib/icon-theme.ts'

const glyph = (char: string): FileIconDef => ({
  kind: 'glyph',
  font: 'f',
  char,
  color: null,
  size: null,
})

const THEME: FileIconTheme = {
  fonts: [],
  icons: {
    file: glyph('F'),
    folder: glyph('D'),
    src: glyph('S'),
    pkg: glyph('P'),
    test: glyph('T'),
    ts: glyph('t'),
    md: glyph('m'),
    png: { kind: 'image', src: 'https://x/png.svg' },
  },
  file: 'file',
  folder: 'folder',
  folderOpen: null,
  names: { 'Package.json': 'pkg' },
  extensions: { 'test.ts': 'test', md: 'md', PNG: 'png' },
  languages: { typescript: 'ts' },
  folderNames: { src: 'src' },
}

const index = indexTheme(THEME)
const char = (path: string, folder = false) => {
  const icon = iconFor(index, path, folder)
  return icon && 'char' in icon ? icon.char : (icon?.src ?? null)
}

test('the extensions of a name, longest first', () => {
  expect(extensionsOf('a.test.ts')).toEqual(['test.ts', 'ts'])
  expect(extensionsOf('Makefile')).toEqual([])
})

test('a file: exact name, longest extension, language, default', () => {
  expect(char('/w/package.json')).toBe('P')
  expect(char('/w/src/a.test.ts')).toBe('T')
  expect(char('/w/src/a.ts')).toBe('t')
  expect(char('/w/README.md')).toBe('m')
  expect(char('/w/logo.png')).toBe('https://x/png.svg')
  expect(char('/w/Makefile')).toBe('F')
})

test('a folder: by name, then the folder icon', () => {
  expect(char('/w/src', true)).toBe('S')
  expect(char('/w/docs', true)).toBe('D')
})

test('a theme without defaults draws nothing for what it does not know', () => {
  const bare = indexTheme({ ...THEME, file: null, folder: null })
  expect(iconFor(bare, '/w/x.unknown', false)).toBeNull()
  expect(iconFor(bare, '/w/docs', true)).toBeNull()
})
