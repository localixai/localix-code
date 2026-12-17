/**
 * Back on a phone takes off the topmost layer first, as Escape does (TERM-150, found on Android):
 * a sheet or a dialog opened over the drawer (the account's menu at its foot) is a step of the
 * tab's history above the drawer's, so Back shuts the sheet and leaves the drawer; and a sheet
 * never outlives the layer it was opened over, so the drawer shut any other way takes the sheet
 * with it. The sheet here asks for its layer as the ui's sheets and dialogs do (`Slots.useLayer`,
 * `controls/drawer.tsx`, `controls/dialog.tsx`); its part stays drawn while the drawer is shut, as
 * the drawer's own parts do.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act, useState } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { SlotsProvider, useSlots } from '../src/slots.tsx'
import { depthMark } from '../src/workspace/phone-back.ts'
import { usePhoneLayers } from '../src/workspace/phone-layers.ts'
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

/** A history that records what is asked of it; a step back arrives when the test says so. */
function standIn() {
  const asked: string[] = []
  const history = {
    state: null as unknown,
    pushState(state: unknown) {
      asked.push('push')
      history.state = state
    },
    go(by: number) {
      asked.push(`go ${by}`)
    },
  }
  Object.assign(globalThis, { history })
  /** The person's Back: the entry under the top one becomes the current one. */
  const back = (state: unknown) => {
    history.state = state
    act(() => {
      dispatchEvent(new Event('popstate'))
    })
  }
  return { asked, back }
}

/** What the drawn window shows, and its presses. */
const at = {
  drawer: false,
  sheet: false,
  openSheet: () => undefined as void,
  shutDrawer: () => undefined as void,
}

/** The account's menu at the drawer's foot: a sheet under a finger. */
function AccountSheet() {
  const [open, setOpen] = useState(false)
  at.sheet = open
  at.openSheet = () => setOpen(true)
  useSlots().useLayer?.(open, () => setOpen(false))
  return null
}

function PhoneWindow() {
  const [drawer, setDrawer] = useState(true)
  at.drawer = drawer
  at.shutDrawer = () => setDrawer(false)
  const useLayer = usePhoneLayers(true, [{ open: drawer, close: () => setDrawer(false) }])
  return (
    <SlotsProvider value={{ useLayer }}>
      <AccountSheet />
    </SlotsProvider>
  )
}

async function drawn() {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(<PhoneWindow />))
}

test('Back shuts the sheet over the drawer first, then the drawer', async () => {
  const { asked, back } = standIn()
  await drawn()
  expect(asked).toEqual(['push'])
  act(() => at.openSheet())
  // The sheet is a step of its own, over the drawer's.
  expect(asked).toEqual(['push', 'push'])
  back(depthMark(1))
  expect(at.sheet).toBe(false)
  expect(at.drawer).toBe(true)
  back(null)
  expect(at.drawer).toBe(false)
  expect(asked).toEqual(['push', 'push'])
})

test('a sheet does not outlive the drawer it was opened over', async () => {
  const { asked } = standIn()
  await drawn()
  act(() => at.openSheet())
  act(() => at.shutDrawer())
  expect(at.sheet).toBe(false)
  // Both steps are given back at once.
  expect(asked).toEqual(['push', 'push', 'go -2'])
})
