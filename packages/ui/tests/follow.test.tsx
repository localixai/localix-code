/**
 * A chat opened again starts at its end and stays there while its history comes in, batch after
 * batch. The scroll event of the move to the end can arrive after the next batch has made the
 * content taller; that is not the person scrolling up, so it must not let go of the end (the chat
 * used to open somewhere above its last message). Only a move up lets go. Given another width (a
 * phone folded), a chat read in its middle keeps the reader's row at the top. What the person sends brings
 * it back to its end.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'

import type { Follow } from '../src/session/use-follow.ts'
import { stay, useFollow } from '../src/session/use-follow.ts'

const page = new Window()

/** The resize observers made, so a test can say that what they watch changed size. */
const observers: (() => void)[] = []

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    ResizeObserver: class {
      constructor(callback: () => void) {
        observers.push(callback)
      }
      observe() {}
      disconnect() {}
    },
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** A scroller whose sizes the test sets, as a browser's layout would give them. */
function sized(node: HTMLElement, sizes: { height: number; view: number; width: number }) {
  let top = 0
  Object.defineProperty(node, 'clientWidth', { get: () => sizes.width, configurable: true })
  Object.defineProperty(node, 'scrollHeight', { get: () => sizes.height, configurable: true })
  Object.defineProperty(node, 'clientHeight', { get: () => sizes.view, configurable: true })
  Object.defineProperty(node, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      top = Math.max(0, Math.min(value, sizes.height - sizes.view))
    },
    configurable: true,
  })
}

const ROWS = 10

/** A row of the chat, one of `ROWS` as tall as each other. */
function Row({ at, sizes, view }: { at: number; sizes: { height: number }; view: () => Element }) {
  const box = () => {
    const height = sizes.height / ROWS
    const top = at * height - view().scrollTop
    return { top, height, bottom: top + height }
  }
  const placed = (node: HTMLElement | null) => {
    if (node) Object.assign(node, { getBoundingClientRect: box })
  }
  return <div ref={placed} data-row-id={`r${at}`} />
}

/** Each test's chat is one never opened before: a chat's place is kept by its id. */
let opened = 0

async function mount(start?: string, view = 400) {
  const sizes = { height: 1000, view, width: 700 }
  const chat = `chat-${(opened += 1)}`
  let follow: Follow | null = null
  let scroller: HTMLElement | null = null
  const now = { start, sent: undefined as string | undefined }
  function Probe() {
    const outer = useRef<HTMLDivElement>(null)
    const inner = useRef<HTMLDivElement>(null)
    follow = useFollow(outer, inner, chat, { firstId: 'first', ...now })
    return (
      <div
        ref={(node) => {
          if (node && node !== scroller) {
            sized(node, sizes)
            scroller = node
          }
          outer.current = node
        }}
      >
        <div ref={inner}>
          {Array.from({ length: ROWS }, (_, at) => (
            <Row key={at} at={at} sizes={sizes} view={() => scroller as HTMLElement} />
          ))}
        </div>
      </div>
    )
  }
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  await act(async () => root.render(<Probe />))
  const grow = async (height: number) => {
    sizes.height = height
    await act(async () => observers.forEach((seen) => seen()))
  }
  return {
    sizes,
    node: () => scroller as HTMLElement,
    follow: () => follow as unknown as Follow,
    grow,
    scrolled: async () => act(async () => follow?.onScroll()),
    /** Another answer begins, at that row. */
    begins: async (row: string) => {
      now.start = row
      await act(async () => root.render(<Probe />))
    },
    /** A message of the person's own is shown at the end. */
    sends: async (key: string) => {
      now.sent = key
      sizes.height += 100
      await act(async () => root.render(<Probe />))
    },
  }
}

test('a late scroll event after a batch of history keeps the chat at its end', async () => {
  const chat = await mount()
  expect(chat.node().scrollTop).toBe(600)
  // The next batch lands before the scroll event of the move to the end is handled.
  chat.sizes.height = 4000
  await chat.scrolled()
  await chat.grow(4000)
  expect(chat.node().scrollTop).toBe(3600)
  expect(chat.follow().away).toBe(false)
})

test('a move up lets go of the end, and the chat stays where the person reads', async () => {
  const chat = await mount()
  chat.node().scrollTop = 100
  await chat.scrolled()
  await chat.grow(2000)
  expect(chat.node().scrollTop).toBe(100)
  expect(chat.follow().away).toBe(true)
})

for (const start of [undefined, 'r8'])
  test(`a question taller than the field it takes the place of leaves ${start === undefined ? 'the chat at its end' : 'an answer at its beginning'}`, async () => {
    const chat = await mount(start)
    await chat.scrolled()
    expect(chat.node().scrollTop).toBe(600)
    // The field is gone before the question is there: the view is taller for a moment, and the browser brings the chat down to fit.
    chat.sizes.view = 455
    chat.node().scrollTop += 0
    chat.sizes.view = 340
    // The event of that is heard before the new size is.
    await chat.scrolled()
    await chat.grow(1000)
    expect(chat.node().scrollTop).toBe(660)
    // The person still lets go of it by a move of their own, in one step and right after.
    chat.node().scrollTop = 300
    await chat.scrolled()
    await chat.grow(1200)
    expect(chat.node().scrollTop).toBe(300)
  })

test('the person who scrolls up as that question comes is not brought back to the end', async () => {
  const chat = await mount()
  await chat.scrolled()
  chat.sizes.view = 300
  chat.node().dispatchEvent(new page.WheelEvent('wheel', { deltaY: -120 }) as unknown as Event)
  chat.node().scrollTop = 480
  await chat.scrolled()
  await chat.grow(1000)
  expect(chat.node().scrollTop).toBe(480)
})

test('a message sent from above brings the chat to its end, which is followed again', async () => {
  const chat = await mount()
  chat.node().scrollTop = 100
  await chat.scrolled()
  expect(chat.follow().away).toBe(true)
  await chat.sends('m1')
  expect(chat.node().scrollTop).toBe(700)
  expect(chat.follow().away).toBe(false)
  await chat.grow(2000)
  expect(chat.node().scrollTop).toBe(1600)
  // Read above again, it stays there: that message has brought it already.
  chat.node().scrollTop = 300
  await chat.scrolled()
  await chat.sends('m1')
  expect(chat.node().scrollTop).toBe(300)
})

test('a chat given another width keeps the row read at the top, at the same share of it', async () => {
  const chat = await mount()
  // The third row, half read.
  chat.node().scrollTop = 250
  await chat.scrolled()
  Object.assign(chat.sizes, { width: 350, height: 2000 })
  // The scroll the browser tells between two layouts is no move of the person's.
  await chat.scrolled()
  await chat.grow(2000)
  expect(chat.node().scrollTop).toBe(500)
  await chat.scrolled()
  Object.assign(chat.sizes, { width: 700 })
  await chat.grow(1000)
  expect(chat.node().scrollTop).toBe(250)
})

test('a place the chat is brought to is kept, its content grown in the same moment', async () => {
  const chat = await mount()
  await chat.scrolled()
  // Find draws the older rows and scrolls to its match before the page tells of either.
  chat.sizes.height = 4000
  chat.node().scrollTop = 100
  await act(async () => stay(chat.node()))
  await chat.scrolled()
  await chat.grow(4100)
  expect(chat.node().scrollTop).toBe(100)
  expect(chat.follow().away).toBe(true)
})

test('brought to a place at its end, the chat follows on', async () => {
  const chat = await mount()
  await act(async () => stay(chat.node()))
  await chat.grow(2000)
  expect(chat.node().scrollTop).toBe(1600)
  expect(chat.follow().away).toBe(false)
})

test('Tab to a link above lets go of the end, the content grown in the same moment', async () => {
  const chat = await mount()
  await chat.scrolled()
  // The browser brings the link into view as it gives it the focus, and a batch lands with it.
  chat.sizes.height = 1100
  chat.node().scrollTop = 100
  chat.node().dispatchEvent(new page.Event('focusin', { bubbles: true }) as never)
  await chat.scrolled()
  await act(async () => new Promise<void>((drawn) => requestAnimationFrame(() => drawn())))
  await chat.grow(1100)
  expect(chat.node().scrollTop).toBe(100)
})

test('a press on a control of the growing chat, which moves nothing, keeps its end', async () => {
  const chat = await mount()
  await chat.scrolled()
  chat.sizes.height = 1100
  chat.node().dispatchEvent(new page.Event('focusin', { bubbles: true }) as never)
  await act(async () => new Promise<void>((drawn) => requestAnimationFrame(() => drawn())))
  await chat.grow(1100)
  expect(chat.node().scrollTop).toBe(700)
})

test('an answer is read from its beginning while the rest of it comes, the talk before it above', async () => {
  const chat = await mount('r5')
  // A line of what was said before is seen over it.
  expect(chat.node().scrollTop).toBe(460)
  await chat.scrolled()
  await chat.grow(2000)
  // Every row is twice as tall now: the answer still begins at the top.
  expect(chat.node().scrollTop).toBe(960)
  expect(chat.follow().away).toBe(false)
})

test('an answer that fits is seen whole, with what was said before it over it', async () => {
  const chat = await mount('r8')
  expect(chat.node().scrollTop).toBe(600)
})

test('the person who scrolls up from an answer stays where they read, and one who goes to its end follows it', async () => {
  const up = await mount('r5')
  await up.scrolled()
  up.node().scrollTop = 200
  await up.scrolled()
  await up.grow(1500)
  expect(up.node().scrollTop).toBe(200)
  const down = await mount('r2')
  await down.scrolled()
  down.node().scrollTop = 600
  await down.scrolled()
  await down.grow(1500)
  expect(down.node().scrollTop).toBe(1100)
})

test('another answer is read from its own beginning, wherever the last one was left', async () => {
  const chat = await mount('r2')
  await chat.scrolled()
  chat.node().scrollTop = 100
  await chat.scrolled()
  await chat.begins('r5')
  expect(chat.node().scrollTop).toBe(460)
})
