/**
 * localixd's queue as its contract has it (`_ai.localix/queue/*`), for one chat of a driver: it
 * takes the calls the core sent, keeps the queue, answers and tells each change, and sends the
 * first prompt when no turn runs, as the daemon does. What the agent was given is `sent`. A test
 * holds answers back by not calling `run`, and drops the connection with `drop`, or with `down` and
 * `up` to do something in between: what the client says then reaches nobody.
 */
import type { Queue, QueuedPrompt } from '@localix-ai/localixd-sdk'

import type { Driver } from './driver.ts'
import { initResult, pageResult, S, update } from './fixtures.ts'

type Block = QueuedPrompt['prompt'][number]

const PREFIX = '_ai.localix/queue/'

/**
 * How a connection ends and what the chat opens with on the next: what the client missed after its
 * place (`cut`); the whole chat in its place, the daemon holding that place no more (`behind`); or
 * the same from a daemon started again (`restarted`), which has the agent's own history of it, with
 * no word of the prompts' keys and no turn.
 */
type Drop = 'cut' | 'behind' | 'restarted'

type Told = { readonly params: { readonly update: Record<string, unknown> } }

/** A message of the person's as an agent's own history has it. */
function byAgent({ params }: Told): Told[] {
  if (params.update['sessionUpdate'] !== 'user_message') return []
  const { _meta: _key, ...said } = params.update
  return [{ params: { ...params, update: said } }]
}

export class DaemonQueue {
  prompts: QueuedPrompt[] = []
  held: Queue['held'] = undefined
  turn = false
  /** The agent still starts: the first prompt is on its way and not taken. */
  starting = false
  /** Grows each time something makes the queue stand, or a person stops the chat. */
  stands = 100
  /** What the end of the running turn means for the queue: a stop holds it, `now` lets it go on. */
  private stopping: 'no' | 'hold' | 'go' = 'no'
  /** The keys of the prompts the agent was given, in order. */
  readonly sent: string[] = []
  private readonly spent = new Map<string, 'sent' | 'removed'>()
  private seen = 0
  /** Nothing said reaches the client until it connects again, which is given what it missed. */
  private away = false
  /** No connection stands: what is sent is lost. */
  private cut = false
  private missed: string[] = []
  /** Every update of the chat, as it was said. */
  private readonly history: string[] = []

  constructor(readonly driver: Driver) {
    this.seen = driver.sent().length
  }

  get keys(): string[] {
    return this.prompts.map((each) => each.key)
  }

  queue(): Queue {
    return {
      prompts: this.prompts,
      stands: this.stands,
      ...(this.held && this.prompts.length > 0 ? { held: this.held } : {}),
    }
  }

  /** A message to the client: an update it misses is in the page it opens the chat with next. */
  private say(message: string | object): void {
    if (typeof message === 'string') this.history.push(message)
    if (!this.away) this.driver.line(message)
    else if (typeof message === 'string') this.missed.push(message)
  }

  /** Takes every call sent since, answers each, and tells what changed. `lost` is that the
   *  connection is gone by then: the calls arrived, and no word of them comes back. */
  run(lost = false): this {
    if (this.cut) return this
    this.away ||= lost
    for (;;) {
      const fresh = this.driver.sent().slice(this.seen)
      if (fresh.length === 0) return this
      this.seen += fresh.length
      for (const { id, method, params } of fresh) {
        if (method === 'session/cancel') this.stop()
        if (method === undefined || !method.startsWith(PREFIX)) continue
        const result = this.take(method.slice(PREFIX.length), params as Record<string, unknown>)
        this.say({ jsonrpc: '2.0', id, ...result })
        this.tell()
        this.next()
      }
    }
  }

  /** A person stops the chat, on this device or another. */
  stop(): this {
    if (!this.turn) return this.halt()
    this.stopping = 'hold'
    this.stands += 1
    if (this.prompts.length > 0) this.tell()
    return this
  }

  /** Stopped with no turn: a prompt the agent has not taken waits again, and the queue stands. */
  private halt(): this {
    if (this.prompts.length === 0) return this
    this.stands += 1
    this.prompts = this.prompts.map((each) =>
      each.state === 'sending' ? { ...each, state: 'waiting' } : each,
    )
    this.held = { reason: 'cancelled' }
    this.tell()
    return this
  }

  /** Another device lets the queue go on, its agent started by now. */
  resumed(): this {
    this.starting = false
    this.goOn(undefined)
    this.tell()
    this.next()
    return this
  }

  /** The queue goes on by a person's word; one made again (`stands`) that something came after
   *  lets nothing go. */
  private goOn(stands: unknown): boolean {
    if (stands !== undefined && stands !== this.stands) return false
    this.held = undefined
    if (this.stopping === 'hold') this.stopping = 'go'
    return true
  }

  private state(key: string): string | undefined {
    return this.prompts.find((each) => each.key === key)?.state ?? this.spent.get(key)
  }

  private take(what: string, params: Record<string, unknown>): object {
    const key = String(params['key'])
    if (what === 'put') return this.put(key, params)
    if (what === 'resume') {
      this.goOn(params['stands'])
      return { result: {} }
    }
    const each = this.prompts.find((one) => one.key === key && one.state !== 'sending')
    if (what === 'get') {
      const prompt = this.whole.get(key)
      return { result: each ? { prompt, state: each.state } : { state: this.state(key) } }
    }
    if (what === 'remove') {
      if (each) this.leave(key, 'removed')
      return { result: { removed: each !== undefined, state: this.state(key) } }
    }
    if (each) {
      this.prompts = [{ ...each, state: 'waiting' }, ...this.prompts.filter((one) => one !== each)]
      if (this.goOn(params['stands']) && this.turn) this.stopping = 'go'
    }
    return { result: { state: this.state(key) } }
  }

  /** Each prompt's blocks whole: what `get` gives of one told light. */
  readonly whole = new Map<string, readonly Block[]>()

  private put(key: string, params: Record<string, unknown>): object {
    const known = this.state(key)
    if (known !== undefined) return { result: { state: known } }
    const instead = (params['instead'] as string[] | undefined) ?? []
    // Written over a queue that stands, or will once the turn stopped has ended: it goes first.
    const stood = this.held !== undefined || this.stopping === 'hold'
    const first = params['resume'] === true && stood && this.goOn(undefined)
    const at = first ? 0 : this.prompts.findIndex((each) => instead.includes(each.key))
    if (instead.some((old) => !this.keys.includes(old)))
      return {
        error: { code: -32602, message: 'Invalid params', data: { reason: 'it waits no more' } },
      }
    const prompt = params['prompt'] as Block[]
    this.whole.set(key, prompt)
    const each: QueuedPrompt = { key, prompt, at: 1, state: 'waiting' }
    for (const old of instead) this.leave(old, 'removed')
    this.prompts.splice(at === -1 ? this.prompts.length : at, 0, each)
    if (!this.turn && this.held === undefined && this.prompts[0] === each)
      this.prompts[0] = { ...each, state: 'sending' }
    return { result: { state: this.state(key) } }
  }

  private leave(key: string, how: 'sent' | 'removed'): void {
    this.prompts = this.prompts.filter((each) => each.key !== key)
    this.spent.set(key, how)
    if (this.prompts.length === 0) this.held = undefined
  }

  /** Another device takes the prompt `key` out. */
  taken(key: string): void {
    this.leave(key, 'removed')
    this.tell()
  }

  tell(): void {
    this.say({
      jsonrpc: '2.0',
      method: '_ai.localix/queue/changed',
      params: { sessionId: S, queue: this.queue() },
    })
  }

  /** The first prompt goes to the agent, which takes it: its echo, its turn, and the change. */
  private next(): void {
    const [first] = this.prompts
    if (this.turn || this.held !== undefined || !first || first.state === 'unsure') return
    if (first.state !== 'sending') {
      this.prompts = [{ ...first, state: 'sending' }, ...this.prompts.slice(1)]
      this.tell()
    }
    if (this.starting) return
    this.turn = true
    this.sent.push(first.key)
    this.say(
      update({
        sessionUpdate: 'user_message',
        messageId: `m-${first.key}`,
        content: this.whole.get(first.key) ?? first.prompt,
        _meta: { 'ai.localix/prompt': { idempotencyKey: first.key } },
      }),
    )
    this.leave(first.key, 'sent')
    this.tell()
    this.say(update({ sessionUpdate: 'state_update', state: 'running' }))
  }

  /** The turn ends, and the next prompt goes unless the person stopped it or it failed. */
  idle(stopReason = 'end_turn'): this {
    this.say(update({ sessionUpdate: 'state_update', state: 'idle', stopReason }))
    this.turn = false
    const said = stopReason === 'cancelled' || stopReason === 'error' ? stopReason : null
    const reason = this.stopping === 'hold' ? 'cancelled' : this.stopping === 'go' ? null : said
    if (reason !== null && this.stopping === 'no') this.stands += 1
    if (reason !== null && this.prompts.length > 0) {
      this.held = { reason }
      this.tell()
    }
    this.stopping = 'no'
    this.next()
    return this.run()
  }

  /** The connection ends; what was sent and not taken by `run` never came. */
  down(): this {
    if (this.cut) return this
    this.away = true
    this.cut = true
    this.driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    return this
  }

  /** It is made again; the chat opens on it with its queue in the answer. */
  up(how: Drop = 'cut'): this {
    if (!this.cut) return this
    this.greet(how)
    return this.open(how)
  }

  /** It is made again, and the chat's opening is not answered yet. */
  greet(how: Drop = 'cut'): this {
    const { driver } = this
    if (how === 'restarted') {
      this.prompts = this.prompts.map((each) =>
        each.state === 'sending' ? { ...each, state: 'unsure' } : each,
      )
      this.stands += 1000
      if (this.prompts.length > 0) this.held = { reason: 'restarted' }
      this.turn = false
      this.stopping = 'no'
    }
    this.seen = driver.sent().length
    this.away = false
    this.cut = false
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    return this
  }

  /** The chat opens. */
  open(how: Drop = 'cut'): this {
    const { driver } = this
    const told = (how === 'cut' ? this.missed : this.history).map(
      (line) => JSON.parse(line) as Told,
    )
    this.missed = []
    const waits = this.prompts.length > 0
    const { _meta: opened, ...answer } = pageResult(
      how === 'restarted' ? told.flatMap(byAgent) : told,
      { from: how === 'cut' ? 'after' : 'newest' },
    )
    const meta = { ...opened, ...(waits ? { 'ai.localix/queue': this.queue() } : {}) }
    driver.answer('session/resume', { ...answer, _meta: meta })
    return this.run()
  }

  /** The connection ends and is made again. */
  drop(how: Drop = 'cut'): this {
    return this.down().up(how)
  }
}
