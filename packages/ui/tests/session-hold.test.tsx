/**
 * A chat's row in a list: its menu (the "…" a pointer finds, a long press under a finger, as a
 * project's and a terminal's row do, `HoldRow`) holds what is done to it, so ending or deleting a
 * chat is found where the chat is. A chat at work offers Stop first; every chat offers Rename and
 * Delete…, the last in the error tone, and Delete asks first (the caller's dialog). A phone's list
 * leaves the sideways swipe to its pages, so a row takes none.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { SessionRow as Row, TurnState } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import type { SessionManage } from '../src/home/session-manage.tsx'
import { SessionRow } from '../src/home/session-row.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const known = <T,>(value: T | null): T => {
  if (value === null) throw new Error('an empty id')
  return value
}

const row = (turn: TurnState): Row => ({
  id: known(sessionId('s1')),
  title: 'Fix the cart',
  cwd: '/work/shop',
  harness: { id: known(harnessId('claude')), name: 'Claude Code' },
  turn,
  updatedAt: 0,
  orderAt: 0,
  createdAt: null,
})

/** A click through React's act, as a finger's or a mouse's. */
async function click(element: Element | null | undefined) {
  await act(async () => {
    element?.dispatchEvent(new page.MouseEvent('click', { bubbles: true }) as unknown as Event)
  })
}

/** The open menu's entries. */
const entries = () => [...document.querySelectorAll('[role="menuitem"]')]

async function menuOf(turn: TurnState) {
  const done: string[] = []
  const manage: SessionManage = {
    rename: () => done.push('rename'),
    remove: () => done.push('remove'),
    stop: () => done.push('stop'),
  }
  // Each case starts on a blank page: an earlier case's open menu is no entry of this one.
  document.body.innerHTML = ''
  const node = document.createElement('ul')
  document.body.append(node)
  await act(async () => {
    createRoot(node).render(
      <SessionRow
        row={row(turn)}
        now={0}
        icon={null}
        open={() => undefined}
        showFolder={false}
        manage={manage}
      />,
    )
  })
  await click(node.querySelector('[data-session-menu]'))
  const labels = entries().map((each) => each.textContent?.trim())
  const press = async (label: string) => {
    await click(entries().find((each) => each.textContent?.trim().startsWith(label)))
  }
  return { node, done, press, labels }
}

test('an idle chat offers Rename and Delete…, and no swipe of its own', async () => {
  const { node, labels } = await menuOf('idle')
  expect(labels).toEqual(['Rename', 'Delete…'])
  expect(node.querySelector('.lx-swipe, .lx-swipe-acts')).toBeNull()
})

test('a chat at work offers Stop first, and Stop ends its turn', async () => {
  const { labels, press, done } = await menuOf('running')
  expect(labels).toEqual(['Stop', 'Rename', 'Delete…'])
  await press('Stop')
  expect(done).toEqual(['stop'])
})

test('Delete asks through the caller', async () => {
  const { press, done } = await menuOf('waiting')
  await press('Delete')
  expect(done).toEqual(['remove'])
})
