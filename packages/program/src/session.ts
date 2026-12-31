/**
 * Programs run one after another over the same things: each is read and checked whole, then done a step at a time, waiting for what takes
 * time where that stands. What one has named at its top the next still knows. Nothing outside is reached but by the functions it is given, and
 * a program that never ends is ended by whoever gave it its time (`goesOn`), which it cannot catch.
 */
import { Bound, Live, Maker } from './given.ts'
import type { Fault } from './check.ts'
import { read } from './check.ts'
import { EXPRESSIONS, PLAIN } from './expressions.ts'
import { standard } from './names.ts'
import { taken } from './patterns.ts'
import type { Run, Signal, Step } from './run.ts'
import { Fn, Returned, Stop, Thrown, Unmet } from './run.ts'
import { Scope } from './scope.ts'
import { AT_ONCE, giver, hoisted, STATEMENTS } from './statements.ts'
import { textOf } from './text.ts'
import { isThing } from './things.ts'
import type { AnyNode, BlockStatement, Statement } from './tree.ts'
import { varsIn } from './tree.ts'
import { askedIn, hasAway } from './away.ts'
import { held } from './ways.ts'

export interface Ports {
  /** How long it takes is counted by this, in milliseconds from any moment. */
  readonly now: () => number
  /** What day and hour it is, as `Date.now()` has it: a program's own `new Date()`. */
  readonly date: () => number
  /** Lets the rest of the page have its turn. */
  readonly rest: () => Promise<unknown>
}

/** What a program came to. */
export interface Outcome {
  /** What its last line is, or what it returned; undefined, nothing. */
  readonly value: unknown
  /** Where and why it ended before its end; null, it was gone through. */
  readonly fault: Fault | null
}

/** So long it runs before the page has a turn, in milliseconds. */
const TURN = 10
/** So often it is looked at how long. */
const LOOKS = 200
/** A line of a program is told whole where it is no longer than this. */
const LONG = 120
/** So deep a program may call itself. */
const DEEP = 150
/** So much one program may make in all, a value as one, and beside that each thing in it and each sixteen letters of a text: what it has let go of counts too. */
const MOST_MADE = 60_000_000

const sizeOf = (value: unknown): number => {
  if (typeof value === 'string') return value.length >> 4
  if (Array.isArray(value)) return value.length
  return isThing(value) ? Object.keys(value).length : 0
}

type Handler<R> = (node: never, scope: Scope, run: Run) => Step<R>

/** One run of one program. */
class Going implements Run {
  private spent = 0
  private since: number
  private deep = 0
  /** What the last statement came to. */
  last: unknown
  private where: AnyNode | null = null
  /** The last call that has come to nothing, and why. */
  private unmet: { readonly at: AnyNode | null; readonly why: string } | null = null
  private left = MOST_MADE
  private isOver = false
  wrote: AnyNode | null = null

  /** `goesOn` throws a `Stop` once nothing more may be begun. */
  constructor(
    private readonly ports: Ports,
    private readonly goesOn: () => void,
  ) {
    this.since = ports.now()
  }

  /** It has come to its end: whatever of it is still held by somebody begins nothing more. */
  ends(): void {
    this.isOver = true
  }

  readonly mayGoOn = (): void => {
    if (this.isOver) throw new Stop('its program has ended')
    this.goesOn()
  }

  readonly made = <T>(value: T): T => {
    this.left -= 1 + sizeOf(value)
    if (this.left < 0)
      throw new Stop('it has made more than there is room for: take less at a time')
    return held(value)
  }

  readonly at = (node: AnyNode): void => void (this.where = node)

  /** The line it was at, and what stands there; of a long one, where a whole program may stand, the very part. */
  placeIn(source: string): { readonly line: number; readonly said: string } {
    const { where } = this
    const line = where?.loc?.start.line ?? 1
    const all = (source.split('\n')[line - 1] ?? '').trim()
    if (all.length <= LONG || where === null) return { line, said: all }
    const part = source.slice(where.start, where.end).replaceAll(/\s+/g, ' ')
    return { line, said: part.length <= LONG ? part : `${part.slice(0, LONG)}…` }
  }

  readonly comes = (value: unknown): void => {
    if (this.deep === 0) this.last = value
  }

  readonly spend = (): Promise<unknown> | null => {
    this.spent += 1
    if (this.spent % LOOKS !== 0) return null
    this.mayGoOn()
    if (this.ports.now() - this.since < TURN) return null
    return this.ports.rest().then(() => void (this.since = this.ports.now()))
  }

  readonly value = function* (this: Going, node: AnyNode, scope: Scope): Step<unknown> {
    const plain = PLAIN[node.type] as ((node: never, scope: Scope, run: Run) => unknown) | undefined
    if (plain !== undefined) return plain(node as never, scope, this)
    return yield* (EXPRESSIONS[node.type] as Handler<unknown>)(node as never, scope, this)
  }.bind(this)

  readonly alone = function* (this: Going, node: AnyNode, scope: Scope): Step<unknown> {
    const value = yield* this.value(node, scope)
    const call = 'argument' in node && !('operator' in node) ? node.argument : node
    if (this.unmet === null || this.unmet.at !== call) return value
    throw new Error(this.unmet.why)
  }.bind(this)

  readonly deed = function* (this: Going, node: Statement, scope: Scope): Step<Signal> {
    if (node.type in AT_ONCE) return AT_ONCE[node.type]
    return yield* (STATEMENTS[node.type] as Handler<Signal>)(node as never, scope, this)
  }.bind(this)

  readonly deeds = function* (this: Going, body: readonly Statement[], scope: Scope): Step<Signal> {
    hoisted(body, scope)
    for (const statement of body) {
      const signal = yield* this.deed(statement, scope)
      if (signal !== undefined) return signal
    }
    return undefined
  }.bind(this)

  readonly call = function* (
    this: Going,
    fn: unknown,
    args: readonly unknown[],
    called: string,
  ): Step<unknown> {
    const rest = this.spend()
    if (rest !== null) yield rest
    if (fn instanceof Fn) return yield* this.own(fn, args)
    // Whatever is no function of the program's own is told what a thing holds, and not where that is.
    const told = args.some((one) => hasAway(one)) ? yield* this.all(args) : args
    if (fn instanceof Bound) return this.made(yield* Bound.called(fn, told, this))
    const given = givenOf(fn)
    if (typeof given !== 'function') throw new TypeError(`\`${called}\` takes a function there`)
    const where = this.where
    this.mayGoOn()
    const came: unknown = Reflect.apply(
      given,
      undefined,
      told.map((one) => this.lent(one)),
    )
    if (!(came instanceof Promise)) return this.met(this.made(came))
    const value: unknown = yield came
    this.since = this.ports.now()
    // What it was lent may have been called meanwhile, and stood elsewhere.
    this.where = where
    return this.met(this.made(value))
  }.bind(this);

  private *all(args: readonly unknown[]): Step<readonly unknown[]> {
    const told: unknown[] = []
    for (const one of args) told.push(yield* askedIn(one))
    return told
  }

  /** What was asked for has not come: that is a no, and where the program was then is kept. */
  private met(value: unknown): unknown {
    if (!(value instanceof Unmet)) return value
    this.unmet = { at: this.where, why: value.why }
    return false
  }

  /** A function of the program's own. */
  private *own(fn: Fn, args: readonly unknown[]): Step<unknown> {
    const { node, scope: around } = Fn.partsOf(fn)
    if (this.deep >= DEEP) throw new RangeError(`it calls itself more than ${DEEP} deep`)
    this.deep += 1
    try {
      const scope = new Scope(around)
      for (const [at, param] of node.params.entries()) {
        const isRest = 'argument' in param
        const given = isRest ? args.slice(at) : args[at]
        yield* taken(isRest ? param.argument : param, given, {
          run: this,
          scope,
          put: giver(scope),
        })
      }
      if (node.expression) return yield* this.value(node.body, scope)
      const { body } = node.body as BlockStatement
      for (const name of varsIn(body)) if (!scope.owns(name)) scope.give(name, undefined)
      const signal = yield* this.deeds(body, scope)
      return signal instanceof Returned ? signal.value : undefined
    } finally {
      this.deep -= 1
    }
  }

  /** A function of the program's as one it was given can call it. */
  private lent(one: unknown): unknown {
    if (one instanceof Fn)
      return (...args: readonly unknown[]) =>
        driven(this.call(one, args, Fn.nameOf(one)), this.mayGoOn)
    if (!isThing(one) || !Object.values(one).some((part) => part instanceof Fn)) return one
    return Object.fromEntries(Object.entries(one).map(([key, value]) => [key, this.lent(value)]))
  }
}

/** What is called where a program calls something it was given. */
const givenOf = (fn: unknown): unknown => {
  if (fn instanceof Maker) return Maker.makesOf(fn).call
  return fn instanceof Live ? Live.reachOf(fn).call : fn
}

/** Goes through it to its end, waiting where it waits. `goesOn` throws where it was ended meanwhile: then not one step more is taken. */
async function driven<T>(steps: Step<T>, goesOn: () => void): Promise<T> {
  let next = steps.next()
  while (!next.done) {
    let came: { readonly value: unknown } | null = null
    let failed: unknown
    try {
      came = { value: await next.value }
      goesOn()
    } catch (error) {
      came = null
      failed = error
    }
    next = came === null ? steps.throw(failed) : steps.next(came.value)
  }
  return next.value
}

const whyOf = (error: unknown): string =>
  error instanceof Thrown
    ? textOf(error.value)
    : error instanceof Error
      ? error.message
      : String(error)

export class Session {
  /** What the programs before have named. */
  private readonly kept: Scope
  /** The one that was begun last. */
  private latest: Going | null = null

  /** `given`: what every program of it has by name, over the language's own. */
  constructor(
    given: Readonly<Record<string, unknown>>,
    private readonly ports: Ports,
  ) {
    const root = new Scope()
    for (const [name, value] of Object.entries({ ...standard(ports.date), ...given }))
      root.give(name, value, true)
    this.kept = new Scope(root)
  }

  /** Runs one. It throws `Refused` for one that is not begun. `goesOn` throws a `Stop` once nothing more of it may be begun. */
  async run(source: string, goesOn: () => void = () => undefined): Promise<Outcome> {
    const { body } = read(source, this.kept.names)
    const going = new Going(this.ports, goesOn)
    this.latest = going
    const scope = new Scope(this.kept)
    const statements = body as readonly Statement[]
    const all = function* (): Step<unknown> {
      for (const name of varsIn(statements)) scope.give(name, undefined)
      hoisted(statements, scope)
      for (const statement of statements) {
        if (statement.type in AT_ONCE) continue
        going.comes(undefined)
        const signal = yield* going.deed(statement, scope)
        if (signal instanceof Returned) return signal.value
      }
      return going.last
    }
    try {
      return { value: await driven(all(), going.mayGoOn), fault: null }
    } catch (error) {
      return { value: undefined, fault: { ...going.placeIn(source), why: whyOf(error) } }
    } finally {
      going.ends()
      // One that is over only once another has begun leaves nothing: that one began without it, and goes on so.
      if (this.latest === going) scope.leave(this.kept)
    }
  }
}

export { Stop, Unmet }
