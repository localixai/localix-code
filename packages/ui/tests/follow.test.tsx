/**
 * A chat opened again starts at its end and stays there while its history comes in, batch after
 * batch. The scroll event of the move to the end can arrive after the next batch has made the
 * content taller; that is not the person scrolling up, so it must not let go of the end (the chat
 * used to open somewhere above its last message). Only a move up lets go.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'

import type { Follow } from '../src/session/use-follow.ts'
import { useFollow } from '../src/session/use-follow.ts'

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
function sized(node: HTMLElement, sizes: { height: number; view: number }) {
  let top = 0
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

async function mount() {
  const sizes = { height: 1000, view: 400 }
  let follow: Follow | null = null
  let scroller: HTMLElement | null = null
  function Probe() {
    const outer = useRef<HTMLDivElement>(null)
    const inner = useRef<HTMLDivElement>(null)
    follow = useFollow(outer, inner, 'chat', 'first')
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
        <div ref={inner} />
      </div>
    )
  }
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  await act(async () => {
    createRoot(element as unknown as Element).render(<Probe />)
  })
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
