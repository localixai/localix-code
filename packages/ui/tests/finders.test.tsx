/**
 * The window's find goes to what finds where the keys are: a place says so while it is drawn,
 * the one holding the keys is found, none where nothing that finds holds them.
 */
import { createPageStore } from '../src/page/store.ts'
import { afterAll, expect, test } from 'bun:test'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'

import type { Finder } from '../src/lib/finders.ts'
import { finderInUse, useFinder } from '../src/lib/finders.ts'
import { ChatFindRow } from '../src/session/chat-find-row.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
// The chat's row looks for its matches again once a frame, as the conversation grows.
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (frame: ReturnType<typeof setTimeout>) => clearTimeout(frame),
})
afterAll(async () => {
  await page.happyDOM.close()
})

function Place({ finder }: { readonly finder: Finder }) {
  const node = useRef<HTMLDivElement>(null)
  useFinder(node, finder)
  return (
    <div ref={node}>
      <textarea id="inside" />
    </div>
  )
}

test('the place holding the keys finds; none outside it', async () => {
  const opened: string[] = []
  const host = page.document.createElement('div')
  page.document.body.append(host, page.document.createElement('input'))
  const root = createRoot(host as unknown as HTMLElement)
  await act(async () => {
    root.render(<Place finder={{ open: () => opened.push('open'), step: () => undefined }} />)
  })
  ;(page.document.getElementById('inside') as unknown as HTMLElement).focus()
  finderInUse()?.open()
  expect(opened).toEqual(['open'])
  ;(page.document.querySelector('input') as unknown as HTMLElement).focus()
  expect(finderInUse()).toBeNull()
  await act(async () => root.unmount())
})

const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })

function Chat() {
  const stack = useRef<HTMLDivElement>(null)
  return (
    <div ref={stack}>
      <ChatFindRow chat={stack} search={() => undefined} store={store} />
      <div className="lx-scroller">
        <div className="lx-log">
          <p>one cart</p>
        </div>
      </div>
      <textarea id="composer" />
    </div>
  )
}

test('the chat’s find opens over it while the keys are in its composer', async () => {
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  await act(async () => root.render(<Chat />))
  ;(page.document.getElementById('composer') as unknown as HTMLElement).focus()
  await act(async () => finderInUse()?.open())
  expect(host.querySelector('[role="search"]')?.getAttribute('aria-label')).toBe('Find in the chat')
  await act(async () => root.unmount())
})
