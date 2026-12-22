/**
 * A file's own actions beside its name, never a bar over its text: a file that is only text has
 * none (⌘S saves, the tab's dot says what is not saved); a drawn file (Markdown, an svg) has one
 * turn to its text and back, which the editor follows; and where there are no keys, Save shows
 * as a word only while the file holds typed text.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { FilesPort } from '../src/files/files-port.ts'
import { draftsOf } from '../src/editor/drafts.ts'
import { FileActions } from '../src/editor/file-actions.tsx'
import { viewOf } from '../src/editor/file-view.ts'
import { keyIn } from '../src/lib/project-key.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
const realMatch = globalThis.matchMedia
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
  globalThis.matchMedia = realMatch
})

const refused = async (): Promise<null> => null

function port(text: string): FilesPort {
  return {
    root: '/work',
    open: async () => ({ text, hash: 'h0' }),
    save: async () => ({ hash: 'h1' }),
    create: refused,
    rename: refused,
    remove: refused,
    search: async () => ({ matches: [], more: false }),
  }
}

/** A pointer that is a finger: no key saves. */
function touch(): void {
  globalThis.matchMedia = ((query: string) => ({
    matches: query === '(pointer: coarse)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof matchMedia
}

async function draw(files: FilesPort, path: string, canDownload = false) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(<FileActions files={files} path={path} canDownload={canDownload} />),
  )
  return node
}

const names = (node: HTMLElement) =>
  [...node.querySelectorAll('button')].map(
    (button) => button.getAttribute('aria-label') ?? button.textContent,
  )

test('a file of text alone has no actions: ⌘S and the tab’s dot do their work', async () => {
  const node = await draw(port('{}'), 'tsconfig.json')
  expect(node.querySelector('.lx-file-actions')).toBeNull()
  expect(names(node)).toEqual([])
})

test('a drawn file turns to its text and back with one button that says where it goes', async () => {
  const files = port('# Hi')
  const id = keyIn(files, 'docs/README.md')
  const node = await draw(files, 'docs/README.md')
  expect(names(node)).toEqual(['Show Text'])
  await act(async () => node.querySelector('button')?.click())
  expect(viewOf(id)).toBe('code')
  expect(names(node)).toEqual(['Show Preview'])
  await act(async () => node.querySelector('button')?.click())
  expect(viewOf(id)).toBe('preview')
})

test('with no keys, Save shows only while the file holds typed text, and saves it', async () => {
  touch()
  const files = port('one')
  const drafts = draftsOf(files)
  await drafts.open('a.ts')
  const node = await draw(files, 'a.ts')
  expect(names(node)).toEqual([])
  await act(async () => drafts.type('a.ts', 'two'))
  expect(names(node)).toEqual(['Save'])
  await act(async () => node.querySelector('button')?.click())
  expect(drafts.dirty('a.ts')).toBe(false)
  expect(names(node)).toEqual([])
})

test('Download waits as a spinner while the file comes, then can be pressed again', async () => {
  const { promise, resolve } = Promise.withResolvers<{ readonly gone: true }>()
  const files: FilesPort = { ...port('{}'), download: () => promise }
  const node = await draw(files, 'tsconfig.json', true)
  expect(names(node)).toEqual(['Download'])
  await act(async () => node.querySelector('button')?.click())
  const busy = node.querySelector('button')
  expect(names(node)).toEqual(['Downloading…'])
  expect(busy?.title).toBe('Downloading…')
  expect(busy?.disabled).toBe(true)
  expect(busy?.getAttribute('aria-busy')).toBe('true')
  expect(busy?.querySelector('.lx-spinner')).not.toBeNull()
  await act(async () => resolve({ gone: true }))
  expect(names(node)).toEqual(['Download'])
  expect(node.querySelector('button')?.disabled).toBe(false)
})
