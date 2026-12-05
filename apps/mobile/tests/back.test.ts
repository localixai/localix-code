/**
 * Android's Back key, as a person presses it: it closes the newest open sheet first, one at a
 * time; with no sheet open it steps back in the page's history if there is any, and otherwise
 * puts the app behind the others, never closing it (the phone's own server keeps running).
 */
import { expect, test } from 'bun:test'

import { onBack } from '../src/back.ts'

function deps(sheets: number, canGoBack = false) {
  const done: string[] = []
  let open = sheets
  return {
    done,
    deps: {
      closeTop: () => (open > 0 ? (done.push(`close ${open--}`), true) : false),
      historyBack: () => void done.push('history'),
      toBack: () => void done.push('to back'),
    },
    canGoBack,
  }
}

test('Back closes the newest sheet, one at a time', () => {
  const { done, deps: d } = deps(2)
  onBack(d, false)
  onBack(d, false)
  expect(done).toEqual(['close 2', 'close 1'])
})

test('with no sheet, Back steps back in the page when it can', () => {
  const { done, deps: d } = deps(0)
  onBack(d, true)
  expect(done).toEqual(['history'])
})

test('with nothing to close or step back to, the app goes behind the others', () => {
  const { done, deps: d } = deps(0)
  onBack(d, false)
  expect(done).toEqual(['to back'])
})
