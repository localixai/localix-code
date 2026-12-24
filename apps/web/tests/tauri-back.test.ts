/**
 * Android's Back, one press: what is open over the page shuts first, else the page steps back,
 * else the app goes behind the others.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import type { BackAct } from '@localix-code/ui'

import { holdsBack, onBack, onTold, toldOf } from '../src/host/platform/tauri-back.ts'

// A moment of the gesture also makes the open layer follow it, which reads the document: here
// one with no layer open, so only the press is seen. The global is put back at the file's end,
// since the files run around this one keep pages of their own there.
const kept = Object.getOwnPropertyDescriptor(globalThis, 'document')
beforeAll(() => {
  Object.defineProperty(globalThis, 'document', {
    value: { querySelectorAll: () => [], querySelector: () => null },
    configurable: true,
    writable: true,
  })
})
afterAll(() => {
  if (kept) Object.defineProperty(globalThis, 'document', kept)
  else Reflect.deleteProperty(globalThis, 'document')
})

/** What one press does where the ui says `act`. */
const press = (act: (did: string[]) => BackAct) => {
  const did: string[] = []
  onBack({ ...deps(did), act: () => act(did) }, true)
  return did
}

/** Gives the page an account of its own history; none, as an old web view. */
const own = (canGoBack?: boolean) =>
  Object.defineProperty(globalThis, 'navigation', {
    value: canGoBack === undefined ? undefined : { canGoBack },
    configurable: true,
  })

describe('one press', () => {
  test('does the one thing the ui names, and only that', () => {
    expect(press((did) => ({ kind: 'inside', run: () => did.push('page') }))).toEqual(['page'])
    expect(press(() => ({ kind: 'layer' }))).toEqual(['close'])
    expect(press((did) => ({ kind: 'list', run: () => did.push('list') }))).toEqual(['list'])
    expect(press(() => ({ kind: 'history' }))).toEqual(['history'])
    expect(press(() => ({ kind: 'leave' }))).toEqual(['behind'])
  })

  test('the page’s own history is believed over the web view’s', () => {
    own(true)
    expect(holdsBack(false)).toBe(true)
    own()
    expect(holdsBack(true)).toBe(true)
    Reflect.deleteProperty(globalThis, 'navigation')
  })
})

const deps = (did: string[]) => ({
  act: (): BackAct => ({ kind: 'layer' }),
  shut: () => did.push('close'),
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
