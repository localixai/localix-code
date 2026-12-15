/**
 * The side's stack as a person moves through it: Settings opened from anywhere stands as a layer of
 * the side, Back with its title where the side's views were and its sections under it, the chosen
 * section in the main place; a section picked in the side shows in the main place; Back, Escape,
 * or a chat the window is told to show take the layer off and nothing of it is left. On a phone a
 * layer pushed shuts the drawer, since the layer's page is under it.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { askSettings, useSectionOver } from '../src/home/settings-at.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import {
  LayerMain,
  LayerSide,
  openSettings,
  popSide,
  pushSide,
  useSideTop,
} from '../src/workspace/side-stack.tsx'
import type { Front, Work } from '../src/workspace/front.ts'
import { usePhoneWork } from '../src/workspace/phone-work.ts'
import { useSideFold } from '../src/workspace/side-fold.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
// The page's store tells its readers on the next frame.
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => setTimeout(run, 0) })

const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })

/** The window's two places a layer draws in: the side and the main place. */
function Window() {
  const top = useSideTop()
  return (
    <>
      {top === null ? <aside className="own-views">Sessions</aside> : null}
      {top === null ? null : <LayerSide layer={top} fold={() => undefined} />}
      <LayerMain layer={top} store={store} nav={false} />
    </>
  )
}

async function drawn() {
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <HostProvider value={store.host}>
        <SlotsProvider value={{}}>
          <Window />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return { element, done: () => act(async () => root.unmount()) }
}

const title = (element: { querySelector: (q: string) => { textContent: string | null } | null }) =>
  element.querySelector('.lx-layer-main .lx-prefs-title')?.textContent

test('Settings opens as the side’s layer on its section; a section picked shows beside it', async () => {
  const { element, done } = await drawn()
  expect(element.querySelector('.own-views')).not.toBeNull()
  await act(async () => openSettings('usage'))
  expect(element.querySelector('.own-views')).toBeNull()
  expect(element.querySelector('.lx-side-back')?.textContent).toBe('Settings')
  expect(title(element)).toBe('Plan Usage')
  const general = [...element.querySelectorAll('.lx-settings-place')].find(
    (each) => each.textContent === 'General',
  ) as unknown as HTMLButtonElement
  await act(async () => general.click())
  expect(title(element)).toBe('General')
  await act(async () => (element.querySelector('.lx-side-back') as unknown as HTMLElement).click())
  expect(element.querySelector('.lx-layer-main')).toBeNull()
  expect(element.querySelector('.own-views')).not.toBeNull()
  await done()
})

test('Escape takes the layer off; a chat the window is told to show does too', async () => {
  const { element, done } = await drawn()
  await act(async () => pushSide('settings'))
  await act(async () => {
    page.dispatchEvent(new page.KeyboardEvent('keydown', { key: 'Escape' }))
  })
  expect(element.querySelector('.lx-layer-main')).toBeNull()
  askSettings('general')
  await act(async () => pushSide('settings'))
  await act(async () => {
    store.host.navigate({ kind: 'home' })
    await new Promise((settled) => setTimeout(settled, 5))
  })
  expect(element.querySelector('.lx-layer-main')).toBeNull()
  // Taking off a layer that is not there leaves the side's own views.
  await act(async () => popSide())
  expect(element.querySelector('.own-views')).not.toBeNull()
  await done()
})

test('on a phone a layer pushed shuts the drawer it was asked from', async () => {
  const asked: boolean[] = []
  function Phone() {
    useSideFold({
      fits: false,
      phone: true,
      over: { open: true, set: (open) => asked.push(open) },
      resize: { most: 480, set: () => undefined },
    })
    return null
  }
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  await act(async () => root.render(<Phone />))
  expect(asked).toEqual([])
  await act(async () => openSettings('machines'))
  expect(asked).toEqual([false])
  // Asked again while it is on top (its gear tapped from the drawer over it): room again.
  await act(async () => openSettings('settings'))
  expect(asked).toEqual([false, false])
  await act(async () => popSide())
  await act(async () => root.unmount())
})

test("on a phone the system's Back takes the section off, then the app's page, as Escape does", async () => {
  let over = false
  const sectionShown = () => over
  function Phone() {
    const top = useSideTop()
    usePhoneWork({
      phone: true,
      drawer: { open: false, set: () => undefined },
      front: { chatFront: true, toChat: () => undefined } as unknown as Front,
      work: { docs: {} } as unknown as Work,
      changed: [],
      layer: top !== null,
    })
    over = useSectionOver()
    return <p className="top">{top ?? 'chat'}</p>
  }
  // The page's history and its events, which Back on a phone reads as the window's own.
  const own = { history: globalThis.history, add: globalThis.addEventListener }
  const remove = globalThis.removeEventListener
  Object.assign(globalThis, {
    history: page.history,
    addEventListener: page.addEventListener.bind(page),
    removeEventListener: page.removeEventListener.bind(page),
  })
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  await act(async () => root.render(<Phone />))
  await act(async () => openSettings('machines'))
  expect(element.querySelector('.top')?.textContent).toBe('settings')
  // Machines… asked for its section: the section's page over the list is one step, Settings another.
  expect(page.history.state).toEqual({ lxDepth: 2 })
  expect(sectionShown()).toBe(true)
  // The shell's Back: the entry behind the one shown is shown, then told.
  const back = (to: number) =>
    act(async () => {
      page.history.replaceState(to === 0 ? null : { lxDepth: to }, '')
      page.window.dispatchEvent(new page.PopStateEvent('popstate', { state: null }))
    })
  await back(1)
  expect(sectionShown()).toBe(false)
  expect(element.querySelector('.top')?.textContent).toBe('settings')
  await back(0)
  expect(element.querySelector('.top')?.textContent).toBe('chat')
  await act(async () => root.unmount())
  Object.assign(globalThis, {
    history: own.history,
    addEventListener: own.add,
    removeEventListener: remove,
  })
})
