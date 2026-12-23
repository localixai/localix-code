/**
 * The files an agent gives a page in the person's Chrome: which paths a call names, and the files
 * read of what came with it, whatever else came.
 */
import { describe, expect, test } from 'bun:test'

import type { GivenFile } from '../src/index.ts'
import { CHROME_FILES_MAX, filesMeta, readFiles, uploadPaths } from '../src/index.ts'

const file = (name: string): GivenFile => ({ path: `/w/${name}`, name, data: 'AA==' })

describe('the paths a call names', () => {
  test('one or several for a control, in its steps too, each once', () => {
    expect(uploadPaths({ upload: { Photo: '/w/a.png', Files: ['/w/b.pdf', '/w/a.png'] } })).toEqual(
      ['/w/a.png', '/w/b.pdf'],
    )
    const steps = [{ action: 'interact', upload: { Photo: '/w/c.png' } }, 'click Save', null]
    expect(uploadPaths({ action: 'steps', steps })).toEqual(['/w/c.png'])
  })
  test('none for a call that gives none, or names no path', () => {
    for (const input of [{}, { upload: '/w/a.png' }, { upload: { Photo: 7, Files: [''] } }])
      expect(uploadPaths(input)).toEqual([])
  })
})

describe('the files that come with a call', () => {
  test('are read as they were put there', () => {
    const files = [file('a.png'), file('b.pdf')]
    expect(readFiles({ name: 'window', _meta: filesMeta(files) })).toEqual(files)
    expect(filesMeta([])).toEqual({})
  })
  test('anything that is no file is left out, and so is what is past the most', () => {
    for (const params of [undefined, null, 'x', [], {}, { _meta: {} }, { _meta: 3 }])
      expect(readFiles(params)).toEqual([])
    const [key = ''] = Object.keys(filesMeta([file('a.png')]))
    const mixed = [file('a.png'), { path: '/w/b', name: 'b' }, null, 'c']
    expect(readFiles({ _meta: { [key]: mixed } })).toEqual([file('a.png')])
    const many = Array.from({ length: CHROME_FILES_MAX + 3 }, (_, at) => file(`${at}.png`))
    expect(readFiles({ _meta: filesMeta(many) })).toHaveLength(CHROME_FILES_MAX)
  })
})
