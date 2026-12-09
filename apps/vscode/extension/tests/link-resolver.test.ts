/**
 * Links in a transcript resolved through localixd, against a stand-in: a path is asked once and
 * kept, a bare name is found by a search in the workspace folders, a change localixd reports
 * forgets what it knew under that folder, and a path outside every folder is never asked.
 */
import { expect, test } from 'bun:test'

import type { Log } from '@localix-code/runtime'
import { standIn } from '@localix-code/runtime'

import { LinkResolver } from '../src/links/link-resolver.ts'
import { ProjectFiles } from '../src/project/project-files.ts'

const quiet: Log = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}

function resolver(onDisk: Record<string, 'file' | 'folder'>) {
  const asked: string[] = []
  const request = standIn(async (method, params) => {
    const { root, path, query } = params as { root: string; path?: string; query?: string }
    asked.push(
      `${method.replace('_ai.localix/', '')} ${root}${path === undefined ? '' : `/${path}`}`,
    )
    if (method.endsWith('search')) {
      return {
        matches: query === 'cart.ts' ? [{ path: 'src/cart.ts', kind: 'file' }] : [],
        truncated: false,
      }
    }
    const kind = onDisk[path === '' ? root : `${root}/${path}`]
    if (kind === 'folder') return { entries: [], truncated: false }
    throw Object.assign(
      new Error('refused'),
      kind === 'file' ? { code: -32602, data: { kind: 'not-a-folder' } } : { code: -32002 },
    )
  })
  const files = new ProjectFiles(request, () => ['/w/shop'])
  return { links: new LinkResolver(files, () => ['/w/shop'], quiet), asked }
}

test('a path is asked of localixd once, and kept', async () => {
  const { links, asked } = resolver({ '/w/shop/src/a.ts': 'file' })
  const [hit] = await links.resolve(null, ['src/a.ts:12'])
  expect(hit?.path).toBe('/w/shop/src/a.ts')
  const before = asked.length
  await links.resolve(null, ['src/a.ts:12'])
  expect(asked.length).toBe(before)
})

test('a bare name is the one file the search finds', async () => {
  const { links } = resolver({ '/w/shop/src/cart.ts': 'file' })
  const [hit] = await links.resolve(null, ['cart.ts'])
  expect(hit?.path).toBe('/w/shop/src/cart.ts')
})

test('a change under a folder forgets what was known there', async () => {
  const { links, asked } = resolver({ '/w/shop/src/a.ts': 'file' })
  await links.resolve(null, ['src/a.ts'])
  links.changed({ root: '/w/shop', dirs: ['src'], git: false })
  const before = asked.length
  await links.resolve(null, ['src/a.ts'])
  expect(asked.length).toBeGreaterThan(before)
})

test('a path outside the project folders is no link, and nothing is asked', async () => {
  const { links, asked } = resolver({ '/Users/ann/.ssh/config': 'file' })
  const [hit] = await links.resolve(null, ['/Users/ann/.ssh/config'])
  expect(hit?.path ?? null).toBeNull()
  expect(asked.filter((line) => line.includes('.ssh'))).toEqual([])
})
