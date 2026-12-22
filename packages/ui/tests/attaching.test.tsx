/**
 * Files on their way into a message, as the composer keeps them: a chat shows its own alone; Send
 * pressed meanwhile waits for them and goes once each is in the draft; one that did not arrive
 * lets the send go, so no message leaves without it; one the person took back is not waited for.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Attaching } from '@localix-code/contracts'

import type { OnTheirWay } from '../src/composer/use-attaching.ts'
import { useAttaching } from '../src/composer/use-attaching.ts'
import type { Signal, UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

const file = (id: string, into: string): Attaching => ({
  id,
  name: `${id}.mp4`,
  size: 10,
  preview: null,
  sent: 0.5,
  path: null,
  into,
})

const deaf = (): void => undefined

async function drawn() {
  let hear: (signal: Signal) => void = deaf
  let way: OnTheirWay | null = null
  let went = 0
  const cancelled: string[] = []
  const host = {
    listen: (listener: (signal: Signal) => void) => {
      hear = listener
      return () => undefined
    },
    post: (intent: { readonly type: string; readonly id?: string }) =>
      void cancelled.push(intent.id ?? ''),
  } as unknown as UiHost
  function Row() {
    way = useAttaching('chat', () => {
      went += 1
    })
    return null
  }
  const root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <Row />
      </HostProvider>,
    ),
  )
  const now = (): OnTheirWay => {
    if (way === null) throw new Error('not drawn')
    return way
  }
  return {
    now,
    cancelled,
    went: () => went,
    files: (...files: Attaching[]) => act(async () => hear({ type: 'attaching', files })),
    arrives: (attached: string) => act(async () => hear({ type: 'insert', parts: [], attached })),
  }
}

test('a chat shows the files picked in it alone', async () => {
  const row = await drawn()
  await row.files(file('a1', 'chat'), file('a2', 'another'))
  expect(row.now().files.map(({ id }) => id)).toEqual(['a1'])
})

test('Send waits for the files and goes once each is in the draft', async () => {
  const row = await drawn()
  await row.files(file('a1', 'chat'), file('a2', 'chat'))
  await act(async () => row.now().wait())
  expect(row.now().waiting).toBe(true)
  await row.arrives('a1')
  await row.files(file('a2', 'chat'))
  expect(row.went()).toBe(0)
  await row.arrives('a2')
  await row.files()
  expect(row.went()).toBe(1)
  expect(row.now().waiting).toBe(false)
})

test('a file that did not arrive lets the send go: nothing leaves without it', async () => {
  const row = await drawn()
  await row.files(file('a1', 'chat'))
  await act(async () => row.now().wait())
  await row.files()
  expect(row.went()).toBe(0)
  expect(row.now().waiting).toBe(false)
})

test('one taken back is not waited for', async () => {
  const row = await drawn()
  await row.files(file('a1', 'chat'), file('a2', 'chat'))
  await act(async () => row.now().wait())
  await act(async () => row.now().cancel('a1'))
  expect(row.cancelled).toEqual(['a1'])
  await row.arrives('a2')
  await row.files()
  expect(row.went()).toBe(1)
})
