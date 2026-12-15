/**
 * Which pages an agent works in, as a page's tab reads it (TERM-136): marked while any of its
 * calls run, unmarked when the last ends (an end said twice counts once), and a stop the person
 * gives reaches the host's way to end the agent's calls there.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { pageWorkBegins, setPageWorkStop, stopPageWork, usePageWorking } from '../src/index.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

function Mark({ id }: { readonly id: string }) {
  return <i data-working={usePageWorking(id) ? 'yes' : 'no'} />
}

test('a page is marked while an agent works in it', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(<Mark id="p1" />))
  const mark = () => host.querySelector('i')?.getAttribute('data-working')
  expect(mark()).toBe('no')
  const first = pageWorkBegins('p1')
  const second = pageWorkBegins('p1')
  await act(async () => undefined)
  expect(mark()).toBe('yes')
  first()
  first()
  await act(async () => undefined)
  expect(mark()).toBe('yes')
  second()
  await act(async () => undefined)
  expect(mark()).toBe('no')
  await act(async () => root.unmount())
})

test("the person's stop reaches the host", () => {
  const stopped: string[] = []
  setPageWorkStop((id) => void stopped.push(id))
  stopPageWork('p2')
  setPageWorkStop(null)
  stopPageWork('p3')
  expect(stopped).toEqual(['p2'])
})
