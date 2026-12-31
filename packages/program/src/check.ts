/**
 * What is wrong with a program before it is begun: what cannot be read, what is not done here, and a name nobody gives. A
 * program refused so has done nothing at all, and all of it is told at once, for whoever wrote it to mend in one go.
 */
import { parse } from 'acorn'

import type { AnyNode, Of, Program } from './tree.ts'
import { kidsOf, namesIn, nodesOf } from './tree.ts'
import { near } from './words.ts'

/** A place in a program, and what is wrong there. */
export interface Fault {
  readonly line: number
  /** The line itself, as it is written; empty where there is none. */
  readonly said: string
  readonly why: string
}

export class Refused extends Error {
  constructor(readonly faults: readonly Fault[]) {
    super(faults.map(({ line, why }) => `line ${line}: ${why}`).join('\n'))
  }
}

/** What is not done here, and what to write instead. */
const NOT_HERE: { readonly [K in AnyNode['type']]?: string } = {
  ClassDeclaration: 'no classes here: a function or a plain object does',
  ClassExpression: 'no classes here: a function or a plain object does',
  ImportDeclaration: 'nothing is imported: all there is, is given',
  ImportExpression: 'nothing is imported: all there is, is given',
  ExportNamedDeclaration: 'nothing is exported: `print` what is to be told',
  ExportDefaultDeclaration: 'nothing is exported: `print` what is to be told',
  LabeledStatement: 'no labels here: leave a loop in a loop by a `return` from a function',
  WithStatement: 'no `with` here',
  YieldExpression: 'no generators here: a list does',
  TaggedTemplateExpression: 'no tagged texts here',
  ThisExpression: 'there is no `this` here: name the thing itself',
  Super: 'no classes here: a function or a plain object does',
  MetaProperty: 'there is no such thing here',
  DebuggerStatement: 'nobody looks in from a debugger here',
}

const lineOf = (node: AnyNode): number => node.loc?.start.line ?? 1

/** Whether a name is read there, and is not only what a part of a thing is called. */
function isRead(node: Of<'Identifier'>, by: AnyNode | null): boolean {
  if (by === null) return true
  if ('property' in by && by.property === node) return (by as Of<'MemberExpression'>).computed
  // Whether there is such a name is what that asks.
  if ('prefix' in by && by.operator.startsWith('typeof')) return false
  if ('key' in by && by.key === node)
    return (by as Of<'Property'>).computed || (by as Of<'Property'>).shorthand
  return true
}

/** The names a node says that are its program's own from then on. */
function saidBy(node: AnyNode): readonly string[] {
  if ('declarations' in node) return node.declarations.flatMap(({ id }) => namesIn(id))
  if ('params' in node) return [...node.params.flatMap(namesIn), ...(node.id ? [node.id.name] : [])]
  if ('param' in node && node.param) return namesIn(node.param)
  // It is refused as a class: that its name is nobody's need not be said as well.
  return 'superClass' in node && node.id ? [node.id.name] : []
}

/** The names of a program, each where it is read, and all it says itself. */
function namesOf(program: Program) {
  const said = new Set<string>(['undefined', 'NaN', 'Infinity'])
  const reads: Of<'Identifier'>[] = []
  const walk = (node: AnyNode, by: AnyNode | null): void => {
    if (isIdentifier(node)) {
      if (isRead(node, by)) reads.push(node)
      return
    }
    for (const name of saidBy(node)) said.add(name)
    for (const kid of kidsOf(node)) walk(kid, node)
  }
  walk(program, null)
  return { said, reads }
}
const IDENTIFIER: ReadonlySet<string> = new Set(['Identifier'])
const isIdentifier = (node: AnyNode): node is Of<'Identifier'> => IDENTIFIER.has(node.type)

/** What is not done here, of all that is written. */
function notHere(program: Program): readonly (readonly [AnyNode, string])[] {
  return [...nodesOf(program)].flatMap((node) => {
    const all = [NOT_HERE[node.type]]
    if ('generator' in node && node.generator) all.push('no generators here: a list does')
    if ('kind' in node && ['get', 'set'].includes(node.kind))
      all.push('no getters here: a plain value does')
    return all.flatMap((why) => (why === undefined ? [] : [[node, why] as const]))
  })
}

/** The names it reads that nobody gives, each once. */
function unknown(
  program: Program,
  given: readonly string[],
): readonly (readonly [AnyNode, string])[] {
  const { said, reads } = namesOf(program)
  const met = new Set<string>([...said, ...given])
  return reads.flatMap((node) => {
    const { name } = node
    if (met.has(name)) return []
    met.add(name)
    const meant = near(name, [...given, ...said])
    return [
      [
        node,
        `there is no \`${name}\` here${meant === null ? '' : `: \`${meant}\` is meant`}`,
      ] as const,
    ]
  })
}

/** The program read; `Refused`, with all that is wrong. `given`: the names it has besides its own. */
export function read(source: string, given: readonly string[]): Program {
  const lines = source.split('\n')
  const at = (line: number, why: string): Fault => ({
    line,
    said: (lines[line - 1] ?? '').trim(),
    why,
  })
  let program: Program
  try {
    program = parse(source, {
      ecmaVersion: 'latest',
      sourceType: 'script',
      locations: true,
      allowAwaitOutsideFunction: true,
      allowReturnOutsideFunction: true,
    })
  } catch (error) {
    const { loc, message } = error as SyntaxError & { loc?: { line: number } }
    throw new Refused([
      at(
        loc?.line ?? 1,
        `it cannot be read as JavaScript: ${message.replace(/ \(\d+:\d+\)$/, '')}`,
      ),
    ])
  }
  const faults = [...notHere(program), ...unknown(program, given)].map(([node, why]) =>
    at(lineOf(node), why),
  )
  if (faults.length > 0) throw new Refused(faults.toSorted((a, b) => a.line - b.line))
  return program
}
