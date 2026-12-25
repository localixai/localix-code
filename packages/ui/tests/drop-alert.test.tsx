/**
 * A drop said over the composer (`dock/drop-alert.ts`): not a short one, nor one counted while the
 * page was out of sight; a lasting one by the computer's name, gone as the connection is back.
 */
import { afterAll, expect, jest, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { EMPTY_STATE } from '@localix-code/view'

import { DROP_SAID_MS, useDropAlert } from '../src/dock/drop-alert.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => {
  jest.useRealTimers()
  page.close()
})

const said: (string | undefined)[] = []
const store = createPageStore({
  post: () => undefined,
  saved: null,
  save: () => undefined,
})

function Line({ mending }: { readonly mending: boolean }) {
  const alert = useDropAlert({
    connection: { ...EMPTY_STATE.connection, mending },
    system: null,
  })
  said.push(alert?.text)
  return alert?.action && 'run' in alert.action ? (
    <button type="button" onClick={alert.action.run} />
  ) : null
}

const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms))

test('only a drop that lasts in view is said, with one press to try again', async () => {
  jest.useFakeTimers()
  const root = createRoot(page.document.createElement('div') as unknown as HTMLElement)
  const draw = (mending: boolean) =>
    act(async () =>
      root.render(
        <HostProvider value={store.host}>
          <Line mending={mending} />
        </HostProvider>,
      ),
    )
  const see = (state: string) =>
    act(async () => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
      document.dispatchEvent(new page.Event('visibilitychange') as unknown as Event)
    })
  await draw(true)
  await pass(DROP_SAID_MS - 1)
  expect(said.at(-1)).toBeUndefined()
  await see('hidden')
  await pass(DROP_SAID_MS * 5)
  await see('visible')
  await pass(DROP_SAID_MS - 1)
  expect(said.at(-1)).toBeUndefined()
  await pass(1)
  expect(said.at(-1)).toBe('No connection to the computer')
  await draw(false)
  expect(said.at(-1)).toBeUndefined()
  await act(async () => root.unmount())
})
