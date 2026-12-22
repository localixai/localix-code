/**
 * What the workspace keeps in the browser's store while an edge that sizes its panes is held: a
 * change is seen at once and written once, as the edge is let go, with all that changed meanwhile;
 * with none held each change is written at once.
 */
import { afterEach, expect, test } from 'bun:test'

import { holdResize, releaseResize, resizeHeld } from '../src/lib/held-resize.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { opened } from '../src/workspace/docs.ts'
import { createLayoutStore } from '../src/workspace/layout-store.ts'

afterEach(() => {
  while (resizeHeld()) releaseResize()
})

/** The browser's store, each write in it; it refuses them while `full`. */
function shelf() {
  const writes: string[] = []
  const state = { full: false }
  return {
    writes,
    state,
    getItem: () => null,
    setItem: (_key: string, value: string) => {
      if (state.full) throw new Error('full')
      writes.push(value)
    },
  }
}

test('a width dragged is written once, as the last edge held is let go', () => {
  const kept = shelf()
  const layout = createLayoutStore(kept, 'k')
  const seen: number[] = []
  layout.subscribe(() => seen.push(layout.get().side ?? 0))
  holdResize()
  holdResize()
  layout.change({ side: 300 })
  layout.change({ side: 320 })
  releaseResize()
  expect(seen).toEqual([300, 320])
  expect(kept.writes).toEqual([])
  releaseResize()
  expect(kept.writes).toEqual(['{"side":320}'])
  // An edge held and let go with nothing changed writes nothing.
  holdResize()
  releaseResize()
  expect(kept.writes.length).toBe(1)
  layout.change({ side: 340 })
  expect(kept.writes.length).toBe(2)
})

test('the documents opened while an edge is held are written as it is let go', () => {
  const kept = shelf()
  const warned: string[] = []
  const docs = createDocsStore(kept, 'k', (text) => void warned.push(text))
  const written = () => kept.writes.map((each) => Object.keys(JSON.parse(each)))
  holdResize()
  docs.change('s1', (now) => opened(now, { kind: 'file', path: 'a.ts' }))
  docs.change('s2', (now) => opened(now, { kind: 'file', path: 'b.ts' }))
  expect(docs.every().length).toBe(2)
  expect(written()).toEqual([])
  releaseResize()
  expect(written()).toEqual([['s1', 's2']])
  // The store has what is told before anyone hears of it.
  let atTelling = 0
  docs.subscribe(() => (atTelling = kept.writes.length))
  docs.remove('s1')
  expect(atTelling).toBe(2)
  expect(written().at(-1)).toEqual(['s2'])
  kept.state.full = true
  docs.change('s3', (now) => opened(now, { kind: 'file', path: 'c.ts' }))
  docs.remove('s3')
  expect(warned.length).toBe(1)
})
