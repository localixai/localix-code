/**
 * Android's Back, one press: what is open over the page shuts first, else the page steps back,
 * else the app goes behind the others.
 */
import { describe, expect, test } from 'bun:test'

import { onBack, onTold, toldOf } from '../src/host/platform/tauri-back.ts'

/** What one press does, by whether something was open and the page has history. */
const press = (closes: boolean, canGoBack: boolean) => {
  const did: string[] = []
  onBack(
    {
      closeTop: () => (did.push('close'), closes),
      historyBack: () => did.push('history'),
      toBack: () => did.push('behind'),
    },
    canGoBack,
  )
  return did
}

describe('one press', () => {
  test('shuts what is open first, and only that', () => {
    expect(press(true, true)).toEqual(['close'])
  })

  test('else steps back, else puts the app behind', () => {
    expect(press(false, true)).toEqual(['close', 'history'])
    expect(press(false, false)).toEqual(['close', 'behind'])
  })
})

const deps = (did: string[]) => ({
  closeTop: () => (did.push('close'), true),
  historyBack: () => did.push('history'),
  toBack: () => did.push('behind'),
})

describe('the gesture as the window tells it', () => {
  test('each moment reads; one the window could not have sent does not', () => {
    expect(toldOf({ phase: 'progress', progress: 0.4, canGoBack: false })).toEqual({
      phase: 'progress',
      progress: 0.4,
      canGoBack: false,
    })
    expect(toldOf({ phase: 'commit' })).toEqual({ phase: 'commit', progress: 0, canGoBack: false })
    expect(toldOf({ phase: 'swipe', progress: 1 })).toBeNull()
    expect(toldOf('commit')).toBeNull()
  })

  test('only the commit is a press of Back; the moments before it only follow', () => {
    const did: string[] = []
    for (const phase of ['start', 'progress', 'cancel'] as const)
      onTold({ phase, progress: 0.5, canGoBack: true }, deps(did))
    expect(did).toEqual([])
    onTold({ phase: 'commit', progress: 1, canGoBack: true }, deps(did))
    expect(did).toEqual(['close'])
  })
})
