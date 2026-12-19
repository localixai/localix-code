/**
 * The page's first frame before the account and the machine have answered: the window's own
 * frame (its bar, the side, the panes — with no bottom status bar), each part that waits a
 * skeleton, never a sentence. Where the window last stood is named in its bar; a window kept with
 * no project holds no chat.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { WindowSkeleton } from '../src/workspace/window-skeleton.tsx'
import type { KeptPlace } from '../src/workspace/window-skeleton.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

async function drawn(at: KeptPlace | null, side?: number): Promise<HTMLElement> {
  const node = document.createElement('div')
  document.body.append(node)
  const props = side === undefined ? { at } : { at, side }
  await act(async () => createRoot(node).render(<WindowSkeleton {...props} />))
  return node
}

test('nothing kept: the window’s frame with its parts waiting, and no words', async () => {
  const node = await drawn(null)
  const window = node.querySelector('.lx-window')
  expect(window?.getAttribute('aria-busy')).toBe('true')
  expect(node.querySelector('#bar')).not.toBeNull()
  expect(node.querySelector('.lx-work-side .lx-skeleton-rows')).not.toBeNull()
  expect(node.querySelector('.lx-work-foot')).toBeNull()
  expect(node.querySelector('.lx-skeleton-composer')).not.toBeNull()
  expect(node.textContent).toBe('')
})

test('kept: the bar names the machine and project, the side stands at its width', async () => {
  const node = await drawn({ machine: 'Studio', project: 'shop' }, 340)
  const names = [...node.querySelectorAll('.lx-bar-step-name')].map((each) => each.textContent)
  expect(names).toEqual(['Studio', 'shop'])
  expect(node.querySelector<HTMLElement>('.lx-skeleton-side')?.style.width).toBe('340px')
})

test('kept with no project: the bar says so, and the middle holds no chat', async () => {
  const node = await drawn({ machine: 'Studio', project: null })
  const names = [...node.querySelectorAll('.lx-bar-step-name')].map((each) => each.textContent)
  expect(names).toEqual(['Studio', 'No Project'])
  expect(node.querySelector('.lx-skeleton-composer')).toBeNull()
})
