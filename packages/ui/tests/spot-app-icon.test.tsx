/**
 * The picture of an app in the window over other apps: another app in the same place has its own.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { AppIcon } from '../src/spot/app-icon.tsx'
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
  const port = {
    ...shell().port,
    icon: (desk: number) => Promise.resolve(`data:image/png;base64,${desk}`),
  }
  const shows = async (name: string, desk: number) => {
    await act(async () =>
      drawn.render(<AppIcon app={{ id: name, name }} desk={desk} port={port} />),
    )
    return at.querySelector('img')?.getAttribute('src')
  }
  expect(await shows('TextEdit', 1)).toBe('data:image/png;base64,1')
  expect(await shows('Calculator', 2)).toBe('data:image/png;base64,2')
  expect(await shows('TextEdit', 3)).toBe('data:image/png;base64,1')
})
