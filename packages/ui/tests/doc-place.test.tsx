/**
 * A document stands where it was read once it is drawn again elsewhere: a phone folded moves it
 * from the pane into the sheet, a tab turned away and back draws it anew. A file in the editor, a
 * Markdown file drawn, a file's diff and a turn's changes alike.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { EditorView } from '@codemirror/view'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'
import type { DiffFile } from '@localix-code/contracts'

import { FileEditor } from '../src/editor/file-editor.tsx'
import type { FilesPort } from '../src/files/files-port.ts'
import { keepCompare } from '../src/workspace/compares.ts'
import { CompareDoc, DiffDoc } from '../src/workspace/doc-view.tsx'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { openPage } from './support/page.ts'
import { until } from './support/until.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (id) => page.cancelAnimationFrame(id as never)
const realMatch = globalThis.matchMedia
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia
afterAll(() => {
  globalThis.matchMedia = realMatch
  page.close()
})

// Each element scrolls as a browser's does: out of the page it has no scroll.
const created = document.createElement.bind(document)
document.createElement = (tag: string) => {
  const node = created(tag)
  let top = 0
  return Object.defineProperty(node, 'scrollTop', {
    configurable: true,
    get: () => (node.isConnected ? top : 0),
    set: (next: number) => {
      top = next
    },
  })
}

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const refused = async (): Promise<null> => null
const text = Array.from({ length: 80 }, (_, at) => `Paragraph ${at}.`).join('\n\n')
const files: FilesPort = {
  root: '/work',
  open: async () => ({ text, hash: 'h0' }),
  save: async () => ({ hash: 'h1' }),
  create: refused,
  rename: refused,
  remove: refused,
  search: async () => ({ matches: [], more: false }),
}
const diff: DiffFile = {
  path: 'src/cart.ts',
  hunks: [{ from: 1, to: 1, lines: [{ kind: 'added', text: 'const mug = 1' }] }],
} as unknown as DiffFile
const readers = { files, diff: async () => diff } as unknown as WorkspaceReaders
const changes = keepCompare([diff])

const DOCS: Readonly<Record<string, { readonly doc: () => ReactNode; readonly scroller: string }>> =
  {
    'a Markdown file drawn': {
      doc: () => <FileEditor files={files} path="README.md" changed={null} />,
      scroller: '.overflow-auto',
    },
    'a file’s diff': {
      doc: () => <DiffDoc readers={readers} path="src/cart.ts" changed={null} />,
      scroller: '.lx-diff-doc',
    },
    'a turn’s changes': { doc: () => <CompareDoc id={changes} />, scroller: '.lx-diff-doc' },
  }

/** `doc` read 300 px down in the pane, then drawn anew in the sheet: the element it scrolls in the
 *  one, as it was read, and in the other. */
async function folded(doc: () => ReactNode, scroller: string, read: (pane: HTMLElement) => void) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const draw = (sheet: boolean) =>
    act(async () =>
      root?.render(
        <>
          <main>{sheet ? null : doc()}</main>
          <aside>{sheet ? doc() : null}</aside>
        </>,
      ),
    )
  const at = (place: string) => node.querySelector<HTMLElement>(`${place} ${scroller}`)
  await draw(false)
  await until(() => at('main') !== null)
  const pane = at('main') as HTMLElement
  pane.scrollTop = 300
  await act(async () => void pane.dispatchEvent(new page.Event('scroll') as unknown as Event))
  read(pane)
  await draw(true)
  await until(() => at('aside') !== null)
  return at('aside') as HTMLElement
}

for (const [name, { doc, scroller }] of Object.entries(DOCS))
  test(`${name} stands where it was read, drawn again in the sheet`, async () => {
    const sheet = await folded(doc, scroller, () => undefined)
    expect(sheet.scrollTop).toBe(300)
  })

/** The line an editor goes to once it is laid out, which this page does to none. */
const goesTo = (scroller: HTMLElement): number | undefined => {
  const view = EditorView.findFromDOM(scroller) as unknown as {
    readonly viewState: {
      readonly scrollTarget: { readonly range: { readonly head: number } } | null
    }
  }
  return view.viewState.scrollTarget?.range.head
}

const edited = () => <FileEditor files={files} path="src/cart.ts" changed={null} />

test('a file in the editor goes to the line it was read at, drawn again in the sheet', async () => {
  let line = 0
  const sheet = await folded(edited, '.cm-scroller', (pane) => {
    line = EditorView.findFromDOM(pane)?.lineBlockAtHeight(300).from ?? 0
  })
  expect(line).toBeGreaterThan(0)
  expect(goesTo(sheet)).toBe(line)
})
