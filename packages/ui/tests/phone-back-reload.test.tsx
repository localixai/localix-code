/**
 * The phone's Back depth after a reload and beside the window's route: the depth is read from the
 * entries this load of the page made, so an entry from before a reload asks no step back (the
 * person is never taken off the place the address put them on), and an entry the route made
 * (Settings, its section) counts as none of the phone's own layers.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act, useState } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { usePhoneBack } from '../src/workspace/phone-back.ts'
import { openPage } from './support/page.ts'

const page = openPage()
const real = globalThis.history
const roots: Root[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
})
afterAll(async () => {
  Object.assign(globalThis, { history: real })
  await page.happyDOM.close()
})

function standIn(state: unknown) {
  const asked: string[] = []
  const history = {
    state,
    pushState(next: unknown) {
      asked.push('push')
      history.state = next
    },
    go(by: number) {
      asked.push(`go ${by}`)
    },
  }
  Object.assign(globalThis, { history })
  return { asked, history }
}

let setDrawer: (open: boolean) => void = () => undefined

function Drawer() {
  const [open, setOpen] = useState(false)
  setDrawer = setOpen
  usePhoneBack(true, [{ open, close: () => setOpen(false) }])
  return null
}

async function drawn() {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(<Drawer />))
}

test('an entry from before a reload asks no step back', async () => {
  const { asked } = standIn({ lxDepth: 2, lxDepthLoad: 'a load before this one' })
  await drawn()
  expect(asked).toEqual([])
})

test('a layer opened over an entry the route made is a step of its own', async () => {
  const { asked, history } = standIn(null)
  await drawn()
  act(() => setDrawer(true))
  expect(asked).toEqual(['push'])
  // The route makes an entry (Settings from the drawer) as the drawer shuts.
  act(() => {
    history.state = { lxIndex: 1 }
    setDrawer(false)
  })
  expect(asked).toEqual(['push'])
  act(() => setDrawer(true))
  expect(asked).toEqual(['push', 'push'])
})
