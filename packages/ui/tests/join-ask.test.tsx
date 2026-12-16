/**
 * This device joining the account, as the window's dialog shows it (`join-ask.tsx`): where to
 * allow it by the machines' names, the line that lists the requests there before any code, then
 * the code in cells with the line that approves it; Hide puts it away, and a stop says why and
 * asks again.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { JoinStage } from '../src/welcome/join-ask.tsx'
import { JoinAsk } from '../src/welcome/join-ask.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
})

async function draw(stage: JoinStage, hide: () => void = () => undefined): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root?.render(<JoinAsk stage={stage} self="this browser" hide={hide} />))
  // The dialog stands over the page, outside the host.
  const card = document.querySelector<HTMLElement>('.lx-dialog')
  if (card === null) throw new Error('no dialog')
  return card
}

const button = (card: HTMLElement, name: string): HTMLButtonElement => {
  const found = [...card.querySelectorAll('button')].find((each) => each.textContent === name)
  if (!found) throw new Error(`no ${name} in ${card.textContent}`)
  return found
}

const command = (card: HTMLElement) => card.querySelector('.lx-command')?.textContent ?? ''

test('before any code: where to allow it, and the line that lists the requests there', async () => {
  const card = await draw({ kind: 'asking', code: null, on: ['desk', 'box'] })
  expect(card.querySelector('.lx-dialog-title')?.textContent).toBe('Allow This Browser')
  expect(card.querySelector('.lx-dialog-detail')?.textContent).toContain(
    'Open Localix Code on desk or box to allow this browser',
  )
  expect(card.querySelector('.lx-code-cells')).toBeNull()
  expect(command(card)).toContain('localixd devices requests')
})

test('with the code: the cells to check, the line that approves it, and Hide', async () => {
  let hidden = 0
  const card = await draw({ kind: 'asking', code: 48_213, on: ['desk'] }, () => (hidden += 1))
  const cells = [...card.querySelectorAll('.lx-code-cell')].map((cell) => cell.textContent)
  expect(cells).toEqual(['0', '4', '8', '2', '1', '3'])
  expect(command(card)).toContain('localixd devices approve 048213')
  act(() => button(card, 'Hide').click())
  expect(hidden).toBe(1)
})

test('stopped: why, and Ask Again or Not Now', async () => {
  const done: string[] = []
  const card = await draw(
    {
      kind: 'stopped',
      why: 'The codes did not match.',
      on: ['desk'],
      again: () => done.push('again'),
    },
    () => done.push('hide'),
  )
  expect(card.querySelector('.lx-dialog-title')?.textContent).toBe('Ask desk Again?')
  expect(card.querySelector('.lx-dialog-detail')?.textContent).toBe('The codes did not match.')
  act(() => button(card, 'Ask Again').click())
  act(() => button(card, 'Not Now').click())
  expect(done).toEqual(['again', 'hide'])
})

test('a code says how long it is good for, where the host knows', async () => {
  const card = await draw({
    kind: 'asking',
    code: 48_213,
    on: ['desk'],
    until: Date.now() + 47_500,
  })
  expect(card.querySelector('.lx-join-time')?.textContent).toMatch(
    /^The code is good for 0:4[78]\.$/u,
  )
})

test('a host that does not know the code’s time says nothing of it', async () => {
  const card = await draw({ kind: 'asking', code: 48_213, on: ['desk'] })
  expect(card.querySelector('.lx-join-time')).toBeNull()
})

test('a code whose time ran out says so instead of counting below zero', async () => {
  const card = await draw({ kind: 'asking', code: 48_213, on: ['desk'], until: Date.now() - 2000 })
  expect(card.querySelector('.lx-join-time')?.textContent).toBe('The code’s time ran out.')
})

test('asking again waits where the account limits it, and says for how long', async () => {
  let asked = 0
  const stage: JoinStage = {
    kind: 'stopped',
    why: 'Too many requests from your account.',
    on: ['desk'],
    again: () => (asked += 1),
    retryAt: Date.now() + 7 * 60_000 - 500,
  }
  const card = await draw(stage)
  expect(card.querySelector('.lx-dialog-detail')?.textContent).toBe(
    'Too many requests from your account. You can ask again in 7 min.',
  )
  expect(button(card, 'Ask Again').disabled).toBe(true)
  await act(async () => button(card, 'Ask Again').click())
  expect(asked).toBe(0)
})

test('once the wait is over, asking again is offered as ever', async () => {
  let asked = 0
  const card = await draw({
    kind: 'stopped',
    why: 'Too many requests from your account.',
    on: ['desk'],
    again: () => (asked += 1),
    retryAt: Date.now() - 1000,
  })
  expect(card.querySelector('.lx-dialog-detail')?.textContent).toBe(
    'Too many requests from your account.',
  )
  await act(async () => button(card, 'Ask Again').click())
  expect(asked).toBe(1)
})
