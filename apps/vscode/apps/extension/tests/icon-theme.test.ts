/**
 * The file icon theme for the pages: JSON with comments parsed, `\E001` glyph escapes decoded,
 * the light and high contrast sections laid over the base, and font and image paths resolved
 * against the theme file into the page's URIs.
 */
import { describe, expect, test } from 'bun:test'

import { decodeGlyph, iconTheme, mergeVariant, themePath } from '../src/icons/icon-theme.ts'
import { parseJsonc, stripJsonc } from '../src/icons/jsonc.ts'

describe('jsonc', () => {
  test('comments and trailing commas go, strings stay', () => {
    const text = '{\n // a\n "a": "x // not a comment", /* b */ "b": [1, 2,],\n}'
    expect(parseJsonc(text)).toEqual({ a: 'x // not a comment', b: [1, 2] })
    expect(stripJsonc('"a\\"/*"')).toBe('"a\\"/*"')
  })

  test('text that is still not JSON is null', () => {
    expect(parseJsonc('{ nope')).toBeNull()
  })
})

describe('decodeGlyph', () => {
  test('an escape becomes its character; other text stays', () => {
    expect(decodeGlyph('\\E001')).toBe('\uE001')
    expect(decodeGlyph('\\f101')).toBe('\uF101')
    expect(decodeGlyph('A')).toBe('A')
  })
})

const THEME = {
  fonts: [{ id: 'seti', src: [{ path: './seti.woff', format: 'woff' }], weight: 'normal' }],
  iconDefinitions: {
    _ts: { fontCharacter: '\\E001', fontColor: '#519aba' },
    _png: { iconPath: '../images/png.svg' },
    _broken: { fontColor: '#fff' },
  },
  file: '_default',
  folder: '_folder',
  fileExtensions: { ts: '_ts', png: '_png' },
  fileNames: { 'package.json': '_npm' },
  light: { fileExtensions: { ts: '_ts_light' }, file: '_default_light' },
  highContrast: { folder: '_folder_hc' },
}

describe('mergeVariant', () => {
  test('dark is the base; light overrides key by key; high contrast its own', () => {
    expect(mergeVariant(THEME, 'dark').maps.fileExtensions).toEqual({ ts: '_ts', png: '_png' })
    const light = mergeVariant(THEME, 'light')
    expect(light.maps.fileExtensions).toEqual({ ts: '_ts_light', png: '_png' })
    expect(light.singles.file).toBe('_default_light')
    expect(mergeVariant(THEME, 'highContrast').singles.folder).toBe('_folder_hc')
  })
})

describe('iconTheme', () => {
  test('fonts and images resolve beside the theme file into page URIs', () => {
    expect(themePath('/ext/icons/theme.json', '../images/a.svg')).toBe('/ext/images/a.svg')
    const theme = iconTheme({
      file: '/ext/icons/theme.json',
      json: THEME,
      kind: 'dark',
      toUri: (path) => `page:${path}`,
    })
    expect(theme?.fonts).toEqual([
      {
        id: 'seti',
        src: 'page:/ext/icons/seti.woff',
        format: 'woff',
        weight: 'normal',
        style: 'normal',
      },
    ])
    expect(theme?.icons).toEqual({
      _ts: { kind: 'glyph', font: 'seti', char: '\uE001', color: '#519aba', size: null },
      _png: { kind: 'image', src: 'page:/ext/images/png.svg' },
    })
    expect(theme?.extensions).toEqual({ ts: '_ts', png: '_png' })
    expect(theme?.names).toEqual({ 'package.json': '_npm' })
    expect(theme?.folderOpen).toBeNull()
  })

  test('something that is no object is no theme', () => {
    expect(
      iconTheme({ file: '/t.json', json: [1], kind: 'dark', toUri: (path) => path }),
    ).toBeNull()
  })
})
