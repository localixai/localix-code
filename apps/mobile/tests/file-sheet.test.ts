/**
 * A file opened from the drawer: its text, or why there is none; and its path inside the folder,
 * as localixd's calls take it.
 */
import { describe, expect, test } from 'bun:test'

import { insideRoot, shownOf } from '../src/file-sheet.tsx'

describe('file sheet', () => {
  test('the text when there is one, otherwise why not', () => {
    expect(shownOf({ text: 'hi\n', binary: false, tooLarge: false })).toEqual({ text: 'hi\n' })
    expect(shownOf({ binary: false, tooLarge: true })).toHaveProperty('note')
    expect(shownOf({ binary: true, tooLarge: false })).toHaveProperty('note')
    expect(shownOf(null)).toHaveProperty('note')
  })

  test('a path inside the folder, or null outside it', () => {
    expect(insideRoot('/root/app', '/root/app/src/a.ts')).toBe('src/a.ts')
    expect(insideRoot('/root/app/', '/root/app/a.ts')).toBe('a.ts')
    expect(insideRoot('/root/app', '/root/application/a.ts')).toBeNull()
  })
})
