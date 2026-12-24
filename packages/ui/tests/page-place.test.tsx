/**
 * Where a page's native view is laid (TERM-136, `web/page-place.ts`): the slot's place told to the
 * platform, null while something of the ui stands over it. The sheet a page opens in on a phone
 * holds the slot and is no layer over it; a menu over the slot is. The place is told again when a
 * motion of the ui (the sheet rising) ends, which no resize announces.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { act, useRef } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { usePagePlace } from '../src/web/page-place.ts'
import type { PagePlace, WebPages } from '../src/web/web-pages.ts'
import { openPage } from './support/page.ts'

const window = openPage()
afterAll(() => window.close())
// The frames asked for, drawn when the test says (`frame`).
let frames: ((at: number) => void)[] = []
Object.assign(globalThis, {
  requestAnimationFrame: (run: (at: number) => void) => frames.push(run),
  cancelAnimationFrame: () => undefined,
})
/** Draws the frames asked for. */
const frame = () => {
  const now = frames
  frames = []
  for (const run of now) run(0)
}

let told: (PagePlace | null)[] = []
let revisions: number[] = []
const pages: WebPages = {
  open: () => undefined,
  close: () => undefined,
  place: (_id, place, revision) => {
    told.push(place)
    revisions.push(revision)
  },
  go: () => undefined,
  follow: () => () => undefined,
  find: () => Promise.resolve({ at: 0, total: 0 }),
  size: () => undefined,
  pick: () => Promise.resolve(null),
  marks: () => undefined,
  unpick: () => undefined,
  live: () => [],
}

/** The window resized: heard where the hook listens, on the global scope. */
const resize = () => {
  globalThis.dispatchEvent(new Event('resize'))
  frame()
}

/** Gives `element` a box, as a browser's layout would. */
function box(
  element: Element,
  [x, y, width, height]: readonly [number, number, number, number],
): void {
  const rect = { left: x, top: y, right: x + width, bottom: y + height, x, y, width, height }
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ ...rect, toJSON: () => rect }),
  })
}

function Slot() {
  const slot = useRef<HTMLDivElement | null>(null)
  usePagePlace(pages, 'p', slot, true)
  return <div ref={slot} data-slot="" />
}

/** A page's slot inside a sheet, as a phone opens it; the sheet over the whole screen. */
function mount(): {
  readonly sheet: HTMLElement
  readonly slot: Element
  readonly root: Root
} {
  const sheet = document.createElement('section')
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-modal', 'true')
  document.body.append(sheet)
  box(sheet, [0, 0, 400, 800])
  const root = createRoot(sheet)
  act(() => root.render(<Slot />))
  act(frame)
  const slot = sheet.querySelector('[data-slot]')
  if (slot === null) throw new Error('no slot')
  return { sheet, slot, root }
}

beforeEach(() => {
  told = []
  revisions = []
  document.body.replaceChildren()
})

describe("a page's place", () => {
  test('a sheet that holds the slot is no layer over it', () => {
    const { slot } = mount()
    box(slot, [0, 100, 400, 700])
    act(resize)
    expect(told.at(-1)).toEqual({
      x: 0,
      y: 100,
      width: 400,
      height: 700,
    })
  })

  test('a sheet the page’s own rose over hides nothing, one that rises over it does', async () => {
    const sheetOver = () => {
      const other = document.createElement('section')
      other.setAttribute('role', 'dialog')
      other.setAttribute('aria-modal', 'true')
      box(other, [0, 500, 400, 300])
      document.body.append(other)
    }
    sheetOver()
    const { slot } = mount()
    box(slot, [0, 100, 400, 700])
    act(resize)
    expect(told.at(-1)).toMatchObject({ x: 0, y: 100 })
    act(sheetOver)
    act(resize)
    expect(told.at(-1)).toBeNull()
  })

  test('a menu over the slot hides the page', async () => {
    const { slot } = mount()
    box(slot, [0, 100, 400, 700])
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    box(menu, [10, 120, 200, 100])
    act(() => {
      document.body.append(menu)
    })
    await act(async () => {
      await Promise.resolve()
      frame()
    })
    expect(told.at(-1)).toBeNull()
  })

  test('the place is told again when a motion of the ui ends', () => {
    const { sheet, slot } = mount()
    box(slot, [0, 400, 400, 700])
    act(resize)
    box(slot, [0, 100, 400, 700])
    act(() => {
      sheet.dispatchEvent(new window.Event('transitionend', { bubbles: true }) as unknown as Event)
      frame()
    })
    expect(told.at(-1)).toMatchObject({ x: 0, y: 100 })
  })
})

describe('a page that can be cut', () => {
  test('it stays round a menu, takes no press, and is dim under a dialog', async () => {
    const own = pages.over
    Object.assign(pages, { over: { stands: () => () => undefined } })
    try {
      const { slot } = mount()
      box(slot, [0, 100, 400, 700])
      const put = async (role: string, at: readonly [number, number, number, number]) => {
        const layer = document.createElement('div')
        layer.setAttribute('role', role)
        if (role === 'dialog') layer.setAttribute('aria-modal', 'true')
        box(layer, at)
        act(() => document.body.append(layer))
        await act(async () => {
          await Promise.resolve()
          frame()
        })
        return layer
      }
      const menu = await put('menu', [10, 120, 200, 100])
      const cut = { x: 10, y: 120, width: 200, height: 100, radius: 0 }
      expect(told.at(-1)).toMatchObject({ y: 100, cuts: [cut], still: true, dim: false })
      menu.remove()
      await put('dialog', [50, 300, 300, 200])
      expect(told.at(-1)).toMatchObject({ cuts: [{ y: 300 }], still: true, dim: true })
    } finally {
      Object.assign(pages, { over: own })
    }
  })
})

describe('a page and its tab', () => {
  test('a page handed from the phone’s sheet to its tab is placed anew, and not hidden after', () => {
    const { slot, root } = mount()
    box(slot, [0, 100, 400, 700])
    act(resize)
    const tab = mount()
    box(tab.slot, [60, 150, 690, 600])
    act(resize)
    act(() => root.unmount())
    expect(told.at(-1)).toMatchObject({ x: 60, y: 150 })
    act(() => tab.root.unmount())
    expect(told.at(-1)).toBeNull()
    // One count for both slots and for the hiding: whatever comes late is told apart.
    expect(revisions).toEqual(revisions.toSorted((one, two) => one - two))
    expect(new Set(revisions).size).toBe(revisions.length)
  })

  test('a tab behind another keeps its room and its page is not shown there', async () => {
    const { sheet, slot } = mount()
    box(slot, [0, 100, 400, 700])
    act(resize)
    expect(told.at(-1)).not.toBeNull()
    await act(async () => {
      ;(slot as HTMLElement).style.visibility = 'hidden'
      sheet.inert = true
      await Promise.resolve()
      frame()
    })
    expect(told.at(-1)).toBeNull()
  })
})

describe('what a motion of the ui moves', () => {
  test("an unrelated element's transition does not measure the slot again", () => {
    const { slot } = mount()
    box(slot, [0, 400, 400, 700])
    act(resize)
    const before = told.length
    const elsewhere = document.createElement('div')
    document.body.append(elsewhere)
    let measured = 0
    const measure = slot.getBoundingClientRect.bind(slot)
    Object.defineProperty(slot, 'getBoundingClientRect', {
      configurable: true,
      value: () => {
        measured += 1
        return measure()
      },
    })
    act(() => {
      elsewhere.dispatchEvent(
        new window.Event('transitionend', { bubbles: true }) as unknown as Event,
      )
      elsewhere.dispatchEvent(
        new window.Event('animationend', { bubbles: true }) as unknown as Event,
      )
      frame()
    })
    expect(measured).toBe(0)
    expect(told.length).toBe(before)
  })
})

describe('a column that glides', () => {
  test('the page stands where the column goes, not where it is drawn on the way', () => {
    const { sheet, slot } = mount()
    // Drawn 484 points to the right of its place: the side beside it was just shut.
    box(slot, [562, 190, 1707, 1290])
    sheet.style.transform = 'matrix(1, 0, 0, 1, 484, 0)'
    Object.assign(sheet, { getAnimations: () => [{ id: 'lx-glide' }] })
    Object.assign(globalThis, {
      DOMMatrixReadOnly: class {
        m41 = 484
        m42 = 0
      },
    })
    act(resize)
    expect(told.at(-1)).toEqual({ x: 78, y: 190, width: 1707, height: 1290 })
  })
})
