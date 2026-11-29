/**
 * A test driver for the core: holds its state, feeds it events and wire lines, answers the
 * requests it sent by their method, and keeps every effect. `replayed()` applies every op the
 * core posted to every page, in order, to the empty state (S11).
 */
import type { CoreIntent, ViewOp, ViewState } from '@localix-acp/contracts'
import { sessionId, viewId } from '@localix-acp/contracts'
import { applyAll, EMPTY_STATE } from '@localix-acp/view'

import type { Effect, HostEvent, Persisted } from '../../src/api.ts'
import type { CoreState } from '../../src/client.ts'
import { init, step, viewOf } from '../../src/client.ts'
import { initResult, LIST_RESULT, S } from './fixtures.ts'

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

export interface Sent {
  readonly jsonrpc?: string
  readonly id?: number | string
  readonly method?: string
  readonly params?: Record<string, unknown>
  readonly result?: unknown
  readonly error?: { readonly code: number }
}

export class Driver {
  state: CoreState
  readonly effects: Effect[] = []
  now = 1_000_000

  constructor(persisted: Persisted | null = null) {
    const first = init({ client: { name: 'test', version: '0.0.0' } }, persisted, this.now)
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

  line(line: string | object): readonly Effect[] {
    const text = typeof line === 'string' ? line : JSON.stringify(line)
    return this.event({ kind: 'data', chunk: `${text}\n` })
  }

  intent(intent: CoreIntent, view = VIEW): readonly Effect[] {
    return this.event({ kind: 'intent', view, intent })
  }

  /** Every wire message the core sent, parsed. */
  sent(): Sent[] {
    return this.effects.flatMap((effect) =>
      'line' in effect ? [JSON.parse(effect.line) as Sent] : [],
    )
  }

  last(method: string): Sent | undefined {
    return this.sent().findLast((message) => message.method === method)
  }

  count(method: string): number {
    return this.sent().filter((message) => message.method === method).length
  }

  answer(method: string, result: unknown): readonly Effect[] {
    const request = this.last(method)
    if (request?.id === undefined) throw new Error(`no ${method} was sent`)
    return this.line({ jsonrpc: '2.0', id: request.id, result })
  }

  fail(method: string, code: number, message: string, data: unknown = null): readonly Effect[] {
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
    return this.effects.filter((effect) => effect.kind === kind)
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
