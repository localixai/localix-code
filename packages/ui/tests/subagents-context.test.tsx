/**
 * The subagents' context under a transcript: a streamed word changes the session's items and
 * nothing else, so what reads only the subagents (every row, for its card) is not drawn again for
 * it; what reads the items (the strip's current step) is.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, memo } from 'react'
import { createRoot } from 'react-dom/client'

import type { Item, SubagentView } from '@localix-code/contracts'
import {
  SubagentsProvider,
  useSubagentItems,
  useSubagents,
} from '../src/session/subagents/subagents-context.tsx'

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

const drawn = { row: 0, strip: 0 }
let seen: readonly Item[] = []

function Row() {
  useSubagents()
  drawn.row++
  return null
}

function Strip() {
  seen = useSubagentItems()
  drawn.strip++
  return null
}

// The rows are memoised as the transcript's are: only a context they read redraws them.
const Rows = memo(function Rows() {
  return <Row />
})

const NONE: readonly SubagentView[] = []
const word = (text: string) => ({ id: text, kind: 'text', text }) as unknown as Item

const tree = (items: readonly Item[]) => (
  <SubagentsProvider session="s1" all={NONE} items={items}>
    <Rows />
    <Strip />
  </SubagentsProvider>
)

describe('the subagents context', () => {
  test('a streamed word redraws what reads the items, not what reads only the subagents', () => {
    const root = createRoot(page.document.createElement('div') as unknown as HTMLElement)
    act(() => root.render(tree([word('a')])))
    const first = { ...drawn }
    const next = [word('a'), word('b')]
    act(() => root.render(tree(next)))
    expect(drawn.row).toBe(first.row)
    expect(drawn.strip).toBeGreaterThan(first.strip)
    expect(seen).toBe(next)
    act(() => root.unmount())
  })
})
