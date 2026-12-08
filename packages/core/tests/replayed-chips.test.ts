/**
 * A chat opened again shows what the person said as they sent it: an agent that keeps a prompt
 * as text gives it back in chunks, a file's lines as a link and an embedded block after the whole
 * message, the page as its bare context URI and its block; the item holds the chips again, not
 * the agent's text.
 */
import { describe, expect, test } from 'bun:test'

import { Driver, SID } from './support/driver.ts'
import { REPLAY_COMPLETE, update } from './support/fixtures.ts'

const PAGE = 'localix-context:page?label=Docs'
const LINES = 'file:///w/a.ts#L1-L2'

const chunk = (text: string) =>
  update({
    sessionUpdate: 'user_message_chunk',
    messageId: 'm1',
    content: { type: 'text', text },
  })

describe('chips read again', () => {
  test('a prompt given back as text chunks is its chips again', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID })
    for (const text of [
      'look at ',
      `[@a.ts#L1-L2](${LINES})`,
      ' and ',
      PAGE,
      `\n<context ref="${LINES}">\nconst a = 1\n</context>`,
      `\n<context ref="${PAGE}">\nPage: Docs\n</context>`,
    ]) {
      driver.line(chunk(text))
    }
    driver.line(REPLAY_COMPLETE)
    const said = driver.view.open[SID]?.items.find((item) => item.kind === 'user')
    expect(said && 'parts' in said ? said.parts : null).toEqual([
      { kind: 'text', text: 'look at ' },
      {
        kind: 'snippet',
        path: '/w/a.ts',
        lines: { start: 1, end: 2 },
        text: 'const a = 1',
        label: 'a.ts:1-2',
      },
      { kind: 'text', text: ' and ' },
      { kind: 'context', source: 'page', label: 'Docs', text: 'Page: Docs', ref: null },
    ])
  })
})
