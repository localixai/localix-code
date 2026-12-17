/**
 * The phone drawer's pages of places (`places-page.tsx` and `machines-over.tsx`): Switch Computer
 * pushes forward to Computers, and picking another online computer closes places and the drawer
 * before calling `pickServer`.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { createPageStore } from '../src/page/store.ts'
import { CloseDrawer } from '../src/workspace/crumbs-face.ts'
import { PlacesPage } from '../src/workspace/places-page.tsx'
import { placesAt, putPlacesOver } from '../src/workspace/places-over.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

test('switches to another online computer from PlacesPage -> Computers, closing the drawer cleanly', async () => {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const picked: string[] = []
  let drawerClosed = 0
  putPlacesOver(true)

  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => {
    root.render(
      <CloseDrawer.Provider
        value={() => {
          drawerClosed += 1
        }}
      >
        <PlacesPage
          servers={[
            { id: 'm1', name: 'RSARYEV', detail: 'rsaryev.local' },
            { id: 'm2', name: "okak's MacBook Pro", detail: 'okak.local' },
          ]}
          server="m1"
          pickServer={(id) => picked.push(id)}
          work={{ store, folder: '/Users/me/inpay-workspace', openProject: () => undefined }}
        />
      </CloseDrawer.Provider>,
    )
  })

  const switchRow = [...node.querySelectorAll<HTMLButtonElement>('.lx-places-row')].find((el) =>
    el.textContent?.includes('Switch Computer'),
  )
  expect(switchRow).toBeDefined()
  await act(async () => {
    switchRow?.click()
  })
  expect(placesAt()).toBe('machines')

  const target = [...node.querySelectorAll<HTMLButtonElement>('.lx-places-row')].find((el) =>
    el.textContent?.includes("okak's MacBook Pro"),
  )
  expect(target).toBeDefined()

  await act(async () => {
    target?.click()
  })

  expect(picked).toEqual(['m2'])
  expect(drawerClosed).toBe(1)
  expect(placesAt()).toBeNull()

  await act(async () => root.unmount())
  node.remove()
})
