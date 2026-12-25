/**
 * One head on a phone: a page gone into on the window's ground hands its Back to the window's top
 * line and draws none of its own; with no window round it (a phone's start), or on a wide screen,
 * it draws its own. The system's Back takes the same step in each.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { StartScreen } from '../src/first-run/start-screen.tsx'
import { useGroundLine } from '../src/home/ground-page.tsx'
import { backNow } from '../src/lib/back-steps.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

// The other files' screens ask the same page: its answer is put back after each test.
const asked = globalThis.matchMedia

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  Object.assign(globalThis, { matchMedia: asked })
  delete document.documentElement.dataset['look']
  document.body.innerHTML = ''
})

function Line() {
  const ground = useGroundLine()
  return ground === null ? <i>drawer</i> : <button onClick={ground.back}>line</button>
}

/** A step drawn in a window or alone, on a screen `phone` wide or not; `went` counts its Backs. */
async function drawn(on: { readonly phone: boolean; readonly window: boolean }) {
  const went: string[] = []
  document.documentElement.dataset['look'] = 'window'
  Object.assign(globalThis, {
    matchMedia: () => ({
      matches: on.phone,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  })
  const step = (
    <StartScreen at="one" order={1} head={{ back: () => went.push('back') }} title="A Step" />
  )
  const machines = { list: [], current: 'a', pick: () => undefined }
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () => {
    root = createRoot(node)
    root.render(
      <>
        <Line />
        <SlotsProvider value={on.window ? { machines } : {}}>{step}</SlotsProvider>
      </>,
    )
  })
  return { node, went, own: () => node.querySelector<HTMLElement>('[aria-label="Back"]') }
}

const line = (node: HTMLElement) => node.querySelector<HTMLElement>('button:not([aria-label])')

test('in a phone’s window the top line has the Back, and the page none of its own', async () => {
  const { node, went, own } = await drawn({ phone: true, window: true })
  expect(own()).toBeNull()
  await act(async () => line(node)?.click())
  expect(went).toEqual(['back'])
  await act(async () => root?.render(<Line />))
  expect(line(node)).toBeNull()
})

test('with no window round it, and on a wide screen, the page has its own', async () => {
  for (const on of [
    { phone: true, window: false },
    { phone: false, window: true },
  ]) {
    const { node, went, own } = await drawn(on)
    expect(line(node)).toBeNull()
    await act(async () => own()?.click())
    expect(went).toEqual(['back'])
    await act(async () => root?.unmount())
  }
})

test('the system’s Back takes the same step', async () => {
  const { went } = await drawn({ phone: true, window: true })
  const now = backNow(false)
  if ('run' in now) now.run()
  expect(went).toEqual(['back'])
})
