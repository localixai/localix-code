/** That a call is the last is heard wherever the agent says it, and the hands are told nothing of it. */
import { expect, test } from 'bun:test'

import { isLast, withoutLast } from '../src/host/spot/app-last.ts'

test('it stands beside the steps or in the last of them', () => {
  const inStep = { action: 'steps', steps: ['open Mail', { click: 'Next', last: true }] }
  expect([isLast({ action: 'interact', last: true }), isLast(inStep)]).toEqual([true, true])
  expect(isLast({ action: 'steps', steps: [{ click: 'Next', last: true }, 'read'] })).toBe(false)
  expect(isLast({ action: 'interact', click: 'Next' })).toBe(false)
  expect(withoutLast({ ...inStep, last: true })).toEqual({
    action: 'steps',
    steps: ['open Mail', { click: 'Next' }],
  })
})
