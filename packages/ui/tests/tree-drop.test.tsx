/**
 * The Files tree as a drop place, in a page: a file dragged onto a folder asks once and moves
 * there, and Undo moves it back; a folder is not offered to itself; a name the folder holds is
 * refused with a line; with "Do Not Ask Again" remembered, a move goes at once; files from the
 * computer are written into the folder, one over 25 MB refused; entries chosen with ⌘ go together,
 * each judged on its own.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { followDrops, setComputerFiles } from '../src/drag/computer.ts'
import type { FilesPort } from '../src/files/files-port.ts'
import { FileTree } from '../src/files/file-tree.tsx'
import { FlagsProvider } from '../src/flags.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { until } from './support/until.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    ResizeObserver: page.ResizeObserver,
    MutationObserver: page.MutationObserver,
    FileReader: page.FileReader,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const LISTS: Record<string, { name: string; kind: string }[]> = {
  '': [
    { name: 'src', kind: 'dir' },
    { name: 'lib', kind: 'dir' },
    { name: 'a.ts', kind: 'file' },
  ],
  src: [{ name: 'b.ts', kind: 'file' }],
}

function port(done: string[]): FilesPort {
  return {
    root: '/p',
    open: async () => ({ gone: true }),
    save: async () => ({ why: 'no' }),
    create: async (path, what) => (done.push(`create ${what} ${path}`), null),
    rename: async (from, to) => (done.push(`rename ${from} -> ${to}`), null),
    remove: async () => null,
    search: async () => ({ matches: [], more: false }),
    copy: async (from, to) => (done.push(`copy ${from} -> ${to}`), null),
    upload: async (path, data) => (done.push(`upload ${path} ${data.length}`), null),
  }
}

/** A `DataTransfer` as a browser's: what a drag writes stays for its drop. */
function transfer(files: File[] = [], computer = files.length > 0) {
  const data = new Map<string, string>()
  return {
    setData: (type: string, text: string) => void data.set(type, text),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys(), ...(computer ? ['Files'] : [])]
    },
    files,
    dropEffect: 'none',
    effectAllowed: 'all',
    setDragImage: () => undefined,
  }
}

function fire(target: Element, type: string, dt: ReturnType<typeof transfer>, alt = false) {
  const event = new page.Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: dt })
  Object.defineProperty(event, 'altKey', { value: alt })
  target.dispatchEvent(event as unknown as Event)
}

async function drawn(flags: Record<string, true> = {}, picked: string[] = []) {
  const done: string[] = []
  const posted: unknown[] = []
  const host = { post: (intent: unknown) => posted.push(intent) } as unknown as UiHost
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <FlagsProvider value={flags}>
          <FileTree
            list={async (dir) => ({ entries: LISTS[dir] ?? [], truncated: false, failed: false })}
            changes={async () => []}
            pick={(path) => void picked.push(path)}
            manage={{ files: port(done), copy: () => undefined, renamed: () => undefined }}
          />
        </FlagsProvider>
      </HostProvider>,
    ),
  )
  const row = (path: string) => {
    const found = node.querySelector(`[data-tree-path="${path}"]`)?.parentElement
    if (!found) throw new Error(`no row ${path}`)
    return found
  }
  return { node, root, done, posted, row }
}

async function dragOnto(from: Element, onto: Element, alt = false) {
  const dt = transfer()
  await act(async () => {
    fire(from, 'dragstart', dt)
    fire(onto, 'dragenter', dt, alt)
    fire(onto, 'dragover', dt, alt)
  })
  const offered = dt.dropEffect
  await act(async () => fire(onto, 'drop', dt, alt))
  await act(async () => fire(from, 'dragend', dt))
  return offered
}

/** A press with ⌘ held, which only changes the choice. */
const metaClick = (target: Element) =>
  target.dispatchEvent(
    new page.MouseEvent('click', { bubbles: true, metaKey: true }) as unknown as Event,
  )

const button = (words: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === words)

test('a file onto a folder asks once, moves, and Undo moves it back', async () => {
  const t = await drawn()
  expect(await dragOnto(t.row('a.ts'), t.row('src'))).toBe('move')
  expect(document.body.textContent).toContain("Move 'a.ts' into 'src'?")
  await act(async () => button('Move')?.click())
  expect(t.done).toEqual(['rename a.ts -> src/a.ts'])
  expect(t.node.textContent).toContain("Moved 'a.ts' into 'src'.")
  await act(async () => button('Undo')?.click())
  expect(t.done).toEqual(['rename a.ts -> src/a.ts', 'rename src/a.ts -> a.ts'])
  await act(async () => t.root.unmount())
})

test('a folder is not offered to itself, and ⌥ copies', async () => {
  const t = await drawn()
  expect(await dragOnto(t.row('src'), t.row('src'))).toBe('none')
  expect(await dragOnto(t.row('a.ts'), t.row('src'), true)).toBe('copy')
  expect(t.done).toEqual(['copy a.ts -> src/a.ts'])
  await act(async () => t.root.unmount())
})

test('remembered, a move goes at once; a name the folder holds is refused with a line', async () => {
  const t = await drawn({ 'drag.move-without-asking': true })
  await dragOnto(t.row('a.ts'), t.row('src'))
  expect(t.done).toEqual(['rename a.ts -> src/a.ts'])
  LISTS['src'] = [{ name: 'a.ts', kind: 'file' }]
  const again = await drawn({ 'drag.move-without-asking': true })
  // The folder's names are read once it is opened.
  await act(async () => again.row('src').click())
  await dragOnto(again.row('a.ts'), again.row('src'))
  expect(again.done).toEqual([])
  expect(again.node.textContent).toContain("'a.ts' is already in 'src'.")
  LISTS['src'] = [{ name: 'b.ts', kind: 'file' }]
  await act(async () => t.root.unmount())
  await act(async () => again.root.unmount())
})

test('files from the computer are written into the folder; one over 25 MB is not', async () => {
  const t = await drawn()
  const small = new page.File(['hi'], 'note.txt') as unknown as File
  const big = { name: 'huge.bin', size: 26 * 1024 * 1024, type: '' } as unknown as File
  const dt = transfer([small, big])
  const onto = t.row('src')
  await act(async () => {
    fire(onto, 'dragenter', dt)
    fire(onto, 'dragover', dt)
  })
  expect(dt.dropEffect).toBe('copy')
  await act(async () => fire(onto, 'drop', dt))
  // The file is read before it is written: waited for, not slept past.
  await until(() => t.done.length > 0, 'the upload')
  expect(t.done).toEqual(['upload src/note.txt 4'])
  await until(
    () => (t.node.textContent ?? '').includes('Files over 25 MB are not added.'),
    'the line about the large file',
  )
  await act(async () => t.root.unmount())
})

test('from the Finder, with real places: a file and a folder are written whole, one over 25 MB is not', async () => {
  const read: string[] = []
  setComputerFiles({
    dropped: async (names) =>
      [
        { path: '/Users/a/note.txt', name: 'note.txt', folder: false, size: 2 },
        { path: '/Users/a/kit', name: 'kit', folder: true, size: 0 },
        { path: '/Users/a/huge.bin', name: 'huge.bin', folder: false, size: 26 * 1024 * 1024 },
      ].filter((place) => names.includes(place.name)),
    read: async (path) => (read.push(path), 'aGk='),
    walk: async () => [
      { path: 'lib', folder: true, size: 0 },
      { path: 'lib/a.ts', folder: false, size: 9 },
    ],
    takesKeys: () => undefined,
  })
  const t = await drawn()
  const files = ['note.txt', 'kit', 'huge.bin'].map(
    (name) => new page.File([''], name) as unknown as File,
  )
  const dt = transfer(files)
  const onto = t.row('src')
  await act(async () => {
    fire(onto, 'dragenter', dt)
    fire(onto, 'dragover', dt)
  })
  await act(async () => fire(onto, 'drop', dt))
  await until(() => t.done.length >= 4, 'the four writes')
  expect(t.done).toEqual([
    'upload src/note.txt 4',
    'create folder src/kit',
    'create folder src/kit/lib',
    'upload src/kit/lib/a.ts 4',
  ])
  expect(read).toEqual(['/Users/a/note.txt', '/Users/a/kit/lib/a.ts'])
  await until(
    () => (t.node.textContent ?? '').includes('Files over 25 MB are not added.'),
    'the line about the large file',
  )
  setComputerFiles(null)
  await act(async () => t.root.unmount())
})

test('a Finder folder alone, which brings the page no file, is written by its place', async () => {
  setComputerFiles({
    dropped: async (names) =>
      names.length === 0 ? [{ path: '/Users/a/kit', name: 'kit', folder: true, size: 0 }] : [],
    read: async () => 'aGk=',
    walk: async () => [{ path: 'a.ts', folder: false, size: 2 }],
    takesKeys: () => undefined,
  })
  const t = await drawn()
  const dt = transfer([], true)
  const onto = t.row('src')
  await act(async () => {
    fire(onto, 'dragenter', dt)
    fire(onto, 'dragover', dt)
  })
  await act(async () => fire(onto, 'drop', dt))
  await until(() => t.done.length >= 2, 'the two writes')
  expect(t.done).toEqual(['create folder src/kit', 'upload src/kit/a.ts 4'])
  setComputerFiles(null)
  await act(async () => t.root.unmount())
})

const letGo = () => window.dispatchEvent(new page.Event('drop') as unknown as Event)

test('a drop from another app brings the window the keys; one from the window itself asks for none', () => {
  const real = document.hasFocus.bind(document)
  let asked = 0
  const stop = followDrops({ takesKeys: () => (asked += 1) })
  document.hasFocus = () => true
  letGo()
  expect(asked).toBe(0)
  document.hasFocus = () => false
  letGo()
  expect(asked).toBe(1)
  stop()
  letGo()
  expect(asked).toBe(1)
  document.hasFocus = real
})

test('entries chosen with ⌘ are dragged together; one already in the folder stays', async () => {
  const picked: string[] = []
  const t = await drawn({ 'drag.move-without-asking': true }, picked)
  await act(async () => t.row('src').click())
  await act(async () => t.row('a.ts').click())
  await act(async () => metaClick(t.row('src/b.ts')))
  expect(picked).toEqual(['a.ts'])
  expect(t.node.querySelectorAll('[aria-selected="true"]').length).toBe(2)
  expect(await dragOnto(t.row('src/b.ts'), t.row('lib'))).toBe('move')
  expect(t.done).toEqual(['rename src/b.ts -> lib/b.ts', 'rename a.ts -> lib/a.ts'])
  expect(t.node.textContent).toContain("Moved 2 items into 'lib'.")
  t.done.length = 0
  await dragOnto(t.row('a.ts'), t.row('src'))
  expect(t.done).toEqual(['rename a.ts -> src/a.ts'])
  await act(async () => t.root.unmount())
})
