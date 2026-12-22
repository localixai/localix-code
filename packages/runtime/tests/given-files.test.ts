/**
 * The files a page is given, read by the daemon: each by its folder and its name, whole and in
 * bytes; one that cannot be given stops the call with which and why.
 */
import { describe, expect, test } from 'bun:test'

import { CHROME_FILES_MAX } from '@localix-code/contracts'

import { givenFiles, standIn } from '../src/index.ts'

/** The daemon with `files` by their whole paths: base64, or only a size for one too large. */
function daemon(files: Readonly<Record<string, string | number>>) {
  const asked: unknown[] = []
  const request = standIn(async (method, params) => {
    asked.push([method, params])
    const { root, path } = params as { readonly root: string; readonly path: string }
    const held = files[`${root === '/' ? '' : root}/${path}`]
    if (held === undefined) throw new Error('no such file')
    return typeof held === 'number' ? { size: held } : { size: held.length, data: held }
  })
  return { asked, read: (...paths: readonly string[]) => givenFiles(request, paths) }
}

/** What `work` was refused with, '' when it was not. */
const refusal = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => '',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

describe('the files a page is given', () => {
  test('are read by their folder and name, each with its bytes', async () => {
    const { asked, read } = daemon({ '/w/shot.png': 'AAAA', '/top.txt': 'BB==' })
    expect(await read('/w/shot.png', '/top.txt')).toEqual([
      { path: '/w/shot.png', name: 'shot.png', data: 'AAAA' },
      { path: '/top.txt', name: 'top.txt', data: 'BB==' },
    ])
    expect(asked[0]).toEqual([
      '_ai.localix/files/read',
      { root: '/w', path: 'shot.png', bytes: true },
    ])
  })

  test('one that is not there, not whole, or too large is said by its path', async () => {
    const { read } = daemon({ '/w/film.mov': 9 * 1024 * 1024 })
    expect(await refusal(read('/w/none.png'))).toBe('`/w/none.png` cannot be read: no such file')
    expect(await refusal(read('shot.png'))).toContain('is not a whole path')
    expect(await refusal(read('/w/'))).toContain('is not a whole path')
    expect(await refusal(read('/w/film.mov'))).toBe(
      '`/w/film.mov` is 9.0 MB: a page is given files of at most 4 MB',
    )
  })

  test('more than a call gives are refused before any is read', async () => {
    const { asked, read } = daemon({})
    const many = Array.from({ length: CHROME_FILES_MAX + 1 }, (_, at) => `/w/${at}.png`)
    expect(await refusal(read(...many))).toContain(`at most ${CHROME_FILES_MAX} files`)
    expect(asked).toEqual([])
  })
})
