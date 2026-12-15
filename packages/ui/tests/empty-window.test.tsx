/**
 * The empty window's starts, each with the chord in effect: Open Folder… runs the host's folder
 * picker and shows its key (⌘O) where the host gives one, the Projects palette (⌃⌘P) only where
 * it does not; a shortcut the person removed shows no chord at all.
 */
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { PageStore } from '../src/page/store.ts'
import type { EmptyActs } from '../src/workspace/empty-window.tsx'
import { EmptyWindow, startsOf } from '../src/workspace/empty-window.tsx'
import type { Front } from '../src/workspace/front.ts'
import { bindKey, resetKeys } from '../src/workspace/shortcuts.ts'

const page = new Window()
const realNavigator = globalThis.navigator

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  Object.defineProperty(globalThis, 'navigator', {
    value: { platform: 'MacIntel' },
    configurable: true,
  })
})
afterAll(async () => {
  Object.defineProperty(globalThis, 'navigator', { value: realNavigator, configurable: true })
  await page.happyDOM.close()
})
const roots: Root[] = []
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
  resetKeys()
  document.body.innerHTML = ''
})

/** The starts as the workspace makes them, with what each act was asked to do. */
function starts(host: { readonly openFolder?: () => void }, switches: boolean) {
  const done: string[] = []
  const acts = startsOf({
    store: {} as PageStore,
    front: {} as Front,
    terminal: { add: () => undefined },
    showSide: () => undefined,
    find: { set: (scope) => done.push(`palette ${scope}`) },
    switches,
    host,
  })
  return { acts, done }
}

async function rows(acts: EmptyActs) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  roots.push(root)
  await act(async () => root.render(<EmptyWindow acts={acts} />))
  return [...node.querySelectorAll('.lx-start-row')].map((row) => ({
    label: row.querySelector('.lx-start-label')?.textContent,
    chord: row.querySelector('.lx-start-chord')?.textContent ?? null,
    row: row as unknown as HTMLButtonElement,
  }))
}

test("Open Folder… is the host's folder picker, with its key, where the host gives one", async () => {
  const opened: string[] = []
  const { acts, done } = starts({ openFolder: () => opened.push('picker') }, true)
  const folder = (await rows(acts)).find((row) => row.label === 'Open Folder…')
  expect(folder?.chord).toBe('⌘O')
  await act(async () => folder?.row.click())
  expect(opened).toEqual(['picker'])
  expect(done).toEqual([])
})

test('without a folder picker it is the Projects palette, and with neither it is not offered', async () => {
  const { acts, done } = starts({}, true)
  const folder = (await rows(acts)).find((row) => row.label === 'Open Folder…')
  expect(folder?.chord).toBe('⌃⌘P')
  await act(async () => folder?.row.click())
  expect(done).toEqual(['palette Projects'])
  const none = (await rows(starts({}, false).acts)).map((row) => row.label)
  expect(none).not.toContain('Open Folder…')
})

test('a shortcut the person removed shows no chord, not an empty one', async () => {
  bindKey('chat', null)
  const shown = await rows(starts({}, false).acts)
  expect(shown.find((row) => row.label === 'Chat')?.chord).toBeNull()
  expect(shown.find((row) => row.label === 'New Terminal')?.chord).toBe('⌥⌘T')
})
