/**
 * Random view ops for the reducer's properties: a few sessions and item ids so ops collide,
 * every item kind, appends to text and to terminals, rows, meta and the global parts.
 */
import type { Item, SessionView, ViewOp } from '@localix-code/contracts'
import { itemId, sessionId } from '@localix-code/contracts'
import * as fc from 'fast-check'

function must<T>(value: T | null): T {
  if (value === null) throw new Error('an empty test id')
  return value
}

const sessions = ['s1', 's2'].map((raw) => must(sessionId(raw)))
const ids = ['a', 'b', 'c', 'd'].map((raw) => must(itemId(raw)))
const session = fc.constantFrom(...sessions)
const id = fc.constantFrom(...ids)
const text = fc.string({ maxLength: 4 })
const COMPACT = { name: 'compact', description: 'Compact the chat', hint: null, skill: false }

/** Whose an item is: the session's own, or a subagent's. */
const subagent = fc.constantFrom(null, 'a')

const item: fc.Arbitrary<Item> = fc.oneof(
  fc.record({
    kind: fc.constant('text' as const),
    id,
    markdown: text,
    streaming: fc.boolean(),
    subagent,
  }),
  fc.record({
    kind: fc.constant('thought' as const),
    id,
    markdown: text,
    streaming: fc.boolean(),
    startedAt: fc.constant(null),
    endedAt: fc.constant(null),
    subagent,
  }),
  fc.record({
    kind: fc.constant('user' as const),
    id,
    parts: fc.constant([{ kind: 'text' as const, text: 'hi' }]),
    at: fc.constant(null),
    echo: fc.constantFrom('sent' as const, 'confirmed' as const),
    subagent,
  }),
  fc.record({
    kind: fc.constant('notice' as const),
    id,
    level: fc.constant('info' as const),
    text,
    subagent,
    retry: fc.constant(null),
  }),
  fc.record({
    kind: fc.constant('tool' as const),
    id,
    title: text,
    tool: fc.constant('execute' as const),
    status: fc.constant('running' as const),
    body: fc.constant([
      {
        kind: 'terminal' as const,
        terminal: 't',
        command: null,
        cwd: null,
        output: '',
        exit: null,
      },
    ]),
    locations: fc.constant([]),
    input: fc.constant(null),
    output: fc.constant(null),
    rest: fc.constant('here' as const),
    cancellable: fc.boolean(),
    parent: fc.constant(null),
    subagent,
    startedAt: fc.constant(null),
    endedAt: fc.constant(null),
  }),
)

function view(sid: SessionView['id']): SessionView {
  return {
    id: sid,
    title: '',
    cwd: '/',
    harness: null,
    open: 'live',
    turn: { state: 'idle', since: null, stopReason: null },
    items: [],
    asks: [],
    options: [],
    commands: [],
    plan: [],
    usage: null,
    history: 'complete',
    queue: [],
    queueHeld: false,
    suggestions: [],
    subagents: [],
    background: [],
  }
}

export const op: fc.Arbitrary<ViewOp> = fc.oneof(
  session.map((sid): ViewOp => ({ op: 'session.open', session: view(sid) })),
  session.map((sid): ViewOp => ({ op: 'session.close', id: sid })),
  fc
    .record({ s: session, title: text })
    .map(({ s, title }): ViewOp => ({ op: 'session.meta', id: s, meta: { title } })),
  fc
    .record({ s: session, i: item })
    .map(({ s, i }): ViewOp => ({ op: 'item.put', session: s, item: i })),
  fc
    .record({ s: session, i: id, t: text, term: fc.constantFrom(null, 't') })
    .map(({ s, i, t, term }): ViewOp => ({
      op: 'item.append',
      session: s,
      id: i,
      text: t,
      terminal: term,
    })),
  fc
    .record({ s: session, items: fc.array(item, { maxLength: 3 }) })
    .map(({ s, items }): ViewOp => ({ op: 'items.prepend', session: s, items })),
  fc.record({ s: session, t: fc.nat({ max: 9 }) }).map(({ s, t }): ViewOp => ({
    op: 'row',
    row: {
      id: s,
      title: '',
      cwd: '/',
      harness: null,
      turn: 'idle',
      updatedAt: t,
      orderAt: t,
      createdAt: null,
    },
  })),
  session.map((sid): ViewOp => ({ op: 'row.remove', id: sid })),
  fc.boolean().map((loading): ViewOp => ({
    op: 'draft',
    draft: {
      harness: null,
      options: [{ kind: 'boolean', id: 'fast', name: 'Fast', category: null, value: loading }],
      commands: loading ? [] : [COMPACT],
      loading,
    },
  })),
  fc.tuple(fc.boolean(), fc.boolean()).map(([enterSends, implicitContext]): ViewOp => ({
    op: 'settings',
    settings: {
      enterSends,
      showThoughts: false,
      implicitContext,
      recentModels: [],
      recentModes: {},
      commitInstructions: '',
      commandNotice: '30s',
      notifications: 'all',
    },
  })),
)
