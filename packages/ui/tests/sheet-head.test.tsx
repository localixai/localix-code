/**
 * The ui's bottom sheet with a head: a sheet that shows a thing by its name (a file, a diff, a
 * page of the app, a link's ask) says that name where a person reads it, with what goes beside it,
 * and has a Close a person sees, which shuts it; one with no head names itself for assistive tools
 * alone. A finger's swipe that starts on a sheet's veil is the sheet's, never the drawer's.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { Drawer } from '../src/controls/drawer.tsx'
import { swipeable } from '../src/lib/swipe.ts'

let window: Window
let root: Root

beforeEach(() => {
  window = new Window()
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const host = window.document.createElement('div') as unknown as HTMLElement
  window.document.body.append(host as never)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  await window.happyDOM.close()
})

const sheet = () => window.document.querySelector('[role="dialog"]')

test('a sheet with a head shows its name, what goes beside it, and a Close that shuts it', async () => {
  let shut = 0
  await act(async () =>
    root.render(
      <Drawer
        open
        close={() => (shut += 1)}
        title="notes.md"
        head={{ tools: <span className="tool">2 of 4</span> }}
      >
        <p>text</p>
      </Drawer>,
    ),
  )
  const head = sheet()?.querySelector('.lx-sheet-head')
  expect(head?.querySelector('.lx-sheet-name')?.textContent).toBe('notes.md')
  expect(head?.querySelector('.tool')?.textContent).toBe('2 of 4')
  const close = head?.querySelector('button[aria-label="Close"]')
  expect(close).toBeTruthy()
  await act(async () => (close as unknown as { click: () => void } | null)?.click())
  expect(shut).toBe(1)
})

test('a sheet with no head names itself for assistive tools alone', async () => {
  await act(async () =>
    root.render(
      <Drawer open close={() => undefined} title="Model">
        <p>rows</p>
      </Drawer>,
    ),
  )
  expect(sheet()?.getAttribute('aria-label')).toBe('Model')
  expect(sheet()?.querySelector('.lx-sheet-head')).toBeNull()
})

test('a swipe that starts on a sheet’s veil is not the drawer’s', () => {
  const veil = window.document.createElement('div')
  veil.className = 'lx-drawer-veil'
  window.document.body.append(veil)
  expect(swipeable({ target: veil as unknown as Element, trackpad: false })).toBe(false)
  const chat = window.document.createElement('div')
  window.document.body.append(chat)
  expect(swipeable({ target: chat as unknown as Element, trackpad: false })).toBe(true)
})
