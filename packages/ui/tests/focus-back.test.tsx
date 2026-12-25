/**
 * Where the focus goes as a surface over the page opens and shuts: the downloads' list is reached by
 * Tab, and Escape, the veil and the drawer's shutting give the focus back to what had it, never to
 * a text field under a finger, whose caret would raise the keyboard.
 */
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import type { ReactNode } from 'react'
import { act, useRef } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { Drawer } from '../src/controls/drawer.tsx'
import { failDownload, resetDownloads, startDownload } from '../src/files/download-store.ts'
import { DownloadsButton } from '../src/files/downloads-menu.tsx'
import { STILL } from '../src/files/project-moves.ts'
import { HostProvider } from '../src/host.tsx'
import { Palette } from '../src/palette/palette.tsx'
import { createPageStore } from '../src/page/store.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { PhoneDrawer } from '../src/workspace/phone-drawer.tsx'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { openPage } from './support/page.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
const was = {
  matchMedia: globalThis.matchMedia,
  CustomEvent: globalThis.CustomEvent,
  requestAnimationFrame: globalThis.requestAnimationFrame,
}
let finger = false
Object.assign(globalThis, {
  matchMedia: (query: string) => ({
    matches: finger && query === '(pointer: coarse)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }),
  CustomEvent: page.CustomEvent,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
})
afterAll(() => {
  Object.assign(globalThis, was)
  resetDownloads()
  page.close()
})

let root: Root
beforeEach(() => {
  finger = false
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.innerHTML = ''
})

const nothing = () => undefined
const show = (what: ReactNode) => act(async () => root.render(what))
const find = (selector: string): HTMLElement => {
  const node = document.querySelector<HTMLElement>(selector)
  if (node === null) throw new Error(`no ${selector}`)
  return node
}
const escape = () =>
  act(async () => {
    const down = new page.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    document.activeElement?.dispatchEvent(down as unknown as Event)
  })

test('the downloads’ list takes the focus as it opens, keeps it as a row goes, and gives it back', async () => {
  for (const name of ['a.bin', 'b.bin'])
    failDownload(startDownload({ name, path: `/${name}` }), 'Network lost')
  await show(<DownloadsButton />)
  const button = find('.lx-dl-trigger')
  button.focus()
  await act(async () => button.click())
  const list = find('.lx-dl-float')
  expect(document.activeElement).toBe(list)
  const remove = find('[aria-label="Remove a.bin"]')
  remove.focus()
  await act(async () => remove.click())
  expect(document.activeElement).toBe(list)
  await escape()
  expect(document.querySelector('.lx-dl-float')).toBeNull()
  expect(document.activeElement).toBe(button)
})

/** A field to write in, and the search over it while `open`. */
function Writing(props: { readonly open: boolean }) {
  const anchor = useRef<HTMLDivElement>(null)
  return (
    <>
      <div ref={anchor} />
      <textarea id="message" />
      {props.open ? (
        <Palette
          close={() => root.render(<Writing open={false} />)}
          anchor={anchor}
          sources={{ sessions: [], commands: [], projects: [] } as never}
          scope="All"
          search={async () => ({ matches: [] })}
        />
      ) : null}
    </>
  )
}

test('Escape from the search gives the caret back to the message', async () => {
  await show(<Writing open={false} />)
  find('#message').focus()
  await show(<Writing open />)
  expect(document.activeElement).toBe(find('.lx-palette-field input'))
  await escape()
  expect(document.activeElement).toBe(find('#message'))
})

/** A page with a button and a field, and a sheet over it while `open`. */
const sheet = (open: boolean) => (
  <>
    <button type="button" id="opener" />
    <textarea id="message" />
    {open ? (
      <Drawer open close={nothing} title="Add" fit>
        <p>rows</p>
      </Drawer>
    ) : null}
  </>
)

/** The library gives the focus back a turn after the sheet has gone. */
const gone = () => act(async () => new Promise<void>((done) => requestAnimationFrame(() => done())))

for (const [from, back] of [
  ['#opener', '#opener'],
  ['#message', 'body'],
] as const)
  test(`a finger’s sheet opened from ${from} leaves the focus on ${back}`, async () => {
    finger = true
    await show(sheet(false))
    find(from).focus()
    await show(sheet(true))
    expect(document.activeElement).toBe(find('[role="dialog"]'))
    await show(sheet(false))
    await gone()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(find(back))
  })

test('a sheet whose pick moved the focus leaves it there', async () => {
  finger = true
  await show(sheet(false))
  find('#opener').focus()
  await show(sheet(true))
  expect(document.activeElement).toBe(find('[role="dialog"]'))
  find('#message').focus()
  await show(sheet(false))
  await gone()
  expect(document.activeElement).toBe(find('#message'))
})

test('the phone’s drawer gives the focus back to the button that opened it', async () => {
  finger = true
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  const docs = createDocsStore({ getItem: () => null, setItem: nothing }, 'docs', nothing)
  const store = createPageStore({ post: nothing, saved: null, save: nothing })
  const drawer = (open: boolean) => (
    <HostProvider value={store.host}>
      <button type="button" id="opener" />
      <PhoneDrawer
        store={store}
        readers={idle() as WorkspaceReaders}
        folder=""
        view="sessions"
        setView={nothing}
        openFile={nothing}
        openDiff={nothing}
        chosen={null}
        changed={STILL}
        account={false}
        renamed={nothing}
        newSession={nothing}
        docs={docs}
        open={open}
        set={nothing}
        places={null}
        terminals={{ open: nothing, add: nothing }}
        openPage={nothing}
        devices={{ front: null, open: () => undefined, beside: null }}
        tabs={{ count: 0, shown: false, set: nothing, show: nothing, chat: nothing }}
        settings={nothing}
      />
    </HostProvider>
  )
  await show(drawer(false))
  find('#opener').focus()
  await show(drawer(true))
  expect(document.activeElement).toBe(find('.lx-nav-drawer'))
  await show(drawer(false))
  expect(document.activeElement).toBe(find('#opener'))
})
