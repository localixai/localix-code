/**
 * A new chat in a window with no folder: a session runs in a folder, so there is no model to offer
 * and nothing a first prompt could start. The new chat says so and opens a folder from its button,
 * where it used to show a composer with no model or mode.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, OptionalHostIntent } from '@localix-code/contracts'

import { AbilitiesProvider } from '../src/abilities.tsx'
import { NoFolder } from '../src/home/no-folder.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** A host that keeps what the page posts; every other member does nothing. */
function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

/** Draws the no-folder chat for a host that does `can`, keeping what it posts. */
async function draw(can: readonly OptionalHostIntent[], posted: Intent[]): Promise<HTMLElement> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const host = { intents: can, context: [], bindings: {}, dropHint: null, daemon: [] }
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={recording(posted)}>
        <AbilitiesProvider value={host}>
          <NoFolder />
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  return root as unknown as HTMLElement
}

test('with no folder open, the new chat asks for one and its button opens one', async () => {
  const posted: Intent[] = []
  const root = await draw(['folder.open'], posted)
  expect(root.textContent).toContain('Open a folder to start a chat')
  const button = root.querySelector('button')
  expect(button?.textContent).toBe('Open Folder…')
  await act(async () => {
    ;(button as unknown as HTMLButtonElement).click()
  })
  expect(posted).toEqual([{ type: 'folder.open' }])
})

test('a host that opens no folder says what is needed and draws no button for it', async () => {
  const posted: Intent[] = []
  const root = await draw([], posted)
  expect(root.textContent).toContain('Open a folder to start a chat')
  expect(root.querySelector('button')).toBeNull()
})
