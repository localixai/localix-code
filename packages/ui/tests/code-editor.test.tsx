/**
 * A file's editor over the turns of its tab: left before its language has come, it has its colours
 * when it is opened again; opened again, it speaks to the tab it is in now.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { CodeEditor } from '../src/editor/code-editor.tsx'
import { loadLanguage } from '../src/editor/languages.ts'
import { useSelected } from '../src/editor/selection.ts'
import { setPreference } from '../src/lib/preferences.ts'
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

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const nothing = (): void => undefined

/** What the chat is told of the lines selected in the file. */
const Selected = () => JSON.stringify(useSelected('notes.txt'))

test('a file opened again speaks to the tab it is in now, and follows the theme all along', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const heard: string[] = []
  const draw = (tab: string | null) =>
    act(async () =>
      root?.render(
        tab === null ? null : (
          <CodeEditor
            id="kept"
            path="notes.txt"
            text="one"
            type={(text) => void heard.push(`${tab} typed ${text}`)}
            save={() => void heard.push(`${tab} saved`)}
          />
        ),
      ),
    )
  const editor = () => {
    const view = EditorView.findFromDOM(node)
    if (view === null) throw new Error('no editor')
    return view
  }
  // ⌘S or Ctrl+S, whichever the system the test runs on saves by.
  const saveKey = () =>
    [{ metaKey: true }, { ctrlKey: true }].some((held) =>
      runScopeHandlers(
        editor(),
        new page.KeyboardEvent('keydown', { key: 's', ...held }) as unknown as KeyboardEvent,
        'editor',
      ),
    )
  const told = document.createElement('div')
  const beside = createRoot(told)
  await act(async () => beside.render(<Selected />))
  const dark = () => editor().state.facet(EditorView.darkTheme)

  await draw('first')
  await act(async () => setPreference('theme', 'dark'))
  expect(dark()).toBe(true)
  await draw(null)
  await act(async () => setPreference('theme', 'light'))
  await draw('second')
  expect(dark()).toBe(false)
  await act(async () => {
    editor().dispatch({ changes: { from: 3, insert: '!' } })
    saveKey()
  })
  expect(heard).toEqual(['second typed one!', 'second saved'])
  await act(async () => editor().dispatch({ selection: { anchor: 0, head: 3 } }))
  expect(told.textContent).toBe('{"start":1,"end":1}')
  await draw(null)
  expect(told.textContent).toBe('null')
  await act(async () => {
    beside.unmount()
    setPreference('theme', 'system')
  })
})

test('a file left before its language came has its colours when it is opened again', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const draw = (id: string | null) =>
    root?.render(
      id === null ? null : (
        <CodeEditor key={id} id={id} path="a.ts" text="const a = 1" type={nothing} save={nothing} />
      ),
    )
  const coloured = () => node.querySelectorAll('.cm-line span[class]').length > 0
  // Opened and left at once, with no turn of the loop between them for the language to come in.
  act(() => draw('left'))
  expect(node.querySelectorAll('.cm-content').length).toBe(1)
  act(() => draw(null))
  // The language is there for any file now, and this one's was asked for before.
  await act(async () => {
    await loadLanguage('typescript')
  })
  await act(async () => draw('another'))
  await until(coloured, 'the colours of a file that stayed')
  await act(async () => draw('left'))
  await act(async () => {
    await loadLanguage('typescript')
  })
  expect(coloured()).toBe(true)
})

test('code scrolled sideways is cut where its line numbers begin, and whole again at the start', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <CodeEditor id="wide" path="wide.ts" text="const a = 1" type={nothing} save={nothing} />,
    ),
  )
  const scroller = node.querySelector<HTMLElement>('.cm-scroller')
  const to = (left: number) => {
    if (scroller === null) throw new Error('no scroller')
    scroller.scrollLeft = left
    scroller.dispatchEvent(new page.Event('scroll') as unknown as Event)
    return scroller.style.getPropertyValue('--lx-code-scrolled')
  }
  expect([to(120), to(0)]).toEqual(['120px', ''])
})
