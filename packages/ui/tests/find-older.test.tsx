/**
 * Find with no match reads the chat's older pages, one at a time and only so many for a query, and
 * says "No results" (its default words) of the whole chat alone (`session/find-older.ts`).
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { createPageStore } from '../src/page/store.ts'
import { useFindOlder } from '../src/session/find-older.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

const id = sessionId('s1')
const reads: string[] = []
const store = createPageStore({
  post: (intent) => reads.push(intent.type),
  saved: null,
  save: () => undefined,
})
const history = (now: SessionView['history']) =>
  act(async () => {
    const open =
      id === null ? {} : { [id]: { id, items: [], history: now } as unknown as SessionView }
    store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: { ...EMPTY_STATE, open } }] })
  })

let words: string | undefined
function Row({ query, none }: { readonly query: string; readonly none: boolean }) {
  words = useFindOlder(store, 's1', { query, none })
  return null
}

test('older pages are read until a match, a few at most, and the words say what was searched', async () => {
  const root = createRoot(page.document.createElement('div') as unknown as HTMLElement)
  const find = (query: string, none: boolean) =>
    act(async () => root.render(<Row query={query} none={none} />))
  await history('more')
  await find('', true)
  expect(reads).toHaveLength(0)
  await find('heron', true)
  expect(reads).toEqual(['history.older'])
  expect(words).toBe('Not in newer messages')
  await history('loading')
  expect(words).toBe('Looking')
  await history('more')
  expect(reads).toHaveLength(2)
  await find('heron', false)
  await history('loading')
  await history('more')
  expect(reads).toHaveLength(2)
  await find('egret', true)
  for (let turn = 0; turn < 20; turn += 1) {
    await history('loading')
    await history('more')
  }
  expect(reads).toHaveLength(2 + 12)
  await history('complete')
  expect(words).toBeUndefined()
  await act(async () => root.unmount())
})
