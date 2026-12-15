/**
 * A finger's drag crosses the page's places as a mouse's does: entering the new place before
 * leaving the old, each told the other, and nothing sent while it stays on one.
 */
import { expect, test } from 'bun:test'

import { crossing } from '../src/drag/touch-drag.ts'

const place = (name: string) => ({ name }) as unknown as Element

test('crossing from one place to another enters the new one, then leaves the old', () => {
  const folder = place('folder')
  const chat = place('chat')
  expect(crossing(folder, chat)).toEqual([
    { type: 'dragenter', target: chat, related: folder },
    { type: 'dragleave', target: folder, related: chat },
  ])
})

test('staying on one place sends nothing; coming from nowhere only enters', () => {
  const folder = place('folder')
  expect(crossing(folder, folder)).toEqual([])
  expect(crossing(null, folder)).toEqual([{ type: 'dragenter', target: folder, related: null }])
  expect(crossing(folder, null)).toEqual([{ type: 'dragleave', target: folder, related: null }])
})
