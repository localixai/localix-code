/**
 * The window comes and goes by itself: with an answer, and under the pointer that rests on the folded one;
 * and it never takes the keys of who types, nor comes once it is put away.
 */
import { afterEach, expect, setSystemTime, test } from 'bun:test'

import type { SpotPut } from '../src/spot/spot-port.ts'
import { LOOK, opened, turns } from './support/spot.ts'
import { begun, inApp, turn } from './support/spot-begun.ts'

afterEach(() => void setSystemTime())

const run = (due: (() => void)[]) => {
  for (const each of due.splice(0)) each()
}

test('an answer that comes while it is folded unfolds it, with no keys taken', async () => {
  const { tell, tells, talk, asks, due, called, now } = begun()
  await asks(LOOK, 1, 's1', false)
  due.length = 0
  tells('s1', turn('idle'))
  expect(talk.state().news).toBe(true)
  expect(called.at(-1)).toBe('open 1 unasked')
  tell(opened(inApp('Slack'), 2, 1, false))
  expect([talk.state().by, ...now()]).toEqual(['answer', 's1', 'fix'])
  // They were typing in the app as it came.
  tell({ kind: 'touched', desk: 2 })
  await turns()
  expect(talk.state().stage).toBe('open')
  setSystemTime(Date.now() + 10_000)
  run(due)
  expect(talk.state().news).toBe(false)
})

test('put away, it stays away as an answer comes', async () => {
  const { tells, talk, asks, called } = begun()
  await asks(LOOK, 1, 's1', false)
  talk.hide()
  tells('s1', turn('idle'))
  expect(called.at(-1)).toBe('leave')
})

test('the pointer that rests on the folded window unfolds it, and gone again folds it', () => {
  const { tell, talk, due, called } = begun()
  const points = (is: boolean) => {
    tell({ kind: 'pointed', is })
    run(due)
  }
  // On its way past it changes nothing.
  tell({ kind: 'pointed', is: true })
  tell({ kind: 'pointed', is: false })
  run(due)
  expect(called).toEqual([])
  points(true)
  expect(called).toEqual(['open null unasked'])
  tell(opened(LOOK, 1, null, false))
  expect(talk.state().by).toBe('pointer')
  points(false)
  expect(talk.state().stage).toBe('gone')
  run(due)
  // Something was done in it: it is the person's.
  points(true)
  tell(opened(LOOK, 2, null, false))
  talk.coming.stay()
  points(false)
  expect([talk.state().stage, talk.state().by]).toEqual(['open', 'person'])
})

test.each([
  { kind: 'touched', desk: 2 },
  // In another app than the window is over.
  { kind: 'closed' },
] as const)(
  'a text with no place waits for the click that shows it, and is there again over it: $kind',
  async (clicks) => {
    const puts: SpotPut[] = [{ kind: 'nowhere' }, { kind: 'done' }]
    const { tell, tells, talk, asks, due, called, now } = begun(
      undefined,
      () => puts.shift() ?? { kind: 'done' },
    )
    await asks(LOOK, 1, 's1', true)
    tell(opened(LOOK, 2, 1))
    tells('s1', turn('idle'))
    talk.puts.put('Hello', 'here')
    await turns()
    expect([talk.state().stage, talk.state().note]).toEqual([
      'open',
      'Copied. Click where it goes, then press Insert.',
    ])
    tell(clicks)
    await turns()
    run(due)
    expect(called.at(-1)).toBe('open null unasked')
    tell(opened(inApp('Slack'), 3, null, false))
    expect([now()[0], talk.state().look?.spot.app.name]).toEqual(['s1', 'Slack'])
    talk.puts.put('Hello', 'here')
    await turns()
    expect(talk.state().stage).toBe('gone')
  },
)

test('where it cannot open, the session that stood there waits in the stack, and the line goes by itself', async () => {
  const { tell, talk, asks, due } = begun()
  await asks(LOOK, 1, 's1', false)
  tell(opened(LOOK, 2, 1))
  due.length = 0
  tell({ kind: 'refused', why: 'silent' })
  expect([talk.state().stage, talk.state().works.map(({ session }) => String(session))]).toEqual([
    'refused',
    ['s1'],
  ])
  run(due)
  expect([talk.state().stage, talk.state().works.length]).toEqual(['gone', 1])
})

test('the line goes with its own time only, and one the person can mend stays', () => {
  const { tell, talk, due } = begun()
  tell({ kind: 'refused', why: 'silent' })
  tell(opened(LOOK, 1))
  run(due)
  expect(talk.state().stage).toBe('open')
  tell({ kind: 'refused', why: 'reads' })
  run(due)
  expect(talk.state().stage).toBe('refused')
})
