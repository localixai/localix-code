/**
 * Tab deduplication: clicking the same image chip returns the existing image tab id, equivalent
 * file paths (relative, `./`, `//`, `\\`, and absolute paths under the project root) collapse to
 * one normalized document key, and `useWorkspaceAsks` normalizes paths against `root`.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { useGoTo } from '../src/editor/go-to.ts'
import type { FilesPort } from '../src/files/files-port.ts'
import { keyIn } from '../src/lib/project-key.ts'
import type { AskedShows } from '../src/workspace/asks.ts'
import { createWorkspaceAsks, useWorkspaceAsks } from '../src/workspace/asks.ts'
import type { Doc } from '../src/workspace/docs.ts'
import {
  docKey,
  frontOf,
  NO_DOCS,
  normalizeDocPath,
  opened,
  pageAt,
} from '../src/workspace/docs.ts'
import { imageOf, keepImage } from '../src/workspace/images.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})

afterAll(async () => {
  await page.happyDOM.close()
})

test('keepImage deduplicates identical images and re-issues an id only after LRU eviction', () => {
  const payload = `${'A'.repeat(80)}middle${'Z'.repeat(80)}`
  const first = keepImage({ mime: 'image/png', data: payload, name: 'shot.png' })
  const second = keepImage({ mime: 'image/png', data: payload, name: 'shot.png' })
  expect(second).toBe(first)
  expect(imageOf(first)?.name).toBe('shot.png')

  const different = keepImage({ mime: 'image/png', data: `${payload}1`, name: 'shot.png' })
  expect(different).not.toBe(first)

  // Evict `first` by adding 12 distinct newer images.
  for (let i = 0; i < 12; i += 1) {
    keepImage({ mime: 'image/jpeg', data: `unique-${i}-${'X'.repeat(70)}`, name: `img-${i}.jpg` })
  }
  expect(imageOf(first)).toBeNull()
  const reopened = keepImage({ mime: 'image/png', data: payload, name: 'shot.png' })
  expect(reopened).not.toBe(first)
  expect(imageOf(reopened)?.data).toBe(payload)
})

test('normalizeDocPath collapses slashes, leading ./, and strips a matching project root', () => {
  expect(normalizeDocPath('./src//cart.ts')).toBe('src/cart.ts')
  expect(normalizeDocPath('././src/./cart.ts')).toBe('src/cart.ts')
  expect(normalizeDocPath('src\\sub\\cart.ts')).toBe('src/sub/cart.ts')
  expect(normalizeDocPath('/work/app/src/cart.ts', '/work/app')).toBe('src/cart.ts')
  expect(normalizeDocPath('/work/app//src/cart.ts', '/work/app/')).toBe('src/cart.ts')
  expect(normalizeDocPath('/work/app-other/src/cart.ts', '/work/app')).toBe(
    '/work/app-other/src/cart.ts',
  )
  expect(normalizeDocPath('/etc/hosts', '/work/app')).toBe('/etc/hosts')
  expect(normalizeDocPath('/etc/hosts', '/')).toBe('/etc/hosts')
})

test('opened collapses equivalent relative file and diff paths onto one tab', () => {
  const first = opened(NO_DOCS, { kind: 'file', path: 'src/cart.ts' })
  const withShell = opened(first, { kind: 'terminal', id: 't1' })
  const again = opened(withShell, { kind: 'file', path: './src//cart.ts' })
  const winSlash = opened(again, { kind: 'file', path: 'src\\cart.ts' })
  expect(winSlash.docs).toEqual([
    { kind: 'file', path: 'src/cart.ts' },
    { kind: 'terminal', id: 't1' },
  ])
  expect(frontOf(winSlash)).toEqual({ kind: 'file', path: 'src/cart.ts' })

  const diffOnce = opened(NO_DOCS, { kind: 'diff', path: './src/cart.ts' })
  const diffTwice = opened(diffOnce, { kind: 'diff', path: 'src//cart.ts' })
  expect(diffTwice.docs).toEqual([{ kind: 'diff', path: 'src/cart.ts' }])
  expect(docKey({ kind: 'file', path: './src/cart.ts' })).toBe('f:src/cart.ts')
})

test('an address already open is its own tab again, however it is written', () => {
  const shown: Doc = { kind: 'page', id: 'p1', url: 'http://localhost:3000/' }
  const now = opened(opened(NO_DOCS, shown), { kind: 'terminal', id: 't1' })
  expect(pageAt(now, 'http://localhost:3000')).toEqual(shown)
  expect(pageAt(now, 'http://localhost:3000/cart')).toBeNull()
  expect(pageAt(now, 'not an address')).toBeNull()
})

test('useWorkspaceAsks normalizes absolute project paths with root and deduplicates image asks', async () => {
  const asks = createWorkspaceAsks()
  let docs = NO_DOCS
  let shows: AskedShows | null = null
  const files = {} as FilesPort
  let jumpedLine: number | null = null

  function Probe() {
    shows = useWorkspaceAsks(asks, {
      open: (doc: Doc) => {
        docs = opened(docs, doc)
      },
      tabAt: () => null,
      showSide: () => undefined,
      root: '/work/app',
      files,
    })
    const target = useGoTo(keyIn(files, 'src/cart.ts'))
    jumpedLine = target?.lines.start ?? null
    return null
  }

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(<Probe />))

  await act(async () => {
    asks.ask({ kind: 'file', path: 'src/cart.ts', lines: null })
    asks.ask({ kind: 'file', path: '/work/app/src/cart.ts', lines: { start: 42, end: 42 } })
  })
  expect(docs.docs).toEqual([{ kind: 'file', path: 'src/cart.ts' }])
  expect((shows as AskedShows | null)?.revealed).toEqual({ path: 'src/cart.ts' })
  expect(jumpedLine === 42).toBe(true)

  const imgData = `base64-${'B'.repeat(120)}`
  await act(async () => {
    asks.ask({ kind: 'image', mime: 'image/png', data: imgData, name: 'preview.png' })
    asks.ask({ kind: 'image', mime: 'image/png', data: imgData, name: 'preview.png' })
  })
  const imageDocs = docs.docs.filter((doc) => docKey(doc).startsWith('i:'))
  expect(imageDocs.length).toBe(1)

  await act(async () => root.unmount())
  host.remove()
})
