/** What each statement of a program does, and how it ends: gone through, or left by a `return`, a `break` or a `continue`. */
import type { ModuleDeclaration } from 'acorn'
import { namedValue } from './expressions.ts'
import { taken } from './patterns.ts'
import type { Put } from './patterns.ts'
import type { Run, Signal, Step } from './run.ts'
import { BREAK, CONTINUE, Fn, Returned, Stop, Thrown } from './run.ts'
import { Scope } from './scope.ts'
import type { AnyNode, Of, Statement } from './tree.ts'
import { namesIn } from './tree.ts'
import { asked } from './away.ts'
import { partsOf } from './things.ts'
import { caught, gathered } from './values.ts'

type Does<K extends AnyNode['type']> = (node: Of<K>, scope: Scope, run: Run) => Step<Signal>

/** Whether it is said once for the whole function (`var`). */
const isVar = ({ kind }: Of<'VariableDeclaration'>): boolean => kind.startsWith('v')

/** The names a block says are its own from its first line on; its functions are ready there. */
export function hoisted(body: readonly (Statement | ModuleDeclaration)[], scope: Scope): void {
  for (const statement of body) {
    if ('declarations' in statement && !isVar(statement)) {
      const { declarations, kind } = statement
      for (const { id } of declarations)
        for (const name of namesIn(id)) scope.hoist(name, kind.startsWith('c'))
    } else if ('params' in statement) {
      const node = statement as Of<'FunctionDeclaration'>
      const name = node.id?.name ?? ''
      scope.give(name, new Fn(node, scope, name))
    }
  }
}

/** Puts the first value into names that are said here. */
export const giver =
  (scope: Scope): Put =>
  (target, value) => {
    if ('name' in target) scope.give(target.name, value)
  }

/** Puts it into names that are there. */
const writer =
  (scope: Scope): Put =>
  (target, value) => {
    if ('name' in target) scope.write(target.name, value)
  }

function* declared(node: Of<'VariableDeclaration'>, scope: Scope, run: Run): Step<void> {
  const put = isVar(node) ? writer(scope) : giver(scope)
  for (const { id, init } of node.declarations) {
    if (init === null || init === undefined) {
      if (!isVar(node)) put(id, undefined)
      continue
    }
    const value = yield* namedValue(init, 'name' in id ? id.name : '', scope, run)
    yield* taken(id, value, { run, scope, put })
  }
}

/** One turn of a loop. True where it was the last, by a `break` or a `return`. */
function* turn(body: Statement, scope: Scope, run: Run, left: { by: Signal }): Step<boolean> {
  const rest = run.spend()
  if (rest !== null) yield rest
  const signal = yield* run.deed(body, scope)
  run.comes(undefined)
  if (signal === undefined || signal === CONTINUE) return false
  left.by = signal === BREAK ? undefined : signal
  return true
}

function* over(
  node: Of<'ForOfStatement'> | Of<'ForInStatement'>,
  all: Iterable<unknown>,
  scope: Scope,
  run: Run,
): Step<Signal> {
  const left: { by: Signal } = { by: undefined }
  for (const one of all) {
    const own = new Scope(scope)
    if ('declarations' in node.left) {
      hoisted([node.left], own)
      const id = node.left.declarations[0]?.id
      if (id !== undefined)
        yield* taken(id, one, {
          run,
          scope: own,
          put: isVar(node.left) ? writer(scope) : giver(own),
        })
    } else yield* taken(node.left, one, { run, scope, put: writer(scope) })
    if (yield* turn(node.body, own, run, left)) break
  }
  return left.by
}

function* tried(node: Of<'TryStatement'>, scope: Scope, run: Run): Step<Signal> {
  try {
    return yield* run.deed(node.block, scope)
  } catch (error) {
    if (error instanceof Stop || !node.handler) throw error
    const { param, body } = node.handler
    const own = new Scope(scope)
    if (param) {
      for (const name of namesIn(param)) own.hoist(name, false)
      yield* taken(param, caught(error), { run, scope: own, put: giver(own) })
    }
    return yield* run.deed(body, own)
  }
}

/** What is over as soon as it is come to; a function was made ready as its block began. */
export const AT_ONCE: { readonly [K in AnyNode['type']]?: Signal } = {
  EmptyStatement: undefined,
  FunctionDeclaration: undefined,
  BreakStatement: BREAK,
  ContinueStatement: CONTINUE,
}

export const STATEMENTS: { readonly [K in AnyNode['type']]?: Does<K> } = {
  *ExpressionStatement({ expression }, scope, run) {
    const value = yield* run.alone(expression, scope)
    run.comes('left' in expression && run.wrote === expression.left ? undefined : value)
    return undefined
  },
  *BlockStatement({ body }, scope, run) {
    return yield* run.deeds(body, new Scope(scope))
  },
  *VariableDeclaration(node, scope, run) {
    yield* declared(node, scope, run)
    return undefined
  },
  *IfStatement({ test, consequent, alternate }, scope, run) {
    if (yield* asked(yield* run.value(test, scope))) return yield* run.deed(consequent, scope)
    return alternate ? yield* run.deed(alternate, scope) : undefined
  },
  *ForStatement({ init, test, update, body }, scope, run) {
    let own = new Scope(scope)
    const left: { by: Signal } = { by: undefined }
    if (init && 'declarations' in init) {
      hoisted([init], own)
      yield* declared(init, own, run)
    } else if (init) yield* run.value(init, own)
    // oxlint-disable-next-line no-unmodified-loop-condition -- it is what the names in it hold that changes
    while (!test || (yield* asked(yield* run.value(test, own)))) {
      if (yield* turn(body, own, run, left)) break
      // What a turn has made keeps the names as they were in it.
      own = own.again()
      if (update) yield* run.value(update, own)
    }
    return left.by
  },
  *ForOfStatement(node, scope, run) {
    return yield* over(
      node,
      yield* gathered(yield* run.value(node.right, scope), 'what is gone through'),
      scope,
      run,
    )
  },
  *ForInStatement(node, scope, run) {
    const thing = yield* run.value(node.right, scope)
    return yield* over(
      node,
      partsOf(thing).map(([name]) => name),
      scope,
      run,
    )
  },
  *WhileStatement({ test, body }, scope, run) {
    const left: { by: Signal } = { by: undefined }
    while (yield* asked(yield* run.value(test, scope)))
      if (yield* turn(body, scope, run, left)) break
    return left.by
  },
  *DoWhileStatement({ test, body }, scope, run) {
    const left: { by: Signal } = { by: undefined }
    do {
      if (yield* turn(body, scope, run, left)) break
    } while (yield* asked(yield* run.value(test, scope)))
    return left.by
  },
  *ReturnStatement({ argument }, scope, run) {
    return new Returned(argument ? yield* run.value(argument, scope) : undefined)
  },
  *ThrowStatement(node, scope, run) {
    const value = yield* run.value(node.argument, scope)
    run.at(node)
    throw value instanceof Error ? value : new Thrown(value)
  },
  *TryStatement(node, scope, run) {
    let signal: Signal
    let failed: { readonly error: unknown } | null = null
    try {
      signal = yield* tried(node, scope, run)
    } catch (error) {
      if (error instanceof Stop) throw error
      failed = { error }
    }
    const last = node.finalizer ? yield* run.deed(node.finalizer, scope) : undefined
    if (last !== undefined) return last
    if (failed !== null) throw failed.error
    return signal
  },
  *SwitchStatement({ discriminant, cases }, scope, run) {
    const value = yield* asked(yield* run.value(discriminant, scope))
    const own = new Scope(scope)
    for (const { consequent } of cases) hoisted(consequent, own)
    let from = -1
    for (const [at, { test }] of cases.entries())
      if (from < 0 && test && (yield* run.value(test, own)) === value) from = at
    if (from < 0) from = cases.findIndex(({ test }) => !test)
    for (const { consequent } of from < 0 ? [] : cases.slice(from))
      for (const statement of consequent) {
        const signal = yield* run.deed(statement, own)
        if (signal !== undefined) return signal === BREAK ? undefined : signal
      }
    return undefined
  },
}
