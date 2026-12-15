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

async function draw(files: FilesPort, path: string) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<FileActions files={files} path={path} />))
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
  const node = await draw(port('# Hi'), 'docs/README.md')
  expect(names(node)).toEqual(['Show Text'])
  await act(async () => node.querySelector('button')?.click())
  expect(viewOf('docs/README.md')).toBe('code')
  expect(names(node)).toEqual(['Show Preview'])
  await act(async () => node.querySelector('button')?.click())
  expect(viewOf('docs/README.md')).toBe('preview')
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
