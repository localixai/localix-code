/**
 * A question asked over a touch sheet (Remove, Rename): Escape, which the phone's Back is to the
 * page, answers the question alone, and the next one shuts the sheet. The phone is told of each as
 * it opens and shuts, so Back is the page's while one is up, though the page has no history.
 */
import { afterAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { Dialog } from '../src/controls/dialog.tsx'
import { TouchSheet } from '../src/controls/touch-sheet.tsx'
import { backLeaves, watchBack } from '../src/lib/back-steps.ts'
import { openPage } from './support/page.ts'

const page = openPage()
/** What the sheet's library asks of the page beyond what `openPage` gives, put back at the end: the
 *  files of one run share these. */
const OWN = {
  Event: page.Event,
  CustomEvent: page.CustomEvent,
  KeyboardEvent: page.KeyboardEvent,
  NodeFilter: page.NodeFilter,
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
}
const before = Object.entries(Object.getOwnPropertyDescriptors(globalThis)).filter(
  ([name]) => name in OWN,
)
Object.assign(globalThis, OWN)
const still = MotionGlobalConfig.skipAnimations ?? false
MotionGlobalConfig.skipAnimations = true
afterAll(() => {
  MotionGlobalConfig.skipAnimations = still
  for (const name of Object.keys(OWN)) Reflect.deleteProperty(globalThis, name)
  Object.defineProperties(globalThis, Object.fromEntries(before))
  void page.happyDOM.close()
})

const shut: string[] = []

function Over() {
  const [asking, setAsking] = useState(true)
  return (
    <>
      <TouchSheet open close={() => shut.push('sheet')} title="Server" className="lx-drawer">
        <button type="button">Remove Server</button>
      </TouchSheet>
      <Dialog
        open={asking}
        tone="danger"
        icon="trash"
        title="Remove?"
        detail="It goes."
        yes="Remove"
        onYes={() => undefined}
        onClose={() => {
          shut.push('question')
          setAsking(false)
        }}
      />
    </>
  )
}

/** Presses Escape where the focus is, as the phone's Back does (`tauri-back.ts`). */
const escape = () =>
  act(async () => {
    const event = new page.KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    const at = page.document.activeElement ?? page.document.body
    at.dispatchEvent(event)
  })

test('Escape answers the question over a sheet, and the next one shuts the sheet', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(<Over />))
  await escape()
  expect(shut).toEqual(['question'])
  await escape()
  expect(shut).toEqual(['question', 'sheet'])
  await act(async () => root.unmount())
})

const sheet = (open: boolean) => (
  <TouchSheet open={open} close={() => undefined} title="Server" className="lx-drawer">
    <p>Its rows</p>
  </TouchSheet>
)

test('the phone is told that Back is the page’s while a sheet or a question is up', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  let told = 0
  const stop = watchBack(() => {
    told += 1
  })
  await act(async () => root.render(sheet(false)))
  const quiet = told
  await act(async () => root.render(sheet(true)))
  expect(told).toBeGreaterThan(quiet)
  const one = told
  await act(async () => root.render(<Over />))
  expect(told).toBeGreaterThan(one)
  expect(backLeaves(false)).toBe(false)
  await act(async () => root.unmount())
  stop()
})
