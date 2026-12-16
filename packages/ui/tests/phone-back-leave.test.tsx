/**
 * Leaving the page from a layer on a phone (picking another machine in the drawer loads the
 * page anew): the layer shuts, which gives its history step back, and a step back under way
 * stops any load begun before it. So what leaves the page waits for that step (`afterBack`):
 * it runs once the history has settled, and at once where there is no step to give back.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act, useState } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { afterBack, usePhoneBack } from '../src/workspace/phone-back.ts'
import { openPage } from './support/page.ts'

const page = openPage()
/** The history the tests found, put back at the end: the other files' tests read it too. */
const real = globalThis.history
/** What a case drew, taken down after it: a root left up is flushed by the next file's `act`. */
const roots: Root[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
})
afterAll(async () => {
  Object.assign(globalThis, { history: real })
  await page.happyDOM.close()
})

/** A history that records what is asked of it and goes back only when the test says so. */
function standIn() {
  const asked: string[] = []
  const history = {
    state: null as unknown,
    pushState(state: unknown) {
      asked.push('push')
      history.state = state
    },
    go(by: number) {
      asked.push(`go ${by}`)
    },
  }
  Object.assign(globalThis, { history })
  /** The step back arrives: the entry under it becomes the current one. */
  const arrive = (state: unknown) => {
    history.state = state
    act(() => {
      dispatchEvent(new Event('popstate'))
    })
  }
  return { asked, arrive }
}

let shut: () => void = () => undefined

function Drawer() {
  const [open, setOpen] = useState(true)
  shut = () => setOpen(false)
  usePhoneBack(true, [{ open, close: () => setOpen(false) }])
  return null
}

test('what leaves the page from a layer runs only once the layer’s step back has arrived', async () => {
  const { asked, arrive } = standIn()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(<Drawer />))
  expect(asked).toEqual(['push'])
  const left: string[] = []
  act(() => {
    shut()
    afterBack(() => left.push('loaded another machine'))
  })
  // The step back is asked for, and the load has not begun: it would be stopped by the step.
  expect(asked).toEqual(['push', 'go -1'])
  expect(left).toEqual([])
  arrive(null)
  expect(left).toEqual(['loaded another machine'])
})

test('with no step to give back it runs at once', () => {
  standIn()
  const left: string[] = []
  afterBack(() => left.push('now'))
  expect(left).toEqual(['now'])
})
