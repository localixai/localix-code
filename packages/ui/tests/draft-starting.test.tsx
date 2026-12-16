/**
 * A new chat while its machine's localixd is still starting: the composer's place is drawn as the
 * window's first frame drew it (the composer's skeleton), so the composer that follows takes that
 * place and the foot never stands empty between the window's skeleton and the chat
 * (`docs/ui.md`, Waiting: structure first).
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'
import type { ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { DraftScreen } from '../src/home/draft-screen.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

/** What a case drew, taken down after it: a root left up is flushed by the next file's `act`,
 *  in a page that is gone by then. */
const roots: Root[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
})

/** A host that answers every call with nothing. */
function quiet(): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) =>
      key === 'readDraft'
        ? () => ({ text: '', parts: [] })
        : key === 'listen'
          ? () => () => undefined
          : idle(),
  }) as UiHost
}

async function drawn(state: ViewState): Promise<HTMLElement> {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  roots.push(root)
  await act(async () =>
    root.render(
      <HostProvider value={quiet()}>
        <SlotsProvider value={{}}>
          <DraftScreen state={state} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return node
}

test('localixd starting: the composer’s place stands as a skeleton, not empty', async () => {
  expect(EMPTY_STATE.connection.phase).toBe('starting')
  const node = await drawn(EMPTY_STATE)
  expect(node.querySelector('[aria-label="Starting localixd"]')).not.toBeNull()
  expect(node.querySelector('.lx-draft .lx-skeleton-composer .lx-skeleton')).not.toBeNull()
})
