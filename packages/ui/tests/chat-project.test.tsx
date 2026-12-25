/**
 * A chat chosen in a window with no project open brings its project with it: the window's
 * project becomes the one the chat runs in (the machine's project whose folder holds the chat's,
 * the deepest; the chat's own folder where none does), and the chat stays the one opened. One
 * rule for every way a chat is opened there (the side's list, Chat History, the palette), since
 * each of them only goes to the chat's route. In a project, opening a chat changes no project.
 */
import { afterAll, expect, test } from 'bun:test'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { ProjectRow, SessionId, SessionRow, ViewState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { createPageStore } from '../src/page/store.ts'
import { projectOfChat, useChatBringsProject } from '../src/workspace/chat-project.ts'
import { usePhoneBack } from '../src/workspace/phone-back.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => (run(), null) })

const project = (path: string): ProjectRow => ({
  path,
  name: path.split('/').at(-1) ?? path,
  pinned: false,
  openedAt: 1,
  repo: true,
})

/** A chat's id, as the machine names it. */
function sid(raw: string): SessionId {
  const id = sessionId(raw)
  if (id === null) throw new Error(`no id ${raw}`)
  return id
}

const chat = (id: string, cwd: string): SessionRow => ({
  id: sid(id),
  title: `Chat ${id}`,
  cwd,
  harness: null,
  turn: 'idle',
  updatedAt: 1,
  orderAt: 0,
  createdAt: null,
})

const PROJECTS = [project('/w/shop'), project('/w/shop/web'), project('/w/api')]

test("a chat's project is the deepest of the machine's projects that holds its folder", () => {
  expect(projectOfChat('/w/shop/web/src', PROJECTS)).toBe('/w/shop/web')
  expect(projectOfChat('/w/shop/docs', PROJECTS)).toBe('/w/shop')
  expect(projectOfChat('/w/api', PROJECTS)).toBe('/w/api')
  // A folder no project holds is the project itself.
  expect(projectOfChat('/w/notes', PROJECTS)).toBe('/w/notes')
})

/** A window on `folder` whose machine lists the chats below; what it opened is kept. */
async function windowOn(folder: string) {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const state: ViewState = {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready' },
    sessions: [chat('a', '/w/shop/web/src'), chat('b', '/w/api')],
    projects: PROJECTS,
  }
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state }] })
  const opened: [string, string | undefined][] = []
  function Window() {
    useChatBringsProject(store, folder, (path, chosen) => opened.push([path, chosen]))
    return null
  }
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () => createRoot(node).render(<Window />))
  return { store, opened }
}

test('with no project open, the chat pressed opens its project with the chat in front', async () => {
  const { store, opened } = await windowOn('')
  expect(opened).toEqual([])
  await act(async () => store.host.navigate({ kind: 'session', session: sid('a') }))
  expect(opened).toEqual([['/w/shop/web', 'a']])
})

test('in a project, a chat opened changes no project', async () => {
  const { store, opened } = await windowOn('/w/shop')
  await act(async () => store.host.navigate({ kind: 'session', session: sid('b') }))
  await act(async () => store.host.navigate({ kind: 'home' }))
  expect(opened).toEqual([])
})

test('pressed in a phone’s drawer, the project waits for the drawer’s step back', async () => {
  const { store, opened } = await windowOn('')
  const drawer = { set: (_open: boolean): void => undefined }
  function Drawer() {
    const [open, set] = useState(true)
    drawer.set = set
    usePhoneBack(true, [{ open, close: () => set(false) }])
    return null
  }
  const real = globalThis.history
  const base: unknown = null
  const entries: unknown[] = [base]
  const stand = {
    get state() {
      return entries.at(-1)
    },
    pushState: (state: unknown) => void entries.push(state),
    go: () => undefined,
  }
  Object.assign(globalThis, { history: stand })
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<Drawer />))
  await act(async () => {
    store.host.navigate({ kind: 'session', session: sid('a') })
    drawer.set(false)
  })
  expect(opened).toEqual([])
  entries.pop()
  await act(async () => void dispatchEvent(new Event('popstate')))
  expect(opened).toEqual([['/w/shop/web', 'a']])
  await act(async () => root.unmount())
  Object.assign(globalThis, { history: real })
})
