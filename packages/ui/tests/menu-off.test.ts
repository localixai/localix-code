/**
 * A menu bar greys what does nothing now: an item with no act here, and one whose act says it would
 * do nothing (Zoom Pane over a pane alone, Find with nothing that finds holding the keys); every
 * other item stays able. Who follows it hears a change as the workspace draws and as the keys move,
 * and nothing where nothing changed.
 */
import { afterAll, expect, test } from 'bun:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { followMenuOff, menuOff, offOf, useMenuOff } from '../src/workspace/menu-off.ts'
import { WORKSPACE_KEYS } from '../src/workspace/key-table.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

test('an item with no act, or whose act would do nothing, is greyed; the rest are not', () => {
  const all = Object.fromEntries(WORKSPACE_KEYS.map((key) => [key.id, () => undefined]))
  const { 'open-folder': _, ...acts } = all
  const off = offOf(acts, {
    zoom: () => false,
    'split-right': () => true,
    'find-text': () => false,
  })
  expect(off).toEqual(['open-folder', 'zoom', 'find-text'])
})

test('who follows hears a change as the window draws and as the keys move, once each', async () => {
  const heard: boolean[] = []
  const stop = followMenuOff(() => void heard.push(menuOff().includes('zoom')))
  let able = true
  const acts = { zoom: () => undefined }
  function Window() {
    useMenuOff(acts, { zoom: () => able })
    return null
  }
  const root = createRoot(document.createElement('div'))
  const draw = () => act(async () => root.render(createElement(Window)))
  await draw()
  expect(heard).toEqual([false])
  await draw()
  expect(heard).toEqual([false])
  able = false
  await draw()
  expect(heard).toEqual([false, true])
  able = true
  document.dispatchEvent(new page.Event('focusin') as unknown as Event)
  document.dispatchEvent(new page.Event('focusout') as unknown as Event)
  expect(heard).toEqual([false, true, false])
  await act(async () => root.unmount())
  stop()
})
