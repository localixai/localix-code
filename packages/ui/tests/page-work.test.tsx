/**
 * Which pages an agent works in, as a page's tab reads it (TERM-136): marked while any of its
 * calls run, unmarked when the last ends (an end said twice counts once), and a stop the person
 * gives reaches the host's way to end the agent's calls there. While it works the page's tab
 * shows the working mark in place of its glyph, and the page's bar a Stop the Agent button.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { pageWorkBegins, setPageWorkStop, stopPageWork, usePageWorking } from '../src/index.ts'
import { WebBar } from '../src/web/web-bar.tsx'
import { TabGlyph } from '../src/workspace/doc-tab.tsx'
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

test("the person's stop reaches the host until its window lets go, and only its own", () => {
  const stopped: string[] = []
  const release = setPageWorkStop((id) => void stopped.push(`first ${id}`))
  stopPageWork('p2')
  const later = setPageWorkStop((id) => void stopped.push(`later ${id}`))
  release()
  stopPageWork('p3')
  later()
  stopPageWork('p4')
  expect(stopped).toEqual(['first p2', 'later p3'])
})

const STATE = {
  url: 'https://shop.test/',
  title: 'Shop',
  loading: false,
  back: false,
  forward: false,
  failed: null,
  epoch: 'e1',
}

function Bar() {
  return (
    <WebBar
      state={STATE}
      go={() => undefined}
      size={null}
      sized={() => undefined}
      finding={false}
      find={() => undefined}
      commenting={false}
      comments={0}
      comment={() => undefined}
      page="p4"
    />
  )
}

test('while an agent works in a page, its tab shows it and its bar can stop it', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const doc = { kind: 'page', id: 'p4', url: STATE.url } as const
  await act(async () =>
    root.render(
      <>
        <TabGlyph doc={doc} />
        <Bar />
      </>,
    ),
  )
  const stopButton = () => host.querySelector('[aria-label="Stop the Agent"]')
  const working = () => host.querySelector('[role="img"][aria-label="Agent working"]')
  expect(stopButton()).toBeNull()
  expect(working()).toBeNull()
  const ends = pageWorkBegins('p4')
  await act(async () => undefined)
  expect(working()).not.toBeNull()
  const stopped: string[] = []
  const release = setPageWorkStop((id) => void stopped.push(id))
  await act(async () => (stopButton() as HTMLButtonElement).click())
  expect(stopped).toEqual(['p4'])
  release()
  ends()
  await act(async () => undefined)
  expect(stopButton()).toBeNull()
  expect(working()).toBeNull()
  await act(async () => root.unmount())
})

test('Stop the Agent comes in ahead of the bar’s other controls, so none of them moves under the pointer', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const ends = pageWorkBegins('p4')
  await act(async () => root.render(<Bar />))
  const bar = host.querySelector('[role="toolbar"]') as HTMLElement
  const labels = [...bar.querySelectorAll('button, a')].map((one) => one.getAttribute('aria-label'))
  const after = labels.slice(labels.indexOf('Reload') + 1)
  expect(after).toEqual([
    'Stop the Agent',
    'Page Size',
    'Find',
    'Comment on an Element',
    'Open in Browser',
  ])
  ends()
  await act(async () => root.unmount())
})
