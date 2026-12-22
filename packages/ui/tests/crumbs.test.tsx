/**
 * The crumbs as the bar reads them: "computer / project / Session", the computer the window is
 * on named first even when it is the account's only one (its menu is where computers are switched
 * and added, TERM-122), and kept on the connections' page, where it is where the person is.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { harnessId, sessionId } from '@localix-code/contracts'

import { createPageStore } from '../src/page/store.ts'
import { Crumbs } from '../src/workspace/crumbs.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const frame = globalThis.requestAnimationFrame
const cancelFrame = globalThis.cancelAnimationFrame
globalThis.requestAnimationFrame = (run: FrameRequestCallback) => (run(0), 0)
globalThis.cancelAnimationFrame = () => undefined
afterAll(async () => {
  globalThis.requestAnimationFrame = frame
  globalThis.cancelAnimationFrame = cancelFrame
  await page.happyDOM.close()
})

const ONE = [{ id: 'm1', name: 'Studio', detail: 'studio.local' }]
const TWO = [...ONE, { id: 'm2', name: 'Laptop', detail: 'laptop.local' }]

async function mountCrumbs(servers: typeof ONE, inProject = true) {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => {
    root.render(
      <Crumbs
        servers={servers}
        server="m1"
        pickServer={() => undefined}
        addServer={() => undefined}
        work={inProject ? { store, folder: '/w/shop', openProject: () => undefined } : null}
        {...(inProject ? {} : { place: 'Connections' })}
      />,
    )
  })
  const names = () =>
    [...node.querySelectorAll('.lx-bar-step-name, nav > span:last-child')].map(
      (one) => one.textContent ?? '',
    )
  const unmount = async () => {
    await act(async () => root.unmount())
    node.remove()
  }
  return { store, node, names, unmount }
}

test('the only machine is named too: it leads', async () => {
  const { names, unmount } = await mountCrumbs(ONE)
  expect(names()).toEqual(['Studio', 'shop', 'New Session'])
  await unmount()
})

test('two machines: the one in use leads', async () => {
  const { names, unmount } = await mountCrumbs(TWO)
  expect(names()).toEqual(['Studio', 'shop', 'New Session'])
  await unmount()
})

test('out of a project the machine stays, as where the person is', async () => {
  const { names, unmount } = await mountCrumbs(ONE, false)
  expect(names()[0]).toBe('Studio')
  await unmount()
})

test('session crumb adopts title and agent harness icon when a session starts', async () => {
  const { store, node, names, unmount } = await mountCrumbs(ONE)
  const lastStep = () => node.querySelector('.lx-bar-step[data-here]')
  // Before a chat starts: neutral session icon, no agent harness mark.
  expect(names()[2]).toBe('New Session')
  expect(lastStep()?.querySelector('.lx-harness-icon')).toBeNull()
  const sid = sessionId('s1')
  const hid = harnessId('claude')
  if (sid === null || hid === null) throw new Error('invalid id')
  await act(async () => {
    store.receive({
      type: 'ops',
      ops: [
        {
          op: 'connection',
          connection: {
            phase: 'ready',
            daemon: null,
            problem: null,
            harnesses: [
              {
                id: hid,
                name: 'Claude Code',
                state: 'ready',
                icon: null,
                source: 'installed',
                removable: true,
                signIn: [],
              },
            ],
            denied: [],
          },
        },
        {
          op: 'sessions',
          rows: [
            {
              id: sid,
              title: 'Fix auth flow',
              cwd: '/w/shop',
              harness: { id: hid, name: 'Claude Code' },
              turn: 'idle',
              updatedAt: 10,
              orderAt: 0,
              createdAt: null,
            },
          ],
          listing: 'complete',
        },
      ],
    })
    store.host.navigate({ kind: 'session', session: sid })
  })
  expect(names()[2]).toBe('Fix auth flow')
  expect(lastStep()?.querySelector('.lx-harness-icon')).not.toBeNull()
  await unmount()
})

test('computer menu drops duplicate or blank details and keeps leading icons', async () => {
  const servers = [
    { id: 'm1', name: 'RSARYEV', detail: 'RSARYEV' },
    { id: 'm2', name: 'Studio', detail: 'studio.local' },
    { id: 'm3', name: 'Workbox', detail: '   ' },
  ]
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => {
    root.render(
      <Crumbs
        servers={servers}
        server="m1"
        pickServer={() => undefined}
        addServer={() => undefined}
        manageServer={() => undefined}
        manageServers={() => undefined}
        work={{ store, folder: '/w/shop', openProject: () => undefined }}
      />,
    )
  })
  const trigger = node.querySelector<HTMLButtonElement>('.lx-bar-step')
  expect(trigger?.getAttribute('title')).toBe('RSARYEV')
  await act(async () => {
    trigger?.click()
  })
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  const rows = items.map((item) => ({
    label: item.querySelector('.lx-list-label')?.textContent,
    detail: item.querySelector('.lx-list-detail')?.textContent ?? null,
    hasLead: item.querySelector('.lx-list-lead .lx-icon') !== null,
  }))
  expect(rows).toEqual([
    { label: 'RSARYEV', detail: null, hasLead: true },
    { label: 'Studio', detail: 'studio.local', hasLead: true },
    { label: 'Workbox', detail: null, hasLead: true },
    { label: 'Manage Computer…', detail: null, hasLead: true },
    { label: 'Add Computer…', detail: null, hasLead: true },
    { label: 'Computers…', detail: null, hasLead: true },
  ])
  // One line, between the computers and what is done with them.
  const lines = [...document.querySelectorAll('[role="separator"]')]
  expect(lines.map((line) => line.nextElementSibling?.textContent)).toEqual(['Manage Computer…'])
  await act(async () => root.unmount())
  node.remove()
})
