/**
 * The phone's list of the account's computers (TERM-150): the rows the account opened onto,
 * watched as the browser's are while the app is in front (one request the relay holds until the
 * list changes), read again each time it comes back to the front and let go while it is behind;
 * so a computer that was offline, or had its remote access off, shows and is reached as it comes
 * back, without a relaunch; a read whose session ended keeps the list as it was.
 */
import { expect, test } from 'bun:test'

import type { Computer } from '@localix-code/contracts'

import type { Watched } from '../src/host/account-port.ts'
import { phoneComputers } from '../src/host/phone/computers.ts'

const STUDIO: Computer = {
  device: 'a'.repeat(32),
  name: 'Studio',
  hostname: 'studio.local',
  platform: 'macos',
  version: '0.11.0',
  admission: 'account',
  remote: true,
  online: false,
  seen: 1,
  noise: null,
  since: null,
}
const BACK: Computer = { ...STUDIO, online: true, noise: 'n'.repeat(43), since: 2 }

/** The account opened onto `first`, whose next asks answer `next` in turn, each asked with its
 *  `wait` and its signal; past them, an ask is held for ever. */
function opened(first: readonly Computer[], next: Watched[]) {
  const asked: { readonly wait: string | null; readonly signal: AbortSignal }[] = []
  return {
    asked,
    computers: first,
    session: {
      watch: (wait: string | null, signal: AbortSignal) => {
        asked.push({ wait, signal })
        const answer = next.shift()
        return answer === undefined
          ? new Promise<Watched>(() => undefined)
          : Promise.resolve(answer)
      },
    },
  }
}

/** The app's window as the list hears it: in front or behind, and its moments. */
function page(front: boolean) {
  const at = {
    front,
    wakes: [] as (() => void)[],
    hides: [] as (() => void)[],
  }
  const of = {
    wake: (again: () => void) => void at.wakes.push(again),
    hidden: (stop: () => void) => void at.hides.push(stop),
    shown: () => at.front,
  }
  return { at, of }
}

const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve()
}

test('in front, the list is watched: a computer that came back shows, and is reached', async () => {
  const app = page(true)
  const account = opened(
    [STUDIO],
    [
      { computers: [STUDIO], revision: 'r1' },
      { computers: [BACK], revision: 'r2' },
    ],
  )
  const list = phoneComputers(account, app.of)
  let told = 0
  list.subscribe(() => (told += 1))
  const reached = list.online(STUDIO.device)
  await settle()
  expect(await reached).toEqual(BACK)
  expect(list.rows()).toEqual([BACK])
  expect(told).toBe(2)
  expect(account.asked.map((each) => each.wait)).toEqual([null, 'r1', 'r2'])
})

test('behind, the held request is let go; back in front, the list is read again', async () => {
  const app = page(true)
  const account = opened([STUDIO], [{ computers: [STUDIO], revision: 'r1' }])
  phoneComputers(account, app.of)
  await settle()
  app.at.front = false
  for (const hide of app.at.hides) hide()
  expect(account.asked.at(-1)?.signal.aborted).toBe(true)
  app.at.front = true
  for (const wake of app.at.wakes) wake()
  expect(account.asked.map((each) => each.wait)).toEqual([null, 'r1', null])
})

test('a read whose session ended keeps the list as it was', async () => {
  const list = phoneComputers(opened([STUDIO], ['ended']), page(false).of)
  await list.refresh()
  expect(list.rows()).toEqual([STUDIO])
})
