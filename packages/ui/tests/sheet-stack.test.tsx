/**
 * Pages one under another in the ui's sheet (`sheet-stack.tsx`): a row on the first page opens
 * the next over it, named in a head with Back, and the page under is out of reach while it
 * stands. Back and Escape take it away one step at a time, the page under as it was left and the
 * focus back on the row that opened it; only then does Escape shut the sheet. A page with a step
 * of its own (a computer's page and its Log) names that step in the head, and Back and Escape
 * take the step before the page.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { MotionGlobalConfig } from 'motion/react'
import { act, useLayoutEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { Drawer } from '../src/controls/drawer.tsx'
import { SheetStack, useSheetStack } from '../src/controls/sheet-stack.tsx'
import { usePanelHead } from '../src/home/panel-head.tsx'

let window: Window
let root: Root

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true
  window = new Window()
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    KeyboardEvent: window.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const host = window.document.createElement('div') as unknown as HTMLElement
  window.document.body.append(host as never)
  root = createRoot(host)
})

/** What a finger's sheet took of the page, given back once the sheet is gone (`drawStepped`). */
let giveBack: (() => void) | null = null

afterEach(async () => {
  await act(async () => root.unmount())
  giveBack?.()
  giveBack = null
  await window.happyDOM.close()
  MotionGlobalConfig.skipAnimations = false
})

/** The first page: a count of its own (what a page keeps: a field's words, a chosen tab), and a
 *  row that opens the next page, whose own row opens a third. */
function First() {
  const stack = useSheetStack()
  const [count, setCount] = useState(0)
  const deeper = () => stack?.push({ title: 'Third', body: <p className="third">third</p> })
  return (
    <div>
      <button type="button" className="more" onClick={() => setCount(count + 1)}>
        {count}
      </button>
      <button
        type="button"
        className="open"
        onClick={() =>
          stack?.push({
            title: 'Folders',
            body: (
              <button type="button" className="deeper" onClick={deeper}>
                Deeper
              </button>
            ),
          })
        }
      >
        Open Folder
      </button>
    </div>
  )
}

const $ = (selector: string) => window.document.querySelector(selector) as HTMLElement | null
const pages = () =>
  [...window.document.querySelectorAll('.lx-sheet-stack-page')] as unknown as HTMLElement[]
const escape = () =>
  act(async () => {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
  })
const press = (node: HTMLElement | null) => act(async () => node?.click())

async function draw() {
  const shut = { count: 0 }
  await act(async () =>
    root.render(
      <Drawer open close={() => (shut.count += 1)} title="Projects">
        <SheetStack>
          <First />
        </SheetStack>
      </Drawer>,
    ),
  )
  return shut
}

test('a page opens over the first with Back in its head; the first is out of reach', async () => {
  await draw()
  await press($('.open'))
  expect(pages()).toHaveLength(2)
  const top = pages()[1]
  expect(top?.getAttribute('aria-label')).toBe('Folders')
  expect(top?.querySelector('.lx-sheet-name')?.textContent).toBe('Folders')
  expect(top?.querySelector('button[aria-label="Back"]')).toBeTruthy()
  // A page inside a sheet has no Close: the sheet's own gestures shut it.
  expect(top?.querySelector('button[aria-label="Close"]')).toBeNull()
  expect(pages()[0]?.hasAttribute('inert')).toBe(true)
  expect(window.document.activeElement).toBe(top as never)
})

test('Back takes it away; the first page is as it was and the focus on the row that opened it', async () => {
  await draw()
  await press($('.more'))
  await press($('.more'))
  $('.open')?.focus()
  await press($('.open'))
  await press(pages()[1]?.querySelector('button[aria-label="Back"]') as HTMLElement)
  expect(pages()).toHaveLength(1)
  expect(pages()[0]?.hasAttribute('inert')).toBe(false)
  expect($('.more')?.textContent).toBe('2')
  expect(window.document.activeElement).toBe($('.open') as never)
})

test('Escape takes one page away at a time, and shuts the sheet only from the first', async () => {
  const shut = await draw()
  await press($('.open'))
  await press($('.deeper'))
  expect(pages()).toHaveLength(3)
  expect(pages()[1]?.hasAttribute('inert')).toBe(true)
  await escape()
  expect(pages()).toHaveLength(2)
  expect(shut.count).toBe(0)
  await escape()
  expect(pages()).toHaveLength(1)
  expect(shut.count).toBe(0)
  await escape()
  expect(shut.count).toBe(1)
})

/** A page with a step of its own, claimed in the head as a computer's Log is. */
function Stepped() {
  const claim = usePanelHead()
  const [deep, setDeep] = useState(true)
  useLayoutEffect(() => {
    claim?.(deep ? [{ title: 'Log', back: () => setDeep(false) }] : [])
  }, [claim, deep])
  return <p className="stepped">{deep ? 'log' : 'page'}</p>
}

function OpensStepped() {
  const stack = useSheetStack()
  return (
    <button
      type="button"
      className="open"
      onClick={() => stack?.push({ title: 'Mac', body: <Stepped /> })}
    >
      Mac
    </button>
  )
}

/** The sheet with the page that has a step, drawn as a mouse's sheet or a finger's. */
async function drawStepped(finger: boolean) {
  const shut = { count: 0 }
  const previous = globalThis.matchMedia
  const kept = {
    Event: globalThis.Event,
    CustomEvent: globalThis.CustomEvent,
    getComputedStyle: globalThis.getComputedStyle,
  }
  if (finger) {
    Object.assign(globalThis, {
      Event: window.Event,
      CustomEvent: window.CustomEvent,
      getComputedStyle: window.getComputedStyle.bind(window),
    })
    globalThis.matchMedia = ((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof matchMedia
  }
  await act(async () =>
    root.render(
      <Drawer open close={() => (shut.count += 1)} title="Projects">
        <SheetStack>
          <OpensStepped />
        </SheetStack>
      </Drawer>,
    ),
  )
  // What the finger's sheet needed of the page is given back after it unmounts, so no later test
  // file sees it.
  giveBack = () => {
    globalThis.matchMedia = previous
    Object.assign(globalThis, kept)
  }
  return shut
}

for (const finger of [false, true]) {
  test(`a page’s own step is named in the head and taken first (${finger ? 'finger' : 'mouse'})`, async () => {
    const shut = await drawStepped(finger)
    await press($('.open'))
    const name = () => pages()[1]?.querySelector('.lx-sheet-name')?.textContent
    expect(name()).toBe('Log')
    // The phone's Back reaches a sheet as Escape on what has the focus (`tauri-back.ts`): the
    // step goes, the page stays.
    await act(async () => {
      const at = window.document.activeElement ?? window.document.body
      at.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    })
    expect(pages()).toHaveLength(2)
    expect(name()).toBe('Mac')
    expect($('.stepped')?.textContent).toBe('page')
    await press(pages()[1]?.querySelector('button[aria-label="Back"]') as HTMLElement)
    expect(pages()).toHaveLength(1)
    expect(shut.count).toBe(0)
  })
}
