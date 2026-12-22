/**
 * What a page's own scripts can do to the probe: call it without the native side's key, give Object
 * and Array a `toJSON`. None of it is answered, or changes an answer. A call the probe does not
 * have is said to be none.
 */
import { expect, test } from 'bun:test'

import { page, settled } from '../support/fake-page.ts'

test("a page's own call to the probe does nothing", async () => {
  const p = page()
  const said = p.run(`[
    window.__dloop_call(0, 'ready', {}),
    window.__dloop_call('1', 'w', 'ready', {}),
    window.__dloop_call('guess', '1', 'w', 'ready', {}),
  ]`)
  await settled()
  expect([...said]).toEqual([false, false, false])
  expect(p.posted()).toEqual([])
})

test("the native side's call is answered with its id and word", async () => {
  const p = page()
  const { id, word } = p.call('ready', {})
  await settled()
  expect(p.posted()).toEqual([
    { sealed: true, message: { ok: { state: 'complete', seen: true }, id, word } },
  ])
})

test("a page's toJSON on Object and Array leaves a reply as it was", async () => {
  const p = page()
  p.run(`Object.prototype.toJSON = () => 'forged'
    Array.prototype.toJSON = () => 'forged'
    Object.defineProperty(Object.prototype, 'ok', { set() {}, get() { return 'forged' }, configurable: true })`)
  const { id, word } = p.call('ready', {})
  await settled()
  expect(p.posted()).toEqual([
    { sealed: true, message: { ok: { state: 'complete', seen: true }, id, word } },
  ])
})

test('a call the probe does not have fails by its name', async () => {
  const p = page()
  const { id, word } = p.call('settled', {})
  await settled()
  expect(p.posted().map(({ message }) => message)).toEqual([
    { err: 'settled is not a call of the probe', id, word },
  ])
})
