/**
 * Remote Access in the composer (TERM-150): the last row of the agent's options where the window
 * runs its computer, its page what it does or what the link is doing, then its acts; signed out,
 * Sign In to Turn On…, the account's own sign-in. Each sends the one intent Settings does.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'

import { openPage } from './support/page.ts'
import {
  choice,
  control,
  draw as drawIn,
  optionsOf,
  pressRow,
  row,
  rows,
} from './support/composer-row.tsx'

const page = openPage()
beforeAll(() => {
  Object.assign(globalThis, {
    SVGElement: page.SVGElement,
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  })
  MotionGlobalConfig.skipAnimations = true
})
afterAll(() => page.happyDOM.close())

const draw = (...args: Parameters<typeof drawIn> extends [unknown, ...infer R] ? R : never) =>
  drawIn(page.document as unknown as Document, ...args)

test('Remote Access, off: what it does and Turn On', async () => {
  const { element, posted, done } = draw(row(optionsOf('auto')))
  await act(async () => control(element).click())
  await pressRow('Remote Access')
  expect(page.document.body.textContent).toContain('from your phone or another browser')
  await act(async () => choice('Turn On').click())
  expect(posted).toEqual([{ type: 'remote.set', on: true }])
  done()
})

test('Remote Access, on: the link, Open on Your Phone…, Turn Off and Settings…', async () => {
  const { element, posted, done } = draw(row(optionsOf('auto')), { on: true, link: 'connected' })
  await act(async () => control(element).click())
  expect(rows()).toContain('Remote Access On')
  await pressRow('Remote Access')
  expect(page.document.body.textContent).toContain('Your other devices can reach this computer.')
  const names = Array.from(page.document.querySelectorAll('[role="option"]'), (one) =>
    one.textContent?.trim(),
  )
  expect(names).toEqual(['Open on Your Phone…', 'Turn Off', 'Settings…'])
  await act(async () => choice('Turn Off').click())
  expect(posted).toEqual([{ type: 'remote.set', on: false }])
  done()
})

test('Remote Access, signed out: Sign In to Turn On… signs in', async () => {
  const { element, posted, done } = draw(
    row(optionsOf('auto')),
    { on: false, link: 'offline' },
    'signedOut',
  )
  await act(async () => control(element).click())
  expect(rows()).toContain('Remote Access Off')
  await pressRow('Remote Access')
  expect(page.document.body.textContent).toContain('Remote Access Is Off')
  await act(async () => choice('Sign In to Turn On…').click())
  expect(posted).toEqual([{ type: 'account.signin', how: 'browser' }])
  done()
})
