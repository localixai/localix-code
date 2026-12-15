/**
 * A chat put away comes back whenever the window is told to show a chat: a session picked in the
 * list, ⌘P or the Event Center is a navigation of its own, so the session already in the route,
 * picked again after its chat was closed, opens it again in front, no second press needed.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Route } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'

import type { Front } from '../src/workspace/front.ts'
import { useFront } from '../src/workspace/front.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

const work = { open: () => undefined, show: () => undefined } as unknown as Parameters<
  typeof useFront
>[0]

const s1 = sessionId('s1')
if (s1 === null) throw new Error('an empty id')
const route = (): Route => ({ kind: 'session', session: s1 })

test('the same session picked again after its chat was closed opens the chat in front', async () => {
  const seen: { front: Front | null } = { front: null }
  function Probe(props: { readonly route: Route }) {
    seen.front = useFront(work, props.route, () => undefined)
    return null
  }
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  await act(async () => root.render(<Probe route={route()} />))
  await act(async () => seen.front?.closeChat())
  expect([seen.front?.chatOpen, seen.front?.chatFront]).toEqual([false, false])
  // Picked again: the same session, a new navigation.
  await act(async () => root.render(<Probe route={route()} />))
  expect([seen.front?.chatOpen, seen.front?.chatFront]).toEqual([true, true])
  await act(async () => root.unmount())
})
