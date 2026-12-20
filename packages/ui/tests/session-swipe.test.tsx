/**
 * A chat's row in a phone's list (TERM-155): its acts slide out from its end, as a project's and a
 * computer's do (`SwipeRow`, a long press opens them too), so ending or deleting a chat is found
 * where the chat is, not only in the open chat's menu. A chat at work offers Stop first; every
 * chat offers Rename and Delete, the last in the error tone, and Delete asks first (the caller's
 * dialog). The row has no "…" of its own there.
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
  origin: 'made',
})

async function swiped(turn: TurnState) {
  const done: string[] = []
  const manage: SessionManage = {
    rename: () => done.push('rename'),
    remove: () => done.push('remove'),
    stop: () => done.push('stop'),
  }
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
        swipe
      />,
    )
  })
  const acts = [...node.querySelectorAll('.lx-swipe-acts button')]
  const press = async (label: string) => {
    const button = acts.find((each) => each.getAttribute('aria-label') === label)
    await act(async () => {
      button?.dispatchEvent(new page.MouseEvent('click', { bubbles: true }) as unknown as Event)
    })
  }
  return { node, done, press, labels: acts.map((each) => each.getAttribute('aria-label')) }
}

test('an idle chat slides out Rename and Delete, Delete red; no "…" of its own', async () => {
  const { node, labels } = await swiped('idle')
  expect(labels).toEqual(['Rename', 'Delete'])
  expect(node.querySelector('[aria-label="Delete"]')?.hasAttribute('data-danger')).toBe(true)
  expect(node.querySelector('[data-session-menu]')).toBeNull()
})

test('a chat at work offers Stop first, and Stop ends its turn', async () => {
  const { labels, press, done } = await swiped('running')
  expect(labels).toEqual(['Stop', 'Rename', 'Delete'])
  await press('Stop')
  expect(done).toEqual(['stop'])
})

test('Delete asks through the caller, and Rename types over the title in place', async () => {
  const { node, press, done } = await swiped('waiting')
  await press('Delete')
  expect(done).toEqual(['remove'])
  await press('Rename')
  expect(node.querySelector('input')?.value).toBe('Fix the cart')
})
