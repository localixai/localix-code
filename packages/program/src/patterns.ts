/** What a value is taken apart into: `const { name, rows: [first] = [] } = …`, the same for a function's own names. */
import type { Run, Step } from './run.ts'
import type { AnyNode, Of } from './tree.ts'
import type { Scope } from './scope.ts'
import { textOf } from './text.ts'
import { filled, partsOf } from './things.ts'
import { gathered, read } from './values.ts'

/** Puts a value where one name, or one place of a thing, stands. */
export type Put = (target: AnyNode, value: unknown) => Step<void> | void

type Takes<K extends AnyNode['type']> = (
  node: Of<K>,
  value: unknown,
  at: { readonly run: Run; readonly scope: Scope; readonly put: Put },
) => Step<void>

const TAKES: { readonly [K in AnyNode['type']]?: Takes<K> } = {
  *AssignmentPattern({ left, right }, value, at) {
    const given = value === undefined ? yield* at.run.value(right, at.scope) : value
    yield* taken(left, given, at)
  },
  *ArrayPattern({ elements }, value, at) {
    const all = [...(yield* gathered(value, 'what is taken apart'))]
    for (const [i, part] of elements.entries()) {
      if (part === null) continue
      const isRest = 'argument' in part
      yield* taken(isRest ? part.argument : part, isRest ? all.slice(i) : all[i], at)
    }
  },
  *ObjectPattern({ properties }, value, at) {
    const met = new Set<string>()
    for (const part of properties) {
      if ('argument' in part) {
        const rest = partsOf(value).filter(([key]) => !met.has(key))
        yield* taken(part.argument, filled({}, Object.fromEntries(rest)), at)
        continue
      }
      const key = yield* keyIn(part, at)
      met.add(key)
      yield* taken(part.value, read(value, key, 'what is taken apart'), at)
    }
  },
}

/** The name a part of a thing is by: as it is written, or as it is worked out (`[key]`). */
export function* keyIn(
  node: { readonly key: AnyNode; readonly computed: boolean },
  { run, scope }: { readonly run: Run; readonly scope: Scope },
): Step<string> {
  if (!node.computed && 'name' in node.key) return node.key.name
  return textOf(yield* run.value(node.key, scope))
}

/** Takes `value` apart as `pattern` says, each part put where it goes. */
export function* taken(
  pattern: AnyNode,
  value: unknown,
  at: Parameters<Takes<'Identifier'>>[2],
): Step<void> {
  const takes = TAKES[pattern.type] as Takes<never> | undefined
  if (takes !== undefined) {
    yield* takes(pattern as never, value, at)
    return
  }
  const puts = at.put(pattern, value)
  if (puts !== undefined) yield* puts
}
