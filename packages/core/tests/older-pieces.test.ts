/**
 * A message an agent goes on with after its calls, cut by a page's edge anywhere (`older.ts`): read
 * back page by page it stands as it was said, nothing lost, doubled or moved.
 */
import { expect, test } from 'bun:test'

import { Driver, SID } from './support/driver.ts'
import { pageResult, S } from './support/fixtures.ts'

const chunk = (text: string) => ({
  sessionUpdate: 'agent_message_chunk',
  messageId: 'm1',
  content: { type: 'text', text },
})
const call = (id: string) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: id,
  title: 'Run',
  status: 'completed',
})
const SAID = [
  chunk('ha'),
  call('t1'),
  chunk('ha'),
  chunk('ha!'),
  call('t2'),
  chunk('haha'),
  call('t3'),
  chunk('ha'),
]
const shown = (driver: Driver): string =>
  (driver.view.open[SID]?.items ?? [])
    .map((item) =>
      'markdown' in item ? item.markdown : `[${'text' in item ? item.text : item.id}]`,
    )
    .join('')

test('a message the chat holds whole takes nothing of its own beginning', () => {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  const content = [{ type: 'text', text: 'ha, haha' }]
  const whole = { sessionUpdate: 'agent_message', messageId: 'm1', content }
  driver.answer('session/resume', pageResult([{ params: { sessionId: S, update: whole } }]))
  driver.intent({ type: 'history.older', session: SID })
  const updates = [chunk('ha'), call('t1'), chunk(', ')]
  driver.answer('_ai.localix/session/history', { complete: true, updates })
  expect(shown(driver)).toBe('[t1]ha, haha')
})

test('wherever two edges fall, the chat reads the same', () => {
  for (let first = 0; first <= SAID.length; first += 1)
    for (let second = first; second <= SAID.length; second += 1) {
      const driver = new Driver().ready()
      driver.intent({ type: 'session.open', id: SID })
      const newest = SAID.slice(second).map((update) => ({ params: { sessionId: S, update } }))
      driver.answer('session/resume', pageResult(newest))
      for (const updates of [SAID.slice(first, second), SAID.slice(0, first)]) {
        driver.intent({ type: 'history.older', session: SID })
        const answer = { complete: true, updates, older: 'Kq3vX9mT2bLw.1.0' }
        driver.answer('_ai.localix/session/history', answer)
      }
      expect([first, second, shown(driver)]).toEqual([first, second, 'ha[t1]haha![t2]haha[t3]ha'])
      const ids = driver.view.open[SID]?.items.map((item) => item.id) ?? []
      expect(new Set(ids).size).toBe(ids.length)
    }
})
