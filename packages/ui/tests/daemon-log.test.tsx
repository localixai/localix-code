/**
 * The daemon's log on the machine's page (`home/daemon-log.tsx`): every line has its clock in the
 * person's zone, a filter leaves the lines that hold its words, and Copy puts the lines shown at
 * the press on the clipboard, those that came after the page opened among them.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, LogLineView, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { DaemonLog } from '../src/home/daemon-log.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

/** A time of the person's own wall, so the clock reads the same in any zone the test runs in. */
const at = (hour: number, minute: number) => new Date(2026, 11, 15, hour, minute, 7).toISOString()
const line = (time: string, event: string, fields = {}): LogLineView => ({
  at: time,
  level: null,
  event,
  fields,
})

test('each line has its clock, a filter leaves its lines, and Copy takes the lines shown', async () => {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  const draw = (lines: readonly LogLineView[]) => {
    const state: ViewState = { ...EMPTY_STATE, log: { ...EMPTY_STATE.log, lines } }
    return act(async () =>
      root.render(
        <HostProvider value={host}>
          <DaemonLog state={state} back={() => undefined} />
        </HostProvider>,
      ),
    )
  }
  const copy = async () => {
    await act(async () =>
      node.querySelector<HTMLElement>('[aria-label="Copy Lines"], [aria-label="Copied"]')?.click(),
    )
    return posted.at(-1)
  }
  const lines = [line(at(9, 5), 'daemon.started'), line(at(9, 6), 'link.lost', { retry_in: '5s' })]
  await draw(lines)
  const clocks = [...node.querySelectorAll('.lx-dlog-at')].map((each) => each.textContent)
  expect(clocks).toEqual(['09:05:07', '09:06:07'])
  expect(await copy()).toEqual({
    type: 'copy',
    text: '09:05:07 daemon.started\n09:06:07 link.lost retry_in=5s',
  })

  const filter = node.querySelector<HTMLInputElement>('[aria-label="Filter the log"]')
  if (filter === null) throw new Error('no filter')
  await act(async () => typeInto(filter, 'LINK'))
  await draw([...lines, line(at(9, 7), 'link.up')])
  expect([...node.querySelectorAll('.lx-dlog-event')].map((each) => each.textContent)).toEqual([
    'link.lost',
    'link.up',
  ])
  expect(await copy()).toEqual({
    type: 'copy',
    text: '09:06:07 link.lost retry_in=5s\n09:07:07 link.up',
  })
  await act(async () => root.unmount())
})
