/**
 * A long chat keeps only its newest rows in the page, so typing in its composer costs the same as
 * in a short one; reading up shows the next older step, and another chat opens with the window
 * again.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { RowWindow } from '../src/session/row-window.ts'
import { ROW_STEP, ROW_WINDOW, useRowWindow } from '../src/session/row-window.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})

afterAll(async () => {
  await page.happyDOM.close()
})

const rowsOf = (n: number) => Array.from({ length: n }, (_, i) => `row-${i}`)

test('a long chat draws its newest rows, grows upward, and starts again for another chat', async () => {
  const empty: RowWindow<string> = { rows: [], hidden: 0, grow: () => undefined }
  const seen = { now: empty }
  function Probe(props: { readonly rows: readonly string[]; readonly session: string }) {
    seen.now = useRowWindow(props.rows, props.session)
    return null
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const long = rowsOf(500)
  await act(async () => root.render(<Probe rows={long} session="a" />))
  expect(seen.now.rows).toHaveLength(ROW_WINDOW)
  expect(seen.now.rows.at(-1)).toBe('row-499')
  expect(seen.now.hidden).toBe(500 - ROW_WINDOW)

  await act(async () => seen.now.grow())
  expect(seen.now.rows).toHaveLength(ROW_WINDOW + ROW_STEP)
  expect(seen.now.rows.at(-1)).toBe('row-499')

  await act(async () => root.render(<Probe rows={rowsOf(500)} session="b" />))
  expect(seen.now.rows).toHaveLength(ROW_WINDOW)

  const short = rowsOf(10)
  await act(async () => root.render(<Probe rows={short} session="c" />))
  expect(seen.now.rows).toBe(short)
  expect(seen.now.hidden).toBe(0)
  await act(async () => root.unmount())
})
