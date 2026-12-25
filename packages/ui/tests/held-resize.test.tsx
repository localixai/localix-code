/**
 * A terminal is told its size once an edge is let go, not at every step of the drag: while a
 * splitter is held its pane follows the pointer and nothing measures; letting go measures once;
 * a splitter taken away while held lets go too. A drag leaves the keyboard where it was.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { Splitter } from '../src/controls/splitter.tsx'
import { onResizeReleased, resizeHeld } from '../src/lib/held-resize.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

const pointer = (type: string, x: number) =>
  new page.PointerEvent(type, { bubbles: true, button: 0, clientX: x, pointerId: 1 })

test('held, nothing is told; let go, the size is told once', async () => {
  const sizes: number[] = []
  let measured = 0
  const stop = onResizeReleased(() => (measured += 1))
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <Splitter
        label="Pane width"
        value={300}
        min={190}
        max={600}
        reset={300}
        grows="right"
        set={(width) => sizes.push(width)}
      />,
    ),
  )
  const edge = host.querySelector('[role="separator"]') as unknown as HTMLElement
  await act(async () => void edge.dispatchEvent(pointer('pointerdown', 100) as never))
  expect(resizeHeld()).toBe(true)
  await act(async () => void edge.dispatchEvent(pointer('pointermove', 140) as never))
  await act(async () => void edge.dispatchEvent(pointer('pointermove', 180) as never))
  expect(measured).toBe(0)
  await act(async () => void edge.dispatchEvent(pointer('pointerup', 180) as never))
  expect([resizeHeld(), measured, sizes]).toEqual([false, 1, [340, 380]])
  await act(async () => void edge.dispatchEvent(pointer('pointerdown', 100) as never))
  await act(async () => root.unmount())
  expect([resizeHeld(), measured]).toEqual([false, 2])
  stop()
})

test('a drag gives the keyboard back to what had it; a press alone leaves it with the edge', async () => {
  const field = page.document.createElement('textarea')
  const host = page.document.createElement('div')
  page.document.body.append(field, host)
  const root = createRoot(host as unknown as HTMLElement)
  const width = { value: 300, min: 190, max: 600, reset: 300 }
  await act(async () =>
    root.render(<Splitter label="Pane width" {...width} grows="right" set={() => undefined} />),
  )
  const edge = host.querySelector('[role="separator"]')
  const send = (type: string, x: number) =>
    act(async () => void edge?.dispatchEvent(pointer(type, x) as never))
  field.focus()
  await send('pointerdown', 100)
  expect(page.document.activeElement === edge).toBe(true)
  await send('pointermove', 140)
  await send('pointerup', 140)
  expect(page.document.activeElement === field).toBe(true)
  await send('pointerdown', 140)
  await send('pointerup', 140)
  expect(page.document.activeElement === edge).toBe(true)
  await act(async () => root.unmount())
})
