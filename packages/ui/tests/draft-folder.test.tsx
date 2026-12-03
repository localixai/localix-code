/**
 * The new chat's folder reaches the core: a page tells it where it drafts, so the options shown
 * are that folder's, once per change of folder.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'

import { useDraftFolder } from '../src/home/use-draft-folder.ts'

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

test('a page drafting in a folder names it once, and again only when it changes', async () => {
  const sent: Intent[] = []
  const post = (intent: Intent) => void sent.push(intent)
  function Draft({ cwd }: { readonly cwd: string | null }) {
    useDraftFolder(post, cwd)
    return null
  }
  const root = createRoot(page.document.createElement('div') as unknown as Element)
  await act(async () => root.render(<Draft cwd="/p" />))
  await act(async () => root.render(<Draft cwd="/p" />))
  await act(async () => root.render(<Draft cwd={null} />))
  await act(async () => root.render(<Draft cwd="/q" />))
  expect(sent).toEqual([
    { type: 'draft.folder', cwd: '/p' },
    { type: 'draft.folder', cwd: '/q' },
  ])
  await act(async () => root.unmount())
})
