/**
 * Where `localixd` is looked for: the setting first (with `~`), then `PATH` in order, then the
 * installer's two places; each place once; the first executable one wins, and when none is, the
 * `missing` event gets every place searched.
 */
import { describe, expect, test } from 'bun:test'

import type { SearchEnv } from '../src/daemon/find-binary.ts'
import { candidates, expandHome, findBinary } from '../src/daemon/find-binary.ts'

const ENV: SearchEnv = {
  setting: '',
  pathVar: '/usr/bin:/opt/bin',
  home: '/home/ana',
  platform: 'linux',
  delimiter: ':',
}

describe('candidates', () => {
  test('PATH in order, then ~/.local/bin and ~/.localixd/bin', () => {
    expect(candidates(ENV)).toEqual([
      '/usr/bin/localixd',
      '/opt/bin/localixd',
      '/home/ana/.local/bin/localixd',
      '/home/ana/.localixd/bin/localixd',
    ])
  })

  test('the setting comes first, its ~ expanded', () => {
    expect(candidates({ ...ENV, setting: ' ~/tools/localixd ' })[0]).toBe(
      '/home/ana/tools/localixd',
    )
  })

  test('a place named twice is tried once; empty PATH entries are skipped', () => {
    const list = candidates({ ...ENV, pathVar: '/home/ana/.local/bin::/usr/bin:/usr/bin' })
    expect(list).toEqual([
      '/home/ana/.local/bin/localixd',
      '/usr/bin/localixd',
      '/home/ana/.localixd/bin/localixd',
    ])
  })

  test('Windows looks for localixd.exe', () => {
    const list = candidates({ ...ENV, platform: 'win32', pathVar: '' })
    expect(list.every((path) => path.endsWith('localixd.exe'))).toBe(true)
  })
})

describe('expandHome', () => {
  test('only a leading ~ is the home folder', () => {
    expect(expandHome('~', '/h')).toBe('/h')
    expect(expandHome('~/a', '/h')).toBe('/h/a')
    expect(expandHome('/a/~/b', '/h')).toBe('/a/~/b')
  })
})

describe('findBinary', () => {
  test('the first executable place, without probing the rest', async () => {
    const probed: string[] = []
    const found = await findBinary(['/a', '/b', '/c'], async (path) => {
      probed.push(path)
      return path === '/b'
    })
    expect(found).toEqual({ found: true, path: '/b' })
    expect(probed).toEqual(['/a', '/b'])
  })

  test('none: every place searched', async () => {
    const found = await findBinary(['/a', '/b'], async () => false)
    expect(found).toEqual({ found: false, searched: ['/a', '/b'] })
  })
})
