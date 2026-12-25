/**
 * The side opened over the panes where it does not fit beside them (a phone unfolded, a file
 * beside its chat) is what the system's Back shuts, as a sheet is: the host is told of it as it
 * comes and goes, and the Escape Back sends shuts the side alone, not Settings under it. A dialog
 * the side asks stands over it and shuts first.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { Dialog } from '../src/controls/dialog.tsx'
import { backNow, watchBack } from '../src/lib/back-steps.ts'
import type { SidePlace } from '../src/workspace/side-frame.tsx'
import { SideFrame } from '../src/workspace/side-frame.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
})

/** The key Back sends, on the page. */
const escape = () =>
  act(async () => {
    const key = { key: 'Escape', bubbles: true, cancelable: true }
    document.body.dispatchEvent(new page.KeyboardEvent('keydown', key) as unknown as Event)
  })

test('Back shuts the side over the panes, and nothing under it', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  let shut = 0
  let told = 0
  const stop = watchBack(() => (told += 1))
  const draw = (place: SidePlace) =>
    act(async () =>
      root?.render(
        <SideFrame
          place={place}
          width={null}
          resize={{ most: 480, set: () => undefined }}
          close={() => (shut += 1)}
          put={() => undefined}
        >
          Sessions
        </SideFrame>,
      ),
    )
  await draw('hidden')
  expect(backNow(true).kind).toBe('history')
  const before = told
  await draw('over')
  expect(backNow(true).kind).toBe('layer')
  expect(told).toBeGreaterThan(before)

  // What stands on the window's ground hears the key last, and leaves one already taken.
  const taken: boolean[] = []
  const under = (event: Event) => taken.push(event.defaultPrevented)
  window.addEventListener('keydown', under)
  await escape()
  window.removeEventListener('keydown', under)
  expect([shut, taken]).toEqual([1, [true]])

  await draw('beside')
  expect(backNow(true).kind).toBe('history')
  stop()
})

test('Back shuts a dialog over the side first, then the side', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const shut: string[] = []
  const draw = (asks: boolean) =>
    act(async () =>
      root?.render(
        <>
          <SideFrame
            place="over"
            width={null}
            resize={{ most: 480, set: () => undefined }}
            close={() => shut.push('side')}
            put={() => undefined}
          >
            Sessions
          </SideFrame>
          {asks ? (
            <Dialog
              open
              tone="danger"
              icon="trash"
              title="Delete this session?"
              detail="It goes from this computer."
              yes="Delete"
              onYes={() => undefined}
              onClose={() => shut.push('dialog')}
            />
          ) : null}
        </>,
      ),
    )
  await draw(false)
  await draw(true)
  await escape()
  expect(shut).toEqual(['dialog'])
  await draw(false)
  await escape()
  expect(shut).toEqual(['dialog', 'side'])
})
