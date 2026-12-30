/**
 * A control pressed by the name the person has said: whatever it does and with no question, and none where the name is
 * no control's.
 */
import { expect, test } from 'bun:test'

import { pressNamed } from '../src/host/spot/app-named.ts'
import { shell } from './support/desk-shell.ts'

const SAFARI = { id: 'com.apple.Safari', name: 'Safari' }

test('it is found by its name alone and pressed, one that sends too', async () => {
  const at = shell()
  expect(await pressNamed(at.port)(1, SAFARI, 'send')).toBe('Send')
  expect(at.of('outline')).toEqual([['outline', { named: 'send' }]])
  expect(at.of('act')).toEqual([['act', { op: 'click', ref: 'e2', epoch: '1' }]])
})

test('a name nothing has presses nothing', async () => {
  const at = shell()
  expect(await pressNamed(at.port)(1, SAFARI, 'atlantis')).toBeNull()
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
  expect(await pressNamed(port)(1, SAFARI, "don't save")).toBe('Don’t Save')
})
