/**
 * What the sessions' list says with nothing under it, by whose list it is: a workspace side's and a
 * list held to its project say it in the product's words; the chats' history says its own, and in a
 * workspace with none offers to start one or to show every folder.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { Intent, SessionId, SessionRow } from '@localix-code/contracts'

import { FlagsProvider } from '../src/flags.tsx'
import type { SessionListProps } from '../src/home/session-list.tsx'
import { SessionList } from '../src/home/session-list.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const nothing = () => undefined
const HERE = '/work/shop'
const elsewhere: SessionRow = {
  id: 's9' as SessionId,
  title: 'Far away',
  cwd: '/work/other',
  harness: null,
  turn: 'idle',
  updatedAt: Date.now(),
  orderAt: Date.now(),
  createdAt: null,
}

/** The list with `over`; `every` is the switch to every folder, on. */
async function draw(over: Partial<SessionListProps>, every = false) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <FlagsProvider value={every ? { 'sessions.all-folders': true } : {}}>
          <SessionList
            rows={[]}
            listing="complete"
            harnesses={[]}
            folders={[HERE]}
            open={nothing}
            start={null}
            {...over}
          />
        </FlagsProvider>
      </HostProvider>,
    ),
  )
  const line = () => {
    const note = node.querySelector('.lx-list-note')
    return note && [note.textContent, note.className, note.getAttribute('data-empty')]
  }
  return { node, posted, line }
}

const work = { add: nothing, chosen: null }
const NOTE = 'lx-quiet lx-list-note'

test('a workspace side’s and a project’s list say it in the product’s words', async () => {
  const side = await draw({ work, held: true })
  expect(side.line()).toEqual(['No Sessions', `${NOTE} lx-work-empty`, null])
  await act(async () => root?.unmount())
  const held = await draw({ held: true })
  expect(held.line()).toEqual(['No Sessions', NOTE, ''])
  await act(async () => root?.unmount())
  for (const over of [{ work, held: true }, { held: true }]) {
    const missed = await draw({ ...over, query: 'cart' })
    expect(missed.line()).toEqual(['No Matching Sessions', NOTE, ''])
    await act(async () => root?.unmount())
  }
})

test('the history says its own, of every folder', async () => {
  for (const [over, every] of [
    [{}, true],
    [{ folders: [] }, false],
  ] as const) {
    const all = await draw(over, every)
    expect(all.line()).toEqual(['No sessions yet.', NOTE, ''])
    expect(all.node.querySelector('.lx-empty-list')).toBeNull()
    await act(async () => root?.unmount())
  }
  const missed = await draw({ query: 'cart' }, true)
  expect(missed.line()).toEqual(['No sessions match “cart”.', NOTE, ''])
})

test('a workspace with no chats offers the first one, or every folder', async () => {
  let started = 0
  const { node, posted, line } = await draw({
    rows: [elsewhere],
    start: () => void (started += 1),
  })
  expect(line()).toBeNull()
  expect(node.querySelector('.lx-empty-list')?.textContent).toContain(
    'No sessions in this workspace yet.',
  )
  expect(node.querySelector('.lx-scope')?.textContent).toContain('Show all folders (1 more)')
  // No chat of the workspace, so nothing to search either.
  expect(node.querySelector('input')).toBeNull()
  const [first, every] = [...node.querySelectorAll<HTMLElement>('.lx-empty-actions button')]
  await act(async () => first?.click())
  expect(started).toBe(1)
  await act(async () => every?.click())
  await act(async () => node.querySelector<HTMLElement>('.lx-scope button')?.click())
  const on = { type: 'flag', name: 'sessions.all-folders', on: true } as const
  expect(posted).toEqual([on, on])
})

test('with every folder shown its own field searches them, and a missed search offers nothing', async () => {
  const { node, line } = await draw({ rows: [elsewhere] }, true)
  expect(node.textContent).toContain('Far away')
  const field = node.querySelector('input')
  if (field === null) throw new Error('no field')
  expect(field.getAttribute('aria-label')).toBe('Search sessions')
  await act(async () => typeInto(field, 'cart'))
  expect(line()?.[0]).toBe('No sessions match “cart”.')
  expect(node.querySelector('.lx-empty-list')).toBeNull()
})

test('while the list is read, or a new chat stands at its head, nothing is called empty', async () => {
  const read = await draw({ listing: 'loading', held: true })
  expect(read.line()).toBeNull()
  await act(async () => root?.unmount())
  const partial = await draw({ listing: 'partial', held: true })
  expect(partial.node.textContent).toContain('No Sessions')
  expect(partial.node.textContent).toContain('Loading more sessions')
})
