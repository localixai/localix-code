/**
 * A test driver for the core: holds its state, feeds it events and the daemon's messages (each
 * turned into the host's event as the SDK decodes it, `wire.ts`), answers the requests it sent by
 * their method, and keeps every effect. `replayed()` applies every op the core posted to every
 * page, in order, to the empty state (S11).
 */
import type { CoreIntent, ViewOp, ViewState } from '@localix-code/contracts'
import { sessionId, viewId } from '@localix-code/contracts'
import { applyAll, EMPTY_STATE } from '@localix-code/view'

import type { Effect, HostEvent, Persisted } from '../../src/api.ts'
import type { CoreState } from '../../src/client.ts'
import { init, step, viewOf } from '../../src/client.ts'
import { initResult, LIST_RESULT, S } from './fixtures.ts'
import type { Out, Wire } from './wire.ts'
import { answered, greeted, received, written } from './wire.ts'

/** The value, or a thrown error for a null one: test data is never empty. */
export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('a test value is missing')
  return value
}

export const VIEW = must(viewId('sidebar'))
export const SID = must(sessionId(S))

/**
 * The value as plain data: brands are types only, so a test compares it with plain strings.
 */
export function plain(value: unknown): unknown {
  return value
}

export type Sent = Wire

function parsed(text: string): Wire | null {
  try {
    return JSON.parse(text) as Wire
  } catch {
    return null
  }
}

export class Driver {
  state: CoreState
  readonly effects: Out[] = []
  now = 1_000_000

  constructor(persisted: Persisted | null = null) {
    const first = init(persisted, this.now)
    this.state = first.state
    this.effects.push(...first.effects)
  }

  get view(): ViewState {
    return viewOf(this.state)
  }

  event(event: HostEvent): readonly Effect[] {
    const next = step(this.state, event, this.now)
    this.state = next.state
    this.effects.push(...next.effects)
    return next.effects
  }

  /** The host's one timer rings, at the moment the core asked for (at once with none asked). */
  ring(): readonly Effect[] {
    this.now = Math.max(this.now, this.state.conn.armed ?? this.now)
    return this.event({ kind: 'due' })
  }

  /** One message from the daemon, as it writes it. */
  line(line: string | object): readonly Out[] {
    const message = typeof line === 'string' ? parsed(line) : (line as Wire)
    // Text that is no JSON is the peer's to answer and report; the core never sees it.
    if (message === null) return []
    if (message.method === undefined) return this.reply(message)
    const got = received(message)
    if ('refuse' in got) {
      this.effects.push(got.refuse)
      return [got.refuse]
    }
    return got.feed === null ? [] : this.event(got.feed)
  }

  /** An answer to a request the core sent, by its id. */
  private reply(message: Wire): readonly Effect[] {
    const request = this.sent().find((each) => each.method && each.id === message.id)
    if (typeof message.id !== 'number' || request?.method === undefined) {
      throw new Error(`no request ${message.id} was sent`)
    }
    return this.event(answered(message.id, request.method, message))
  }

  intent(intent: CoreIntent, view = VIEW): readonly Effect[] {
    return this.event({ kind: 'intent', view, intent })
  }

  /** Every message sent to the daemon, as the peer writes it. */
  sent(): Sent[] {
    return this.effects.flatMap((effect) => written(effect) ?? [])
  }

  last(method: string): Sent | undefined {
    return this.sent().findLast((message) => message.method === method)
  }

  count(method: string): number {
    return this.sent().filter((message) => message.method === method).length
  }

  /** The answer to the last `method` sent; `initialize` is the host's `connect` answered. */
  answer(method: string, result: unknown): readonly Out[] {
    if (method === 'initialize') return this.event(greeted(result))
    const request = this.last(method)
    if (request?.id === undefined) throw new Error(`no ${method} was sent`)
    return this.line({ jsonrpc: '2.0', id: request.id, result })
  }

  fail(method: string, code: number, message: string, data: unknown = null): readonly Out[] {
    const request = this.last(method)
    if (request?.id === undefined) throw new Error(`no ${method} was sent`)
    return this.line({ jsonrpc: '2.0', id: request.id, error: { code, message, data } })
  }

  /** Started, greeted and listed, a page open. */
  ready(): this {
    this.event({ kind: 'spawned' })
    this.answer('initialize', initResult())
    this.answer('session/list', LIST_RESULT)
    this.event({ kind: 'view.opened', view: VIEW, route: null })
    return this
  }

  of(kind: Effect['kind']): Effect[] {
    return this.effects.filter((effect): effect is Effect => effect.kind === kind)
  }

  /** The ops posted to every page, in order. */
  posted(): ViewOp[] {
    return this.effects.flatMap((effect) =>
      'message' in effect && effect.view === null && 'ops' in effect.message
        ? [...effect.message.ops]
        : [],
    )
  }

  replayed(): ViewState {
    return applyAll(EMPTY_STATE, this.posted())
  }
}
