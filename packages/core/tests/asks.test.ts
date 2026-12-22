/**
 * Questions to the person, scripted from the protocol page: a permission answered by an option,
 * one withdrawn by `$/cancel_request`, a link completed by `elicitation/complete`, a form, and
 * the notification when no page shows the session.
 */
import { describe, expect, test } from 'bun:test'

import { askId } from '@localix-code/contracts'

import { Driver, must, plain, SID } from './support/driver.ts'
import { IDLE, LINK, LINK_DONE, PERMISSION, pageResult, S, update } from './support/fixtures.ts'

function opened(shown: boolean): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  if (shown) driver.intent({ type: 'route', route: { kind: 'session', session: SID } })
  driver.answer('session/resume', pageResult([]))
  return driver
}

describe('asks', () => {
  test('a permission waits, the tool shows, and the option chosen answers it', () => {
    const driver = opened(true)
    driver.line(PERMISSION)
    const session = driver.view.open[SID]
    expect(session?.turn.state).toBe('waiting')
    expect(plain(session?.asks)).toEqual([
      {
        kind: 'permission',
        id: '41',
        title: 'Run ls',
        tool: 'call-1',
        options: [
          { id: 'allow', name: 'Allow', choice: 'allow_once' },
          { id: 'always', name: 'Always allow', choice: 'allow_always' },
          { id: 'deny', name: 'Deny', choice: 'reject_once' },
        ],
      },
    ])
    expect(session?.items.at(-1)).toMatchObject({ kind: 'tool', id: 'call-1', tool: 'execute' })
    expect(driver.of('notify')).toEqual([])
    driver.intent({
      type: 'answer',
      session: SID,
      ask: must(askId('41')),
      answer: { kind: 'option', option: 'allow' },
    })
    expect(driver.sent().at(-1)).toEqual({
      jsonrpc: '2.0',
      id: 41,
      result: { outcome: { outcome: 'selected', optionId: 'allow' } },
    })
    expect(driver.view.open[SID]?.asks).toEqual([])
    expect(driver.view.open[SID]?.turn.state).toBe('running')
  })

  test('an ask no page shows is told outside the chat', () => {
    const driver = opened(false)
    driver.line(PERMISSION)
    expect(driver.of('notify')).toEqual([
      { kind: 'notify', level: 'info', text: 'The agent asks: Run ls', session: SID },
    ])
  })

  test('$/cancel_request withdraws the question, answered cancelled; a late answer sends nothing', () => {
    const driver = opened(true)
    driver.line(PERMISSION)
    driver.line({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: 41 } })
    expect(driver.view.open[SID]?.asks).toEqual([])
    expect(driver.sent().at(-1)).toEqual({
      jsonrpc: '2.0',
      id: 41,
      result: { outcome: { outcome: 'cancelled' } },
    })
    const before = driver.sent().length
    driver.intent({
      type: 'answer',
      session: SID,
      ask: must(askId('41')),
      answer: { kind: 'cancel' },
    })
    expect(driver.sent().length).toBe(before)
  })
})

describe('forms and links', () => {
  test('a link is accepted, and elicitation/complete removes it', () => {
    const driver = opened(true)
    driver.line(LINK)
    expect(plain(driver.view.open[SID]?.asks)).toEqual([
      {
        kind: 'link',
        id: 'q-7',
        message: 'Sign in to the service',
        url: 'https://example.com/sign-in',
      },
    ])
    driver.line(LINK_DONE)
    expect(driver.view.open[SID]?.asks).toEqual([])
  })

  test('a form shows its fields and is answered with the values', () => {
    const driver = opened(true)
    driver.line({
      jsonrpc: '2.0',
      id: 'q-8',
      method: 'elicitation/create',
      params: {
        sessionId: S,
        mode: 'form',
        message: 'Pick',
        requestedSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', title: 'Name', default: 'x' },
            size: { type: 'string', oneOf: [{ const: 's', title: 'Small' }] },
            count: { type: 'integer' },
            tags: { type: '_x-tags' },
          },
          required: ['name'],
        },
      },
    })
    const ask = driver.view.open[SID]?.asks[0]
    expect(
      ask && 'fields' in ask
        ? ask.fields.map((field) => [field.name, field.type, field.required])
        : null,
    ).toEqual([
      ['name', 'string', true],
      ['size', 'choice', false],
      ['count', 'integer', false],
    ])
    driver.intent({
      type: 'answer',
      session: SID,
      ask: must(askId('q-8')),
      answer: { kind: 'form', values: { name: 'y' } },
    })
    expect(driver.sent().at(-1)).toEqual({
      jsonrpc: '2.0',
      id: 'q-8',
      result: { action: 'accept', content: { name: 'y' } },
    })
  })
})

describe('questions not served, and questions a turn leaves', () => {
  test('a request no part of this client serves is answered -32601', () => {
    const driver = opened(true)
    driver.line({ jsonrpc: '2.0', id: 9, method: '_ai.localix/later/ask', params: {} })
    expect(driver.sent().at(-1)?.error?.code).toBe(-32601)
  })

  test('a URL elicitation with a non-web scheme is declined automatically', () => {
    const driver = opened(true)
    for (const [id, url] of [
      ['q-bad-1', 'javascript:alert(1)'],
      ['q-bad-2', 'file:///etc/passwd'],
      ['q-bad-3', 'vscode://evil'],
    ] as const) {
      driver.line({
        jsonrpc: '2.0',
        id,
        method: 'elicitation/create',
        params: { sessionId: S, elicitationId: `el-${id}`, mode: 'url', message: 'Open', url },
      })
      expect(driver.sent().at(-1)).toEqual({
        jsonrpc: '2.0',
        id,
        result: { action: 'decline' },
      })
    }
    expect(driver.view.open[SID]?.asks).toEqual([])
  })

  test('the turn ending withdraws its questions', () => {
    const driver = opened(true)
    driver.line(PERMISSION)
    driver.line({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: S,
        update: { sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled' },
      },
    })
    expect(driver.view.open[SID]?.asks).toEqual([])
    expect(driver.state.asks).toEqual({})
    expect(driver.sent().at(-1)).toMatchObject({
      id: 41,
      result: { outcome: { outcome: 'cancelled' } },
    })
  })

  test('one the daemon still holds as the turn ends waits on, and the chat is idle after it', () => {
    const driver = opened(true)
    driver.line(PERMISSION)
    driver.line(IDLE())
    expect(driver.view.open[SID]?.asks).toHaveLength(1)
    driver.line({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: 41 } })
    expect(driver.view.open[SID]).toMatchObject({ asks: [], turn: { state: 'idle' } })
  })

  test('one about a call of a subagent marked in the chat starts no turn of the chat', () => {
    const driver = opened(true)
    const by = { 'ai.localix/subagent': { parent: 'task-1' } }
    const step = { sessionUpdate: 'tool_call_update', toolCallId: 'call-1', title: 'Run ls' }
    driver.line(update({ ...step, _meta: by }))
    driver.line(IDLE())
    driver.line(PERMISSION)
    expect(driver.view.open[SID]?.turn.state).toBe('waiting')
    driver.intent({
      type: 'answer',
      session: SID,
      ask: must(askId('41')),
      answer: { kind: 'option', option: 'allow' },
    })
    expect(driver.view.open[SID]?.turn).toMatchObject({ state: 'idle', stopReason: 'end_turn' })
  })
})

describe('questions of several answers', () => {
  test('a question of several answers keeps each answer’s meaning and is answered with a list', () => {
    const driver = opened(true)
    driver.line({
      jsonrpc: '2.0',
      id: 'q-9',
      method: 'elicitation/create',
      params: {
        sessionId: S,
        mode: 'form',
        message: 'Please answer the following questions.',
        requestedSchema: {
          type: 'object',
          properties: {
            q0: {
              type: 'string',
              title: 'Which one?',
              oneOf: [{ const: 'A', title: 'A', description: 'The first' }],
            },
            q1: {
              type: 'array',
              title: 'Which ones?',
              items: {
                anyOf: [
                  { const: 'B', title: 'B' },
                  { const: 'C', title: 'C' },
                ],
              },
            },
          },
        },
      },
    })
    const ask = driver.view.open[SID]?.asks[0]
    const fields = ask && 'fields' in ask ? ask.fields : []
    expect(fields.map((field) => field.type)).toEqual(['choice', 'choices'])
    expect(fields[0]?.choices[0]?.description).toBe('The first')
    expect(fields[1]?.choices.map((choice) => choice.value)).toEqual(['B', 'C'])
    driver.intent({
      type: 'answer',
      session: SID,
      ask: must(askId('q-9')),
      answer: { kind: 'form', values: { q0: 'A', q1: ['B', 'C'] } },
    })
    expect(driver.sent().at(-1)?.result).toEqual({
      action: 'accept',
      content: { q0: 'A', q1: ['B', 'C'] },
    })
  })
})

const state = (value: string, at: number) =>
  update({ sessionUpdate: 'state_update', state: value }, { 'ai.localix/at': at })

describe('a question to an idle chat', () => {
  test('starts the turn when it comes, not when the last turn ended', () => {
    const driver = opened(true)
    driver.line(state('running', 1000))
    driver.line(state('idle', 9000))
    // The person comes back an hour later; the agent asks before its `running` arrives.
    driver.now = 9000 + 3_600_000
    driver.line(PERMISSION)
    const turn = { state: 'waiting' as const, since: driver.now, stopReason: null }
    expect(driver.view.open[SID]?.turn).toEqual(turn)
    driver.line(state('running', driver.now + 200))
    expect(driver.view.open[SID]?.turn).toEqual(turn)
  })
})
