/**
 * Settings' localixd where the app keeps it, as the person reads its Updates line: the routine
 * words in the quiet ink in every state (found, installing, updated), and the warning's tone only
 * for an update that failed; and, while there is no copy, Set Up at work and what it came to.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { Keeper, KeeperTold } from '../src/home/keeper.ts'
import { NOTHING_TOLD } from '../src/home/keeper.ts'
import { KeeperRows } from '../src/home/settings-keeper.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const keeper: Keeper = {
  told: async () => NOTHING_TOLD,
  watch: () => () => undefined,
  install: async () => NOTHING_TOLD,
  update: async () => ({ newest: '0.8.0' }),
  reveal: async () => undefined,
}

const used = { from: 'kept up to date by Localix Code' }

async function draw(told: KeeperTold, by: Keeper = keeper) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<KeeperRows keeper={by} told={told} />))
  return node
}

const line = async (told: KeeperTold) => (await draw(told)).querySelector('[role="status"]')

test('the routine line is quiet when found and while installing', async () => {
  const found = await line({ ...NOTHING_TOLD, used, looking: false })
  expect(found?.textContent).toBe('Localix Code keeps the copy it installed up to date.')
  expect(found?.className).toBe('')
  await act(async () => root?.unmount())
  const installing = await line({ ...NOTHING_TOLD, used, looking: false, installing: '0.8.1' })
  expect(installing?.className).toBe('')
})

test('only an update that failed takes the warning tone', async () => {
  const failed = 'localixd 0.8.1 could not be installed: no room'
  const shown = await line({ ...NOTHING_TOLD, used, looking: false, failed })
  expect(shown?.textContent).toBe(failed)
  expect(shown?.className).toBe('lx-pref-failed')
})

test('Set Up says it is at work and takes no second press, then what it failed by, or nothing', async () => {
  const ends: { done: () => void; fail: (why: string) => void }[] = []
  const install = () =>
    new Promise<KeeperTold>((done, fail) => ends.push({ done: () => done(NOTHING_TOLD), fail }))
  const node = await draw({ ...NOTHING_TOLD, looking: false }, { ...keeper, install })
  const button = node.querySelector('button')
  const said = () => node.querySelector('[role="status"]')?.textContent ?? null
  expect(said()).toBeNull()
  await act(async () => button?.click())
  expect(said()).toBe('Setting Up…')
  expect(button?.disabled).toBe(true)
  await act(async () => ends[0]?.fail('no room on the disk'))
  expect(said()).toBe('no room on the disk')
  expect(button?.disabled).toBe(false)
  await act(async () => button?.click())
  expect(said()).toBe('Setting Up…')
  await act(async () => ends[1]?.done())
  expect(said()).toBeNull()
  expect(button?.disabled).toBe(false)
})
