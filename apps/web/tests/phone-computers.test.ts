/**
 * The phone's list of the account's computers (TERM-150): the rows the account opened onto, read
 * again each time the app comes back to the front, so a computer that was offline and came back
 * shows, and is reached, without a relaunch; a read whose session ended keeps the list as it was.
 */
import { expect, test } from 'bun:test'

import type { Computer } from '@localix-code/contracts'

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

/** The account opened onto `first`, whose next reads answer `next` in turn. */
function opened(first: readonly Computer[], next: (readonly Computer[] | 'ended')[]) {
  return {
    computers: first,
    session: { computers: () => Promise.resolve(next.shift() ?? 'ended') },
  }
}

test('back in front, the list is read again and an offline computer that came back shows', async () => {
  const wakes: (() => void)[] = []
  const list = phoneComputers(opened([STUDIO], [[BACK]]), (again) => wakes.push(again))
  let told = 0
  list.subscribe(() => (told += 1))
  expect(list.rows()).toEqual([STUDIO])
  const reached = list.online(STUDIO.device)
  for (const wake of wakes) wake()
  expect(await reached).toEqual(BACK)
  expect(list.rows()).toEqual([BACK])
  expect(told).toBe(1)
})

test('a read whose session ended keeps the list as it was', async () => {
  const wakes: (() => void)[] = []
  const list = phoneComputers(opened([STUDIO], ['ended']), (again) => wakes.push(again))
  for (const wake of wakes) wake()
  await list.refresh()
  expect(list.rows()).toEqual([STUDIO])
})
