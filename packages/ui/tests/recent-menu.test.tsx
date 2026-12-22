/**
 * The recent models, from a right press on the model chip: a model of an agent that only wants an
 * update is offered as the picker offers it, and one of an agent that cannot run is out of reach
 * of the keys as it is of the pointer.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { HarnessView, Intent, OptionView } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import { RecentMenu } from '../src/composer/model/recent-menu.tsx'
import { toolbarPlan } from '../src/composer/picker-face.ts'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

const must = <T,>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('missing')
  return value
}
const SESSION = must(sessionId('s1'))

const agent = (id: string, state: HarnessView['state']): HarnessView => ({
  id: must(harnessId(id)),
  name: id,
  state,
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [],
})

const value = (name: string) => ({ value: name, name, description: null, provider: null })
const MODEL: OptionView = {
  kind: 'select',
  id: 'model',
  name: 'Model',
  category: 'model',
  value: 'now',
  choices: {
    groups: [
      { id: 'ready', name: 'ready', values: [value('now'), value('other')] },
      { id: 'old', name: 'old', values: [value('old-model')] },
      { id: 'gone', name: 'gone', values: [value('gone-model')] },
    ],
  },
}

async function menu(recents: readonly string[]) {
  const posted: Intent[] = []
  const harnesses = [
    agent('ready', 'ready'),
    agent('old', 'outdated'),
    agent('gone', 'unavailable'),
  ]
  const face = must(toolbarPlan([MODEL], { harnesses, own: null }).model)
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <RecentMenu session={SESSION} face={face} recents={recents} close={() => undefined} />
      </HostProvider>,
    ),
  )
  const press = (key: string) =>
    act(async () => {
      const down = new page.KeyboardEvent('keydown', { key, bubbles: true })
      node.querySelector('.lx-menu-panel')?.dispatchEvent(down as unknown as Event)
    })
  const entry = (name: string) =>
    [...node.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((each) =>
      each.textContent?.includes(name),
    )
  return { posted, press, entry, end: () => act(async () => root.unmount()) }
}

test('a model of an agent that only wants an update is offered, as in the picker', async () => {
  const { entry, posted, end } = await menu(['old-model'])
  await act(async () => entry('old-model')?.click())
  expect(posted).toEqual([
    { type: 'option', session: SESSION, option: 'model', value: 'old-model' },
  ])
  await end()
})

test('the keys pass over a model that cannot run, and Return never picks it', async () => {
  const first = await menu(['gone-model', 'other'])
  await first.press('Enter')
  expect(first.posted).toMatchObject([{ type: 'option', value: 'other' }])
  await first.end()
  const alone = await menu(['gone-model'])
  await alone.press('ArrowDown')
  await alone.press('Enter')
  expect(alone.posted).toEqual([])
  await alone.end()
})
