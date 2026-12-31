/**
 * A control pressed by the name the person has said: whatever it does and with no question, and none where the name is
 * no control's.
 */
import { expect, test } from 'bun:test'

import { pressNamed } from '../src/host/spot/app-named.ts'
import { shell } from './support/desk-shell.ts'

const SAFARI = { id: 'com.apple.Safari', name: 'Safari' }
const said = (...names: readonly string[]) => ({ names, asks: false })

test('it is found by its name alone and pressed, one that sends too', async () => {
  const at = shell()
  expect(await pressNamed(at.port)(1, SAFARI, said('send'))).toBe('Send')
  expect(at.of('outline')).toEqual([['outline', { named: 'send', also: [], op: 'click' }]])
  expect(at.of('act')).toEqual([['act', { op: 'click', ref: 'e2', epoch: '1' }]])
})

test('several names are looked for in one reading, the likelier first', async () => {
  const at = shell()
  const names = ['press the next button please', 'press the next button', 'next', 'send']
  expect(await pressNamed(at.port)(1, SAFARI, said(...names))).toBe('Next')
  const [named, ...also] = names
  expect(at.of('outline')).toEqual([['outline', { named, also, op: 'click' }]])
  expect(at.of('act')).toEqual([['act', { op: 'click', ref: 'e3', epoch: '1' }]])
})

test('a name nothing has presses nothing', async () => {
  const at = shell()
  expect(await pressNamed(at.port)(1, SAFARI, said('atlantis'))).toBeNull()
  expect(at.of('act')).toEqual([])
})

test('an apostrophe is heard as one sign and written as another', async () => {
  const at = shell()
  const port = {
    ...at.port,
    ask: (_desk: number, what: string, args: Readonly<Record<string, unknown>> = {}) =>
      Promise.resolve(
        what === 'outline'
          ? {
              epoch: '1',
              title: '',
              url: '',
              outline: '',
              elements: [{ ref: 'e1', role: 'button', name: 'Don’t Save' }],
            }
          : (at.asked.push([what, args]), {}),
      ),
  } as typeof at.port
  expect(await pressNamed(port)(1, SAFARI, said("don't save"))).toBe('Don’t Save')
})
