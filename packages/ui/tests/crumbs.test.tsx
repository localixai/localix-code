/**
 * The crumbs as the bar reads them: "machine / project / Work Session", the machine the window is
 * on named first even when it is the account's only one (its menu is where machines are switched
 * and added, TERM-122), and kept on the connections' page, where it is where the person is.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { createPageStore } from '../src/page/store.ts'
import { Crumbs } from '../src/workspace/crumbs.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

const ONE = [{ id: 'm1', name: 'Studio', detail: 'studio.local' }]
const TWO = [...ONE, { id: 'm2', name: 'Laptop', detail: 'laptop.local' }]

async function steps(servers: typeof ONE, inProject = true): Promise<string[]> {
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
  const names = [...node.querySelectorAll('.lx-bar-step-name, nav > span:last-child')].map(
    (one) => one.textContent ?? '',
  )
  await act(async () => root.unmount())
  return names
}

test('the only machine is named too: it leads', async () => {
  expect(await steps(ONE)).toEqual(['Studio', 'shop', 'Work Session 1'])
})

test('two machines: the one in use leads', async () => {
  expect(await steps(TWO)).toEqual(['Studio', 'shop', 'Work Session 1'])
})

test('out of a project the machine stays, as where the person is', async () => {
  expect((await steps(ONE, false))[0]).toBe('Studio')
})
