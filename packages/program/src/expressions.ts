/**
 * What each part of a program that has a value comes to. One that takes its time (a press, an answer waited for) is waited for
 * where it stands, whether the program says `await` or not: what it comes to is what the rest reads.
 */
import { Live, Maker } from './given.ts'
import { keyIn, taken } from './patterns.ts'
import { PAIRS, SIGNS } from './reckon.ts'
import type { Run, Step } from './run.ts'
import { Fn } from './run.ts'
import { Scope } from './scope.ts'
import { table } from './table.ts'
import { numberOf, textOf } from './text.ts'
import type { AnyNode, FunctionNode, Of } from './tree.ts'
import { asked, isAway } from './away.ts'
import { filled } from './things.ts'
import { erase, gathered, isCallable, read, without, write } from './values.ts'
import { held } from './ways.ts'

type Comes<K extends AnyNode['type']> = (node: Of<K>, scope: Scope, run: Run) => Step<unknown>

/** So many things a call is told at once. */
const MOST_ARGS = 20_000

/** What a chain of `?.` comes to from where there is nothing on. */
const NOTHING = Symbol('nothing')

/** The part in the program's own words, short enough for a line. */
function saidOf(node: AnyNode): string {
  if ('name' in node) return node.name
  const inside: { readonly [K in AnyNode['type']]?: (node: never) => string } = {
    MemberExpression: ({ object, property, computed }: Of<'MemberExpression'>) =>
      `${saidOf(object)}${computed ? '[…]' : `.${saidOf(property)}`}`,
    CallExpression: ({ callee }: Of<'CallExpression'>) => `${saidOf(callee)}(…)`,
    ChainExpression: ({ expression }: Of<'ChainExpression'>) => saidOf(expression),
    AwaitExpression: ({ argument }: Of<'AwaitExpression'>) => saidOf(argument),
    ThisExpression: () => 'this',
  }
  const says = inside[node.type] as ((node: AnyNode) => string) | undefined
  return says?.(node) ?? 'it'
}

function* argsOf(all: readonly AnyNode[], scope: Scope, run: Run): Step<unknown[]> {
  const out: unknown[] = []
  for (const one of all) {
    if (!isSpread(one)) out.push(yield* run.value(one, scope))
    else
      for (const each of yield* gathered(
        yield* run.value(one.argument, scope),
        saidOf(one.argument),
      ))
        out.push(each)
  }
  return run.made(out)
}
const SPREAD: ReadonlySet<string> = new Set(['SpreadElement'])
const isSpread = (node: AnyNode): node is Of<'SpreadElement'> => SPREAD.has(node.type)

/** A part of a thing, found once: what is read there and what is put there is of the same thing, by the same name. */
interface Part {
  readonly node: Of<'MemberExpression'>
  readonly of: unknown
  readonly key: unknown
}

function* keyOf(node: Of<'MemberExpression'>, scope: Scope, run: Run): Step<unknown> {
  return node.computed ? yield* run.value(node.property, scope) : saidOf(node.property)
}

function* valueAt({ node, of, key }: Part, run: Run): Step<unknown> {
  run.at(node)
  const value = read(of, key, saidOf(node.object), node.computed)
  // Of a thing that is elsewhere even its length is asked for.
  return value instanceof Promise ? held(yield value) : value
}

function* putAt({ node, of, key }: Part, given: unknown, run: Run): Step<void> {
  run.at(node)
  const value = held(of instanceof Live ? yield* asked(given) : given)
  const done = write(of, key, value, saidOf(node.object))
  if (done instanceof Promise) yield done
  if (of instanceof Live) run.wrote = node
}

/** A thing's part, or what is there to be called: the value it is of, and its name. */
function* memberOf(
  node: Of<'MemberExpression'>,
  scope: Scope,
  run: Run,
): Step<typeof NOTHING | (Part & { readonly value: unknown })> {
  const of = yield* run.value(node.object, scope)
  if (of === NOTHING || (node.optional && (of === null || of === undefined))) return NOTHING
  const part = { node, of, key: yield* keyOf(node, scope, run) }
  return { ...part, value: yield* valueAt(part, run) }
}

/** Where a value is put, before it is known: a part of a thing, or a name. */
function* placeOf(target: AnyNode, scope: Scope, run: Run): Step<Part | AnyNode> {
  if (!('object' in target)) return target
  const node = target as Of<'MemberExpression'>
  const of = yield* run.value(node.object, scope)
  return { node, of, key: yield* keyOf(node, scope, run) }
}

const isPart = (place: Part | AnyNode): place is Part => 'node' in place

function functionOf(node: FunctionNode, scope: Scope, name = ''): Fn {
  const own = node.id?.name
  if (own === undefined) return new Fn(node, scope, name)
  // By its own name it calls itself, and nobody else does.
  const known = new Scope(scope)
  const fn = new Fn(node, known, own)
  known.give(own, fn, true)
  return fn
}

/** A value, a function called by the name it is given to. */
export function* namedValue(node: AnyNode, name: string, scope: Scope, run: Run): Step<unknown> {
  return 'params' in node ? functionOf(node, scope, name) : yield* run.value(node, scope)
}

/** Puts a value where a name or a part of a thing stands. */
function putter(scope: Scope, run: Run) {
  return function* put(target: Part | AnyNode, value: unknown): Step<void> {
    const place = isPart(target) ? target : yield* placeOf(target, scope, run)
    if (isPart(place)) {
      yield* putAt(place, value, run)
      return
    }
    run.at(place)
    scope.write(saidOf(place), value)
  }
}

/** What is there before it is changed. */
function* standing(place: Part | AnyNode, scope: Scope, run: Run): Step<unknown> {
  return isPart(place) ? yield* valueAt(place, run) : yield* run.value(place, scope)
}

/** Whether an assignment that has a condition (`??=`) is made. */
const WHERE: Readonly<Record<string, (value: unknown) => boolean>> = table<
  Record<string, (value: unknown) => boolean>
>({
  '||=': (value) => !value,
  '&&=': Boolean,
  '??=': (value) => value === null || value === undefined,
})
const LOGIC: Readonly<Record<string, (left: unknown) => boolean>> = table<
  Record<string, (left: unknown) => boolean>
>({
  '||': (left) => !left,
  '&&': Boolean,
  '??': (left) => left === null || left === undefined,
})

/** What comes to its value at once. */
export const PLAIN: {
  readonly [K in AnyNode['type']]?: (node: Of<K>, scope: Scope, run: Run) => unknown
} = table<{
  readonly [K in AnyNode['type']]?: (node: Of<K>, scope: Scope, run: Run) => unknown
}>({
  Literal: (node) =>
    node.regex ? new RegExp(node.regex.pattern, node.regex.flags) : (node.bigint ?? node.value),
  Identifier: (node, scope, run) => {
    run.at(node)
    return scope.read(node.name)
  },
  ArrowFunctionExpression: (node, scope) => functionOf(node, scope),
  FunctionExpression: (node, scope) => functionOf(node, scope),
})

export const EXPRESSIONS: { readonly [K in AnyNode['type']]?: Comes<K> } = table<{
  readonly [K in AnyNode['type']]?: Comes<K>
}>({
  *TemplateLiteral({ quasis, expressions }, scope, run) {
    let text = quasis[0]?.value.cooked ?? ''
    for (const [at, part] of expressions.entries())
      text +=
        textOf(yield* asked(yield* run.value(part, scope))) + (quasis[at + 1]?.value.cooked ?? '')
    return run.made(text)
  },
  *MemberExpression(node, scope, run) {
    const found = yield* memberOf(node, scope, run)
    return found === NOTHING ? NOTHING : found.value
  },
  *ChainExpression({ expression }, scope, run) {
    const value = yield* run.value(expression, scope)
    return value === NOTHING ? undefined : value
  },
  *CallExpression(node, scope, run) {
    const { callee } = node
    const said = saidOf(callee)
    const found = 'object' in callee ? yield* memberOf(callee, scope, run) : null
    if (found === NOTHING) return NOTHING
    const fn = found === null ? yield* run.value(callee, scope) : found.value
    if (fn === NOTHING || (node.optional && (fn === null || fn === undefined))) return NOTHING
    if (!isCallable(fn) && !(fn instanceof Maker)) {
      run.at(node)
      if (found === null || fn !== undefined) throw new TypeError(`\`${said}\` is no function`)
      const { object } = callee as Of<'MemberExpression'>
      throw without(found.of, String(found.key), saidOf(object))
    }
    const args = yield* argsOf(node.arguments, scope, run)
    run.at(node)
    if (args.length > MOST_ARGS)
      throw new RangeError(`the list is too long to be told to \`${said}\` at once: \`concat\` it`)
    return yield* run.call(fn, args, said)
  },
  *NewExpression(node, scope, run) {
    const maker = yield* run.value(node.callee, scope)
    const args = yield* argsOf(node.arguments, scope, run)
    run.at(node)
    const make = maker instanceof Maker ? Maker.makesOf(maker).make : undefined
    if (make === undefined)
      throw new TypeError(`nothing is made with \`new ${saidOf(node.callee)}\` here`)
    return run.made(make(...(args as never[])))
  },
  *ArrayExpression({ elements }, scope, run) {
    return yield* argsOf(
      elements.filter((one) => one !== null),
      scope,
      run,
    )
  },
  *ObjectExpression({ properties }, scope, run) {
    const thing: Record<string, unknown> = {}
    for (const part of properties) {
      if ('argument' in part) {
        filled(thing, yield* run.value(part.argument, scope))
        continue
      }
      const key = yield* keyIn(part, { run, scope })
      write(thing, key, yield* namedValue(part.value, key, scope, run), 'the thing')
    }
    return run.made(thing)
  },
  *UnaryExpression({ operator, argument }, scope, run) {
    if (operator.startsWith('delete')) {
      const found = 'object' in argument ? yield* memberOf(argument, scope, run) : NOTHING
      return found === NOTHING || erase(found.of, found.key)
    }
    if (operator.startsWith('typeof') && 'name' in argument && !scope.has(argument.name))
      return 'undefined'
    return SIGNS[operator]?.(yield* asked(yield* run.value(argument, scope)))
  },
  *UpdateExpression({ operator, prefix, argument }, scope, run) {
    const place = yield* placeOf(argument, scope, run)
    const was = numberOf(yield* asked(yield* standing(place, scope, run)))
    const now = operator.startsWith('+') ? was + 1 : was - 1
    yield* putter(scope, run)(place, now)
    return prefix ? now : was
  },
  *BinaryExpression({ operator, left, right }, scope, run) {
    let a = yield* run.value(left, scope)
    let b = yield* run.value(right, scope)
    run.at(left)
    if (isAway(a)) a = yield* asked(a)
    if (isAway(b)) b = yield* asked(b)
    return run.made(PAIRS[operator]?.(a, b))
  },
  *LogicalExpression({ operator, left, right }, scope, run) {
    const value = yield* asked(yield* run.value(left, scope))
    return LOGIC[operator]?.(value) === true ? yield* run.value(right, scope) : value
  },
  *ConditionalExpression({ test, consequent, alternate }, scope, run) {
    const is = yield* asked(yield* run.value(test, scope))
    return yield* run.value(is ? consequent : alternate, scope)
  },
  *AssignmentExpression({ operator, left, right }, scope, run) {
    const put = putter(scope, run)
    const name = 'name' in left ? left.name : ''
    // It is known where before it is known what: `list[at++] = at` and `list[at++] += at` go by the first `at`.
    const place = yield* placeOf(left, scope, run)
    if (operator.length === 1) {
      const value = yield* namedValue(right, name, scope, run)
      if (isPart(place)) yield* put(place, value)
      else yield* taken(place, value, { run, scope, put })
      return value
    }
    const was = yield* asked(yield* standing(place, scope, run))
    const where = WHERE[operator]
    if (where !== undefined && !where(was)) return was
    const given = yield* asked(yield* namedValue(right, name, scope, run))
    const value = where === undefined ? run.made(PAIRS[operator.slice(0, -1)]?.(was, given)) : given
    yield* put(place, value)
    return value
  },
  *SequenceExpression({ expressions }, scope, run) {
    let last: unknown
    for (const one of expressions) last = yield* run.value(one, scope)
    return last
  },
  *AwaitExpression({ argument }, scope, run) {
    return yield* run.value(argument, scope)
  },
})
