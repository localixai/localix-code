/**
 * A finger over a terminal: a drag over a full-screen program's screen sends it arrows, up when
 * the finger goes down, a few at a time; and the key bar's keys go with what is held on the bar.
 */
import { afterAll, expect, test } from 'bun:test'
import type { ReactNode } from 'react'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'

import type { TerminalKey } from '@localix-code/contracts'

import { TerminalKeysBar } from '../src/terminals/terminal-keys-bar.tsx'
import { FONT } from '../src/terminals/terminal-pad.ts'
import { usePadTouch } from '../src/terminals/terminal-touch.ts'
import { NONE_HELD } from '../src/terminals/typed.ts'
import { openPage } from './support/page.ts'
import { press } from './support/press.ts'

const page = openPage()
const frame = globalThis.requestAnimationFrame
const waiting: FrameRequestCallback[] = []
globalThis.requestAnimationFrame = (run: FrameRequestCallback) => waiting.push(run)
/** The next frame of the page. */
const nextFrame = () => waiting.splice(0).forEach((run) => run(0))
afterAll(async () => {
  globalThis.requestAnimationFrame = frame
  await page.happyDOM.close()
})

const noop = () => undefined

async function draw(what: ReactNode) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(what))
  return { node, unmount: () => act(async () => root.unmount()) }
}

/** A key as its place and what is held with it. */
const said = (key: TerminalKey | undefined) =>
  key?.type === 'key' ? [key.code, key.mods.ctrl, key.mods.alt] : key

/** A full-screen program's screen, its rows 10px tall. */
function Pad({ type }: { readonly type: (keys: readonly TerminalKey[]) => void }) {
  const place = useRef<HTMLDivElement>(null)
  const latest = useRef({
    font: 10,
    alternate: true,
    scroll: noop,
    type,
    bounds: { back: 0, history: 0, rows: 24 },
  })
  usePadTouch({ place, tall: 1, bounds: FONT, setFont: noop, commitFont: noop, latest })
  return <div ref={place} className="pad" />
}

test('a drag sends a full-screen program arrows against the finger, ten at most', async () => {
  const sent: (readonly TerminalKey[])[] = []
  const { node, unmount } = await draw(<Pad type={(keys) => sent.push(keys)} />)
  const touch = (type: string, clientY: number) => {
    const event = new page.Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, { touches: [{ clientX: 0, clientY }] })
    node.querySelector('.pad')?.dispatchEvent(event as unknown as Event)
    nextFrame()
  }
  touch('touchstart', 100)
  touch('touchmove', 130)
  touch('touchmove', 110)
  touch('touchmove', 510)
  expect(sent.map((keys) => keys.length)).toEqual([3, 2, 10])
  expect(sent.map((keys) => said(keys[0]))).toEqual([
    ['ArrowUp', false, false],
    ['ArrowDown', false, false],
    ['ArrowUp', false, false],
  ])
  await unmount()
})

test('a key of the bar goes with what is held on it, which it then lets go', async () => {
  const sent: TerminalKey[] = []
  let released = 0
  const bar = (held: typeof NONE_HELD) => (
    <TerminalKeysBar
      type={(keys) => sent.push(...keys)}
      held={held}
      hold={noop}
      release={() => (released += 1)}
      copy={noop}
      paste={noop}
    />
  )
  const plain = await draw(bar(NONE_HELD))
  press(plain.node, 'Left')
  expect(released).toBe(0)
  const both = await draw(bar({ ctrl: true, alt: true }))
  press(both.node, 'Left')
  press(both.node, 'Slash')
  expect(released).toBe(2)
  expect(sent.map(said)).toEqual([
    ['ArrowLeft', false, false],
    ['ArrowLeft', true, true],
    ['Slash', true, true],
  ])
  await plain.unmount()
  await both.unmount()
})
