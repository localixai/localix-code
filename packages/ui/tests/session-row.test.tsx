/**
 * A chat's row as a person reads and uses it: its second line says what waits, else the agent
 * (without repeating Working, which the leading spinner already shows), and in a workspace's side
 * only waiting rows add a second line; a double click on a row that may be managed types over its
 * title in place, Return keeps the new title, Escape and an empty field keep the old one.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { SessionRow as Row, TurnState } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import type { SessionManage } from '../src/home/session-manage.tsx'
import { SessionRow } from '../src/home/session-row.tsx'
import { stepped } from '../src/workspace/use-workspace-keys.ts'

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

const row = (turn: TurnState, title = 'Fix the cart'): Row => ({
  id: known(sessionId('s1')),
  title,
  cwd: '/work/shop',
  harness: { id: known(harnessId('claude')), name: 'Claude Code' },
  turn,
  updatedAt: 0,
  orderAt: 0,
  createdAt: null,
})

async function drawn(
  shown: Row,
  manage?: SessionManage,
  options?: {
    readonly showFolder?: boolean
    readonly work?: { readonly on: boolean }
  },
) {
  const node = document.createElement('ul')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => {
    root.render(
      <SessionRow
        row={shown}
        now={0}
        svg={null}
        open={() => undefined}
        showFolder={options?.showFolder ?? true}
        manage={manage}
        work={options?.work}
      />,
    )
  })
  return node
}

const metaOf = (node: { querySelector: (s: string) => { textContent: string | null } | null }) =>
  node.querySelector('.lx-row-meta')?.textContent

test('the second line says what waits, else the agent without repeating Working', async () => {
  expect(metaOf(await drawn(row('waiting')))).toBe('Waiting on youshop')
  expect(metaOf(await drawn(row('running')))).toBe('Claude Codeshop')
  expect(metaOf(await drawn(row('idle')))).toBe('Claude Codeshop')
})

test('a workspace side row hides the second line while idle or running, keeping it when waiting', async () => {
  const side = { showFolder: false, work: { on: true } }
  expect(metaOf(await drawn(row('idle'), undefined, side))).toBeUndefined()
  expect(metaOf(await drawn(row('running'), undefined, side))).toBeUndefined()
  expect(metaOf(await drawn(row('waiting'), undefined, side))).toBe('Waiting on you')
})

test('a chat leads with its agent’s mark whatever its turn does; how it stands is at the end', async () => {
  // `now` is 0 and so is the row's moment: it changed this instant (opened, or a turn just ended).
  const idle = await drawn(row('idle'))
  expect(idle.querySelector('.lx-row-lead [aria-label="Just finished"]')).toBeNull()
  expect(idle.querySelector('.lx-row-lead')?.textContent).not.toBe('')
  const running = await drawn(row('running'))
  expect(running.querySelector('.lx-row-lead')?.textContent).toBe(
    idle.querySelector('.lx-row-lead')?.textContent ?? '',
  )
  expect(running.querySelector('.lx-row-state [aria-label="Working"]')).not.toBeNull()
  const side = await drawn(row('running'), undefined, { work: { on: false } })
  expect(side.querySelector('.lx-row-state [aria-label="Working"]')).not.toBeNull()
})

test('a row with no hands has no menu and no field', async () => {
  const node = await drawn(row('idle'))
  expect(node.querySelector('[data-session-menu]')).toBeNull()
  await act(async () => {
    node
      .querySelector('.lx-session-button')
      ?.dispatchEvent(new page.MouseEvent('dblclick', { bubbles: true }) as unknown as Event)
  })
  expect(node.querySelector('input')).toBeNull()
})

async function typedOver(key: string, text: string) {
  const renamed: string[] = []
  const manage: SessionManage = {
    rename: (_row, title) => renamed.push(title),
    remove: () => undefined,
    stop: () => undefined,
  }
  const node = await drawn(row('idle'), manage)
  expect(node.querySelector('[data-session-menu]')).not.toBeNull()
  await act(async () => {
    node
      .querySelector('.lx-session-button')
      ?.dispatchEvent(new page.MouseEvent('dblclick', { bubbles: true }) as unknown as Event)
  })
  const field = node.querySelector('input') as unknown as HTMLInputElement
  expect(field.value).toBe('Fix the cart')
  field.value = text
  await act(async () => {
    field.dispatchEvent(
      new page.KeyboardEvent('keydown', { key, bubbles: true }) as unknown as Event,
    )
  })
  return { renamed, node }
}

test('Return keeps the title typed, in place of the old one', async () => {
  const { renamed, node } = await typedOver('Enter', '  Checkout totals ')
  expect(renamed).toEqual(['Checkout totals'])
  expect(node.querySelector('input')).toBeNull()
})

test('Escape, an empty field and the same title change nothing', async () => {
  expect((await typedOver('Escape', 'Other')).renamed).toEqual([])
  expect((await typedOver('Enter', '   ')).renamed).toEqual([])
  expect((await typedOver('Enter', 'Fix the cart')).renamed).toEqual([])
})

test('next and previous go round the open documents; from the chat, to the first or the last', () => {
  const keys = ['f:a', 'f:b', 'f:c']
  expect(stepped(keys, 'f:c', 1)).toBe('f:a')
  expect(stepped(keys, 'f:a', -1)).toBe('f:c')
  expect(stepped(keys, null, 1)).toBe('f:a')
  expect(stepped(keys, null, -1)).toBe('f:c')
  expect(stepped([], null, 1)).toBeNull()
})
