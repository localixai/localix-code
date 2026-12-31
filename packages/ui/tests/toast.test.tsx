/**
 * Toast UI (`toaster.tsx`, `swipe.ts`, `store.ts`): top-center docking on phones and compact
 * touch viewports, the window's top corner elsewhere, swipe dismissal up or sideways, an optional
 * second line and a glance of what it is about, and action button semantics.
 */
import { afterAll, beforeEach, expect, jest, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { dismissToast, showToast, toastNow } from '../src/toast/store.ts'
import { Toasts } from '../src/toast/toaster.tsx'
import { openPage } from './support/page.ts'

MotionGlobalConfig.skipAnimations = true
const page = openPage()
const prevMatchMedia = globalThis.matchMedia

const noop = () => undefined

function setMatchedQueries(matched: ReadonlySet<string>) {
  globalThis.matchMedia = (query: string) => ({
    matches: matched.has(query),
    media: query,
    addEventListener: noop,
    removeEventListener: noop,
    addListener: noop,
    removeListener: noop,
    dispatchEvent: () => false,
    onchange: null,
  })
}

afterAll(async () => {
  globalThis.matchMedia = prevMatchMedia
  await page.happyDOM.close()
})

beforeEach(() => {
  setMatchedQueries(new Set())
  const current = toastNow()
  if (current) dismissToast(current.id)
})

async function mountToasts() {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(<Toasts />)
  })
  return async () => {
    await act(async () => root.unmount())
    host.remove()
  }
}

function pointerEvent(type: string, x: number, y: number): Event {
  return new page.PointerEvent(type, {
    bubbles: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
  }) as unknown as Event
}

function drag(node: Element, from: { x: number; y: number }, to: { x: number; y: number }) {
  node.dispatchEvent(pointerEvent('pointerdown', from.x, from.y))
  node.dispatchEvent(pointerEvent('pointermove', to.x, to.y))
  node.dispatchEvent(pointerEvent('pointerup', to.x, to.y))
}

test('showToast takes an action, a second line, or both', () => {
  showToast('Saved a.apk', 'done', { action: { label: 'Open', run: noop } })
  expect(toastNow()?.text).toBe('Saved a.apk')
  expect(toastNow()?.detail).toBeUndefined()
  expect(toastNow()?.action?.label).toBe('Open')

  showToast('Saved b.apk', 'done', { detail: 'Downloads · 12 KB' })
  expect(toastNow()).toMatchObject({
    text: 'Saved b.apk',
    detail: 'Downloads · 12 KB',
  })
  expect(toastNow()?.action).toBeUndefined()

  showToast('Saved c.apk', 'done', {
    detail: 'Downloads/Localix Code · 13 KB',
    action: { label: 'Open', run: noop },
  })
  expect(toastNow()).toMatchObject({
    text: 'Saved c.apk',
    detail: 'Downloads/Localix Code · 13 KB',
  })
  expect(toastNow()?.action?.label).toBe('Open')
})

test('renders title, optional detail line, and action button cleanly inside .lx-toast-body', async () => {
  const unmount = await mountToasts()
  let ran = 0
  await act(async () => {
    showToast('Saved app.apk', 'done', {
      detail: 'Downloads/Localix Code · 13 KB',
      action: {
        label: 'Open',
        run: () => {
          ran += 1
        },
      },
    })
  })
  const toaster = document.body.querySelector('[data-toaster]')
  expect(toaster?.getAttribute('data-place')).toBe('corner')
  const body = document.body.querySelector('.lx-toast-body')
  expect(body?.hasAttribute('data-has-detail')).toBe(true)
  expect(body?.querySelector('.lx-toast-text')?.textContent).toBe('Saved app.apk')
  expect(body?.querySelector('.lx-toast-detail')?.textContent).toBe(
    'Downloads/Localix Code · 13 KB',
  )

  const action = document.body.querySelector<HTMLButtonElement>('.lx-toast-action')
  expect(action?.textContent).toBe('Open')
  await act(async () => action?.click())
  expect(ran).toBe(1)
  expect(toastNow()).toBeNull()
  await unmount()
})

const passes = (ms: number) => act(async () => void jest.advanceTimersByTime(ms))

test('one that is scrolled is read, and has all of its time again from the last of it', async () => {
  const unmount = await mountToasts()
  jest.useFakeTimers()
  try {
    await act(async () => {
      showToast('The device did not stop', 'calm', { detail: 'It said a good deal. '.repeat(40) })
    })
    const card = document.body.querySelector('.lx-toast')
    const words = document.body.querySelector('.lx-toast-body')
    const scroll = new page.Event('scroll') as never
    const scrolls = () => act(async () => void words?.dispatchEvent(scroll))
    // The browser takes the finger for the scroll, and tells the page that it has left.
    await act(async () => {
      card?.dispatchEvent(new page.PointerEvent('pointerover', { bubbles: true }) as never)
      card?.dispatchEvent(new page.PointerEvent('pointerout', { bubbles: true }) as never)
    })
    await scrolls()
    await passes(5_000)
    await scrolls()
    await passes(5_000)
    expect(toastNow()?.text).toBe('The device did not stop')
    // Nobody is at it any more: it goes as any other.
    await passes(2_000)
    expect(toastNow()).toBeNull()
  } finally {
    jest.useRealTimers()
  }
  await unmount()
})

test('docks at top on phones and dismisses on swipe up or sideways, ignoring swipe down', async () => {
  setMatchedQueries(new Set(['(max-width: 39.99rem)']))
  const unmount = await mountToasts()
  await act(async () => {
    showToast('Copied')
  })
  const toaster = document.body.querySelector('[data-toaster]')
  expect(toaster?.getAttribute('data-place')).toBe('top')
  const swipe = document.body.querySelector('[data-slot="toast-swipe"]')
  expect(swipe).not.toBeNull()

  // Swiping down into the page must NOT dismiss a top-docked toast.
  await act(async () => {
    if (swipe) drag(swipe, { x: 100, y: 40 }, { x: 100, y: 140 })
  })
  expect(toastNow()?.text).toBe('Copied')

  // Swiping up past the threshold dismisses it.
  await act(async () => {
    if (swipe) drag(swipe, { x: 100, y: 100 }, { x: 100, y: 20 })
  })
  expect(toastNow()).toBeNull()

  // Swiping sideways also dismisses it.
  await act(async () => {
    showToast('Saved')
  })
  const next = document.body.querySelector('[data-slot="toast-swipe"]')
  await act(async () => {
    if (next) drag(next, { x: 100, y: 40 }, { x: 190, y: 40 })
  })
  expect(toastNow()).toBeNull()
  await unmount()
})

test('docks at top on compact touch devices and in the corner on desktop, thrown up from both', async () => {
  setMatchedQueries(new Set(['(pointer: coarse) and (max-width: 63.99rem)']))
  const unmountTouch = await mountToasts()
  expect(document.body.querySelector('[data-toaster]')?.getAttribute('data-place')).toBe('top')
  await unmountTouch()

  setMatchedQueries(new Set())
  const unmountDesktop = await mountToasts()
  await act(async () => {
    showToast('Done')
  })
  expect(document.body.querySelector('[data-toaster]')?.getAttribute('data-place')).toBe('corner')
  const swipe = document.body.querySelector('[data-slot="toast-swipe"]')
  await act(async () => {
    if (swipe) drag(swipe, { x: 100, y: 40 }, { x: 100, y: 140 })
  })
  expect(toastNow()?.text).toBe('Done')
  await act(async () => {
    if (swipe) drag(swipe, { x: 100, y: 100 }, { x: 100, y: 10 })
  })
  expect(toastNow()).toBeNull()
  await unmountDesktop()
})
