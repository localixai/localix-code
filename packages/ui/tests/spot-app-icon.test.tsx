/**
 * The picture of an app in the window over other apps: another app in the same place has its own.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { AppIcon } from '../src/spot/app-icon.tsx'
import type { SpotApp } from '../src/spot/spot-port.ts'
import { openPage } from './support/page.ts'
import { shell } from './support/spot.ts'

const page = openPage()
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
})
afterAll(() => page.happyDOM.close())

test('another app that takes the place is shown by its own picture', async () => {
  const at = document.createElement('div')
  document.body.append(at)
  const drawn = createRoot(at)
  root = drawn
  let asked = 0
  const port = {
    ...shell().port,
    icon: ({ id }: SpotApp) => Promise.resolve(`data:image/png;base64,${id}-${(asked += 1)}`),
  }
  const shows = async (name: string) => {
    await act(async () => drawn.render(<AppIcon app={{ id: name, name }} port={port} />))
    return at.querySelector('img')?.getAttribute('src')
  }
  expect(await shows('TextEdit')).toBe('data:image/png;base64,TextEdit-1')
  expect(await shows('Calculator')).toBe('data:image/png;base64,Calculator-2')
  expect(await shows('TextEdit')).toBe('data:image/png;base64,TextEdit-1')
})
