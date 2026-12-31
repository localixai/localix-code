/**
 * Remote access turned by the host itself: the switch answers the press at once, a refusal puts it
 * back and says why, and every other act goes where it went.
 */
import type { Intent } from '@localix-code/contracts'
import { createPageStore } from '@localix-code/ui'
import { expect, test } from 'bun:test'

import { remoteBy } from '../src/host/remote-by.ts'

// The store tells its page a frame later; there is no page here to draw one.
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => (run(), null) })

const page = () => createPageStore({ post: () => undefined, saved: null, save: () => undefined })

test('the switch shows as asked, and a refusal puts it back with why', async () => {
  const store = page()
  const refused = Promise.reject(new Error('not signed in'))
  const act = remoteBy(
    () => refused,
    store,
    () => undefined,
  )
  act({ type: 'remote.set', on: true })
  expect(store.snapshot().view.account.remote).toEqual({ on: true, link: 'connecting' })
  await refused.catch(() => undefined)
  const { remote, problem } = store.snapshot().view.account
  expect(remote).toBeNull()
  expect(problem).toBe('Remote access could not be changed: not signed in')
})

test('every other act goes on to the machine', () => {
  const heard: Intent['type'][] = []
  const asked: boolean[] = []
  const turn = async (on: boolean) => void asked.push(on)
  const act = remoteBy(turn, page(), (intent) => heard.push(intent.type))
  act({ type: 'account.signout' })
  act({ type: 'remote.set', on: false })
  expect(heard).toEqual(['account.signout'])
  expect(asked).toEqual([false])
})
