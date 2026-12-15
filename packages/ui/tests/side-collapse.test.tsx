/**
 * The side's edge in one hold, as the person pulls it: past its least width by more than PAST it
 * puts the side away (keeping the width it had, so it comes back at it), and pulled back PAST from
 * there it shows the side again at its least, then follows the pointer; nothing is held after the
 * hold ends. From the shut rail's edge the same hold pulls the side out. A part that may not be
 * put away only stops at its least.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { holdEdge, PAST } from '../src/controls/edge-hold.ts'
import { Splitter } from '../src/controls/splitter.tsx'
import { resizeHeld } from '../src/lib/held-resize.ts'
import { SIDE_MIN } from '../src/workspace/panes.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

const pointer = (type: string, x: number) =>
  new page.PointerEvent(type, { bubbles: true, button: 0, clientX: x, pointerId: 1 })

/** What the side was told: each width, and each time it was put away or shown. */
function told() {
  const sizes: number[] = []
  const puts: boolean[] = []
  return {
    sizes,
    puts,
    set: (width: number) => sizes.push(width),
    put: (away: boolean) => puts.push(away),
  }
}

async function edge(side: ReturnType<typeof told>, mayGo: boolean) {
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <Splitter
        label="Sidebar width"
        value={300}
        min={SIDE_MIN}
        max={480}
        reset={300}
        grows="right"
        set={side.set}
        {...(mayGo ? { away: side.put } : {})}
      />,
    ),
  )
  const node = host.querySelector('[role="separator"]') as unknown as HTMLElement
  return { node, done: () => act(async () => root.unmount()) }
}

/** A pointer event where the pointer is now: on the edge while it stands, else on the page. */
const at = (node: HTMLElement | null, type: string, x: number) =>
  act(async () => {
    const target =
      node?.isConnected === true ? node : (page.document.body as unknown as HTMLElement)
    target.dispatchEvent(pointer(type, x) as never)
  })

test('pulled past its least the side goes, and pulled back in the same hold it comes', async () => {
  const side = told()
  const { node, done } = await edge(side, true)
  await at(node, 'pointerdown', 300)
  await at(node, 'pointermove', SIDE_MIN - PAST)
  expect([side.puts, side.sizes.at(-1)]).toEqual([[], SIDE_MIN])
  await at(node, 'pointermove', SIDE_MIN - PAST - 1)
  // Gone at the width it had, and the panes glide into its place: nothing is held now.
  expect([side.puts, side.sizes.at(-1), resizeHeld()]).toEqual([[true], 300, false])
  await done()
  // The edge went with the side; the hold did not. Short of PAST back, nothing comes.
  await at(null, 'pointermove', SIDE_MIN - 10)
  expect(side.puts).toEqual([true])
  await at(null, 'pointermove', SIDE_MIN)
  expect([side.puts, side.sizes.at(-1)]).toEqual([[true, false], SIDE_MIN])
  await at(null, 'pointermove', 360)
  expect(side.sizes.at(-1)).toBe(360)
  await at(null, 'pointerup', 360)
  expect(resizeHeld()).toBe(false)
  // Let go, the hold is over: a move after it does nothing.
  await at(null, 'pointermove', 200)
  expect([side.puts, side.sizes.at(-1)]).toEqual([[true, false], 360])
})

test('from the shut rail the same hold pulls the side out, then it follows', async () => {
  const side = told()
  holdEdge(
    { at: 48, width: 48, min: SIDE_MIN, max: 480, grows: 'right', set: side.set },
    { put: side.put, now: true },
  )
  await at(null, 'pointermove', 48 + PAST)
  expect([side.puts, side.sizes]).toEqual([[], []])
  await at(null, 'pointermove', 48 + PAST + 1)
  expect([side.puts, side.sizes.at(-1)]).toEqual([[false], SIDE_MIN])
  // Out, it stays out while the pointer goes on outwards, still short of the side's least.
  await at(null, 'pointermove', 48 + PAST + 20)
  expect(side.puts).toEqual([false])
  // Back PAST from where it came, it goes again; and out again, it comes.
  await at(null, 'pointermove', 48)
  expect(side.puts).toEqual([false, true])
  // Gone again, it keeps the width it came out at, never the rail's.
  expect(side.sizes.every((width) => width >= SIDE_MIN)).toBe(true)
  await at(null, 'pointermove', 48 + PAST + 1)
  expect(side.puts).toEqual([false, true, false])
  await at(null, 'pointermove', 400)
  await at(null, 'pointerup', 400)
  expect([side.sizes.at(-1), resizeHeld()]).toEqual([400, false])
})

test('an edge with no way to put its part away only stops at the least', async () => {
  const side = told()
  const { node, done } = await edge(side, false)
  await at(node, 'pointerdown', 300)
  await at(node, 'pointermove', 0)
  await at(node, 'pointerup', 0)
  expect([side.sizes.at(-1), side.puts, resizeHeld()]).toEqual([SIDE_MIN, [], false])
  await done()
})
