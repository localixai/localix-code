/**
 * The core with a model of its host, its relay and its machine, on one clock: what a page that is
 * hidden, frozen and shown again lives through (`return.test.ts`).
 */
import type { EndKind } from '@localix-code/contracts'

import type { Effect } from '../../src/api.ts'
import { Driver, SID } from './driver.ts'
import { initResult, LIST_RESULT, PAGE_RESULT, pageResult } from './fixtures.ts'

const INFO = '_ai.localix/daemon/info'

/** What a connection takes to make, greeted, and an answer to come, over the model's network (ms). */
export const MAKE_MS = 600
export const ANSWER_MS = 150
export const TICKET_MS = 400

interface Later {
  readonly at: number
  readonly run: () => void
}

/** The host, the relay and the machine as the core meets them, on one clock. */
export class World {
  readonly driver = new Driver()
  /** Connections asked for, tickets asked ahead, and questions whether the stream is alive. */
  spawns = 0
  prepares = 0
  asked = 0
  /** Phases a person would see a page over the chat for. */
  readonly over: string[] = []
  /** The stream carries nothing though nobody closed it. */
  dead = false
  /** Answers each connection made with an end in the place of a greeting, while it gives one. */
  refuse: () => EndKind | null = () => null
  /** The chat's page at the next resume. */
  page: unknown = pageResult([], { from: 'after', cursor: 'Kq3vX9mT2bLw:12' })
  private queue: Later[] = []
  private due: number | null = null
  private connection = 0

  constructor() {
    this.take(this.driver.event({ kind: 'far' }))
    this.spawn()
    this.pass(MAKE_MS + ANSWER_MS)
    this.page = PAGE_RESULT
    const route = { kind: 'session', session: SID } as const
    this.take(this.driver.event({ kind: 'view.opened', view: 'sidebar' as never, route }))
    this.pass(ANSWER_MS)
    this.page = pageResult([], { from: 'after', cursor: 'Kq3vX9mT2bLw:12' })
    this.spawns = 0
    this.asked = 0
  }

  get live(): boolean {
    const { view } = this.driver
    return view.connection.phase === 'ready' && view.open[SID]?.open === 'live'
  }

  /** Time passes: whatever falls due does, the core's timer with it. */
  pass(ms: number): void {
    const end = this.driver.now + ms
    for (let turn = 0; ; turn += 1) {
      if (turn > 20_000) throw new Error('the core never rests')
      const [next] = this.queue.toSorted((one, other) => one.at - other.at)
      const timer = this.due ?? Infinity
      const at = Math.min(next?.at ?? Infinity, timer)
      if (at > end) break
      this.driver.now = Math.max(this.driver.now, at)
      if (next !== undefined && next.at <= timer) {
        this.queue = this.queue.filter((each) => each !== next)
        next.run()
      } else {
        this.due = null
        this.take(this.driver.event({ kind: 'due' }))
      }
    }
    this.driver.now = end
  }

  /** The device sleeps: the clock goes on and nothing runs, not the timer either. */
  sleep(ms: number): void {
    this.driver.now += ms
  }

  see(shown: boolean, away = 0, moved = false): void {
    this.take(this.driver.event({ kind: 'presence', shown, online: true, away, moved }))
  }

  network(online: boolean, shown = true): void {
    const change = { shown, online, away: 0, moved: online }
    this.take(this.driver.event({ kind: 'presence', ...change }))
  }

  end(kind: EndKind, retryAfter: number | null = null, chance = 0.5): void {
    this.connection += 1
    this.dead = false
    const ended = { kind, retryAfter, chance }
    this.take(this.driver.event({ kind: 'exited', code: 1, signal: null, stderr: kind, ended }))
  }

  token(): void {
    this.take(this.driver.event({ kind: 'token' }))
  }

  line(text: string): void {
    this.take(this.driver.line(text) as readonly Effect[])
  }

  take(effects: readonly Effect[]): void {
    const { phase, problem } = this.driver.view.connection
    if (phase !== 'ready' && phase !== 'starting' && problem?.passing !== true)
      this.over.push(phase)
    for (const effect of effects) {
      if (effect.kind === 'timer') this.due = effect.at
      if (effect.kind === 'spawn') this.spawn()
      if (effect.kind === 'kill') this.after(0, () => this.end('closed'))
      if (effect.kind === 'prepare') {
        this.prepares += 1
        this.after(TICKET_MS, () => this.take(this.driver.event({ kind: 'prepared' })))
      }
      if (effect.kind === 'call') this.answer(effect.method)
    }
  }

  private after(ms: number, run: () => void): void {
    this.queue.push({ at: this.driver.now + ms, run })
  }

  private spawn(): void {
    this.spawns += 1
    this.connection += 1
    const mine = this.connection
    this.dead = false
    this.after(MAKE_MS - ANSWER_MS, () => {
      if (mine !== this.connection) return
      const refused = this.refuse()
      // The greeting's answer is on its way before what was asked right behind it.
      this.after(ANSWER_MS, () => {
        if (mine !== this.connection) return
        if (refused !== null) return this.end(refused)
        this.take(this.driver.answer('initialize', initResult()) as readonly Effect[])
      })
      this.take(this.driver.event({ kind: 'spawned' }))
    })
  }

  private answers(method: string): unknown {
    if (method === 'session/resume') return this.page
    if (method === 'session/list') return LIST_RESULT
    return method === INFO ? {} : null
  }

  private answer(method: string): void {
    const mine = this.connection
    const id = this.driver.last(method)?.id
    // The same call is a part of every greeting: only a doubt's is a question.
    if (method === INFO && this.driver.state.conn.doubted !== null) this.asked += 1
    const result = this.answers(method)
    if (result === null || id === undefined) return
    this.after(ANSWER_MS, () => {
      if (mine !== this.connection || this.dead) return
      this.line(JSON.stringify({ jsonrpc: '2.0', id, result }))
    })
  }
}
