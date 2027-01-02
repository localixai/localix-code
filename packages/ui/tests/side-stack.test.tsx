/**
 * The side's stack as a person moves through it: Settings opened from anywhere stands as a layer of
 * the side, Back with its title where the side's views were and its sections under it, the chosen
 * section in the main place; a section picked in the side shows in the main place; Back, Escape,
 * or a chat the window is told to show take the layer off and nothing of it is left. On a phone a
 * layer pushed shuts the drawer, since the layer's page is under it. A phone folded or unfolded
 * moves the sections' list and leaves the section's page as it stands.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { askMachine, askSettings, useSectionOver } from '../src/workspace/settings-at.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import {
  LayerMain,
  LayerSide,
  openSettings,
  popSide,
  useSideTop,
} from '../src/workspace/side-stack.tsx'
import { useSideFold } from '../src/workspace/side-fold.ts'
import { NO_PLACE } from '@localix-code/contracts'

import { startRoute, stopRoute } from '../src/workspace/window-router.ts'
import { openPage } from './support/page.ts'
import { standInTab } from './support/route-port.ts'

const page = openPage()
afterAll(() => page.close())
// A test that failed half way leaves neither its width nor its place to the tests after it.
const realMedia = globalThis.matchMedia
/** A phone's width, as the page's media answers it to a reader that also follows its changes. */
const PHONE_MEDIA = {
  matches: true,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
}
afterEach(() => {
  stopRoute()
  Object.assign(globalThis, { matchMedia: realMedia })
})
// The page's store tells its readers on the next frame.
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => setTimeout(run, 0) })

const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })

/** The window's two places a layer draws in: the side and the main place; `narrow`, where the side
 *  does not fit beside it, the main place alone. */
function Window({ narrow }: { readonly narrow: boolean }) {
  const top = useSideTop()
  return (
    <>
      {top === null ? <aside className="own-views">Sessions</aside> : null}
      {top === null || narrow ? null : <LayerSide layer={top} fold={() => undefined} />}
      <LayerMain layer={top} store={store} nav={narrow} />
    </>
  )
}

async function drawn() {
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  const draw = (narrow: boolean) =>
    act(async () =>
      root.render(
        <HostProvider value={store.host}>
          <SlotsProvider value={{}}>
            <Window narrow={narrow} />
          </SlotsProvider>
        </HostProvider>,
      ),
    )
  await draw(false)
  return { element, draw, done: () => act(async () => root.unmount()) }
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

test('a phone folded and unfolded moves the list and keeps the section’s page', async () => {
  const { element, draw, done } = await drawn()
  await act(async () => openSettings('usage'))
  const section = element.querySelector('.lx-layer-main .lx-settings-page')
  expect(section).not.toBeNull()
  expect(element.querySelector('.lx-layer-main .lx-settings-nav')).toBeNull()
  for (const narrow of [true, false]) {
    await draw(narrow)
    // The same page, so what is typed in it, open in it and read in it stays.
    expect(element.querySelector('.lx-layer-main .lx-settings-page')).toBe(section)
    expect(element.querySelector('.lx-layer-main .lx-settings-nav') !== null).toBe(narrow)
    expect(element.querySelectorAll('.lx-settings-nav').length).toBe(1)
  }
  await done()
})

test('Escape takes the layer off; a chat the window is told to show does too', async () => {
  const { element, done } = await drawn()
  await act(async () => openSettings('settings'))
  await act(async () => {
    page.dispatchEvent(new page.KeyboardEvent('keydown', { key: 'Escape' }))
  })
  expect(element.querySelector('.lx-layer-main')).toBeNull()
  await act(async () => openSettings('settings'))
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

test('on a phone a direct section jump returns straight to the chat on Back; from the list Back returns to the list', async () => {
  // A phone's width, and a tab whose Back the window's route reads.
  Object.assign(globalThis, { matchMedia: () => PHONE_MEDIA })
  const tab = standInTab()
  startRoute(tab.port, NO_PLACE)
  let over = false
  function Phone() {
    const top = useSideTop()
    over = useSectionOver()
    return <p className="top">{top ?? 'chat'}</p>
  }
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  await act(async () => root.render(<Phone />))
  await act(async () => openSettings('usage'))
  expect(element.querySelector('.top')?.textContent).toBe('settings')
  // Jumping straight to Plan Usage pushes one step so Back returns directly to the chat.
  expect(tab.addresses()).toEqual(['', '#/settings/usage'])
  expect(over).toBe(true)
  await act(async () => tab.arrive(-1))
  expect(over).toBe(false)
  expect(element.querySelector('.top')?.textContent).toBe('chat')
  // Opening Settings list first, then choosing a section, steps back to the list and then the chat.
  await act(async () => openSettings('settings'))
  expect(element.querySelector('.top')?.textContent).toBe('settings')
  expect(over).toBe(false)
  await act(async () => askSettings('computers'))
  expect(tab.addresses()).toEqual(['', '#/settings', '#/settings/computers'])
  expect(over).toBe(true)
  await act(async () => tab.arrive(-1))
  expect(over).toBe(false)
  expect(element.querySelector('.top')?.textContent).toBe('settings')
  await act(async () => tab.arrive(-1))
  expect(element.querySelector('.top')?.textContent).toBe('chat')
  await act(async () => root.unmount())
})

test('a machine’s page in Machines is a step at any width: Back goes to Machines', () => {
  const tab = standInTab()
  startRoute(tab.port, NO_PLACE)
  openSettings('machines')
  askMachine('m7')
  expect(tab.addresses()).toEqual(['', '#/settings/computers', '#/settings/computers/m7'])
})
