/**
 * A program as its parser gives it: the nodes by what they are, and a walk over all of them. What a table of handlers is keyed
 * by, so that a kind of node with no handler is one the program is refused for before it begins.
 */
import type { AnyNode, Statement } from 'acorn'

export type { AnyNode, Statement } from 'acorn'
export type { BlockStatement, Function as FunctionNode, Program } from 'acorn'

/** The node of that kind. */
export type Of<K extends AnyNode['type']> = Extract<AnyNode, { type: K }>

const isNode = (value: unknown): value is AnyNode =>
  typeof value === 'object' && value !== null && 'type' in value && 'start' in value

/** What stands right in a node, in its order. */
export function kidsOf(node: AnyNode): readonly AnyNode[] {
  const all: AnyNode[] = []
  for (const value of Object.values(node) as unknown[]) {
    if (Array.isArray(value)) all.push(...value.filter(isNode))
    else if (isNode(value)) all.push(value)
  }
  return all
}

/** Every node of it, from the top; `into`: whether what stands in one is looked at as well. */
export function* nodesOf(
  node: AnyNode,
  into: (node: AnyNode) => boolean = () => true,
): Generator<AnyNode> {
  yield node
  if (!into(node)) return
  for (const kid of kidsOf(node)) yield* nodesOf(kid, into)
}

/** The names a pattern gives (`{ a, b: [c] = [] }`). */
export function namesIn(pattern: AnyNode): readonly string[] {
  const inside: { readonly [K in AnyNode['type']]?: (node: never) => readonly (AnyNode | null)[] } =
    {
      ObjectPattern: (node: Of<'ObjectPattern'>) => node.properties,
      Property: (node: Of<'Property'>) => [node.value],
      ArrayPattern: (node: Of<'ArrayPattern'>) => node.elements,
      AssignmentPattern: (node: Of<'AssignmentPattern'>) => [node.left],
      RestElement: (node: Of<'RestElement'>) => [node.argument],
    }
  const parts = inside[pattern.type] as ((node: AnyNode) => readonly (AnyNode | null)[]) | undefined
  if (parts === undefined) return 'name' in pattern ? [pattern.name] : []
  return parts(pattern).flatMap((part) => (part === null ? [] : namesIn(part)))
}

/** Whether a node is a function of the program's, whose names are its own. */
const isFunction = (node: AnyNode): boolean => 'params' in node

/** The names that stand for the whole of a function's body, wherever in it a `var` says them. */
export const varsIn = (body: readonly (Statement | AnyNode)[]): readonly string[] =>
  body.flatMap((statement) =>
    [...nodesOf(statement, (node) => !isFunction(node))].flatMap((node) =>
      'declarations' in node && node.kind.startsWith('v')
        ? node.declarations.flatMap(({ id }) => namesIn(id))
        : [],
    ),
  )
