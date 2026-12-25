/**
 * A message longer than the daemon takes (32 MiB, S6) would end the connection, and every chat on
 * it: it is not sent, and what was asked fails alone, with the reason.
 */
import { describe, expect, test } from 'bun:test'

import type { ConnectOptions, PeerIssue } from '../src/index.js'
import { connect, RpcError } from '../src/index.js'
import { MAX_SENT, tooLong } from '../src/sent.js'
import { fakeDaemon, recordedInitializeAnswer } from './fake.js'

const LONG = 'x'.repeat(MAX_SENT)
const reason = 'it is 33 MiB, and one message carries at most 32 MiB'

function daemon() {
  return fakeDaemon((method) =>
    method === 'initialize' ? { result: recordedInitializeAnswer() } : { result: { sessions: [] } },
  )
}

const connected = (
  { transport }: ReturnType<typeof daemon>,
  allowed: string,
  onIssue: (issue: PeerIssue) => void = () => undefined,
) => {
  const handlers: ConnectOptions['handlers'] = {
    'session/request_permission': async () => ({
      outcome: { outcome: 'selected', optionId: allowed },
    }),
  }
  return connect({ transport, client: { name: 'sdk-test', version: '0' }, handlers, onIssue })
}

describe('a message longer than the daemon takes', () => {
  test('fails the request it is with the reason, and the connection goes on', async () => {
    const fake = daemon()
    const conn = await connected(fake, 'allow')
    const sent = fake.sent.length
    const prompt = [{ type: 'text' as const, text: LONG }]
    const asked = conn.localix?.request('_ai.localix/queue/put', {
      sessionId: 's',
      key: 'k',
      prompt,
    })
    const error = await asked?.then(
      () => null,
      (failure: unknown) => failure,
    )
    expect(error).toBeInstanceOf(RpcError)
    expect(error).toMatchObject({ code: -32602, data: { reason } })
    expect(fake.sent).toHaveLength(sent)
    expect(await conn.acp.request('session/list')).toEqual({ sessions: [] })
  })

  test('is answered to the daemon whose question it answers, and reported when it only tells', async () => {
    const fake = daemon()
    const issues: PeerIssue[] = []
    const conn = await connected(fake, LONG, (issue) => issues.push(issue))
    const options = [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }]
    const params = {
      sessionId: 's',
      title: 'Run',
      options,
      subject: {
        type: 'tool_call',
        toolCall: { toolCallId: 't', title: 'Run', kind: 'execute', status: 'pending' },
      },
    }
    fake.push({ id: 'q-1', method: 'session/request_permission', params })
    await Bun.sleep(20)
    expect(fake.sent.at(-1)).toMatchObject({ id: 'q-1', error: { code: -32602, data: { reason } } })
    conn.acp.notify('session/cancel', { sessionId: LONG })
    expect(issues.at(-1)).toMatchObject({ kind: 'notification', method: 'session/cancel' })
  })
})

test('is told by its bytes, not its letters', () => {
  for (const [text, bytes] of [
    ['abc', 3],
    ['é', 2],
    ['€', 3],
    ['🙂', 4],
  ] as const) {
    expect(Buffer.byteLength(text)).toBe(bytes)
    expect(tooLong(text, bytes)).toBeNull()
    expect(tooLong(text, bytes - 1)).not.toBeNull()
  }
})
