/**
 * A chat opened in the middle of a turn longer than its page: nothing in the page says that the
 * turn runs, and the session's row does. The chat is at work then: Stop, and what is written waits.
 */
import { expect, test } from 'bun:test'

import { Driver, SID } from './support/driver.ts'
import { ANSWER_CHUNK, ENTRY, IDLE, initResult, pageResult, S } from './support/fixtures.ts'

const { _meta: MADE } = ENTRY

/** The machine's word on the session's row. */
const row = (state: string) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/sessions/changed',
  params: {
    op: 'updated',
    sessionId: S,
    session: { ...ENTRY, _meta: { ...MADE, 'ai.localix/turn': { state } } },
    cursor: 'Lm2pQ7xR4vNa:13',
  },
})
function opened(state: string, first: 'the row' | 'the page', page = [ANSWER_CHUNK]): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  if (first === 'the row') driver.line(row(state))
  driver.answer('session/resume', pageResult(page))
  if (first === 'the page') driver.line(row(state))
  return driver
}
const turn = (driver: Driver) => driver.view.open[SID]?.turn

for (const first of ['the row', 'the page'] as const) {
  test(`its turn runs as its row says, ${first} coming first, until it ends`, () => {
    const driver = opened('running', first)
    expect(turn(driver)?.state).toBe('running')
    driver.line(IDLE())
    expect(turn(driver)).toMatchObject({ state: 'idle', stopReason: 'end_turn' })
  })

  test(`a chat at rest stays so, ${first} coming first`, () => {
    expect(turn(opened('idle', first))?.state).toBe('idle')
  })
}

test('a page that says how the turn ended is believed over a row from before', () => {
  const driver = opened('running', 'the page', [ANSWER_CHUNK, IDLE()])
  expect(turn(driver)?.state).toBe('idle')
})

test('a row that changes later wakes no turn that ended', () => {
  const driver = opened('running', 'the row')
  driver.line(IDLE())
  driver.line(row('running'))
  expect(turn(driver)?.state).toBe('idle')
})

test('the list read after the page wakes it too', () => {
  const driver = new Driver({
    routes: {},
    open: [{ id: SID, cwd: '/home/ana/shop', cursor: null }],
  })
  driver.event({ kind: 'spawned' })
  driver.answer('initialize', initResult())
  driver.answer('session/resume', pageResult([ANSWER_CHUNK]))
  driver.answer('session/list', { sessions: [row('running').params.session] })
  expect(turn(driver)?.state).toBe('running')
})
