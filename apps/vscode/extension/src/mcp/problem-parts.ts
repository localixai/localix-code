/**
 * The `problems` tool's answer, with no editor: TypeScript's own answers as problems, put in the
 * place of what the editor last heard from it, and what the answer says of the files it is about.
 */
import type { Problem, Severity } from '../context/problems-text.ts'
import type { Found } from '../context/typescript-found.ts'
import { TYPESCRIPT_SOURCE } from '../context/typescript-found.ts'

/** What the server's word for how bad a thing is means here. */
const SEVERITIES: Readonly<Record<string, Severity>> = {
  error: 'error',
  warning: 'warning',
  suggestion: 'hint',
  message: 'info',
}

export const problemOf = (path: string, found: Found): Problem => ({
  path,
  line: found.line,
  column: found.column,
  severity: SEVERITIES[found.category] ?? 'error',
  message: found.message,
  source: found.code === 0 ? TYPESCRIPT_SOURCE : `${TYPESCRIPT_SOURCE} ${found.code}`,
})

const isTypescript = ({ source }: Problem): boolean =>
  source === TYPESCRIPT_SOURCE || source?.startsWith(`${TYPESCRIPT_SOURCE} `) === true

/** The editor's problems with TypeScript's old word on the files just asked replaced by its new. */
export function withAnswers(
  heard: readonly Problem[],
  asked: ReadonlyMap<string, readonly Problem[]>,
): readonly Problem[] {
  const kept = heard.filter((one) => !(asked.has(one.path) && isTypescript(one)))
  return [...kept, ...[...asked.values()].flat()]
}

/** The files an answer is of, by their paths. */
export interface Looked {
  readonly files: readonly string[]
  /** Those that use what the changed ones declare. */
  readonly users: readonly string[]
  /** Whether there may be more of those. */
  readonly more: boolean
  /** Those of `files` the person has typed in and not saved. */
  readonly unsaved: readonly string[]
  /** Whether everything the editor has heard was asked for, not one file. */
  readonly whole: boolean
}

/** What the answer says of how sure it is. */
export function notes({ files, users, more, unsaved, whole }: Looked): readonly string[] {
  const used = [
    ...(users.length > 0 ? [`and what uses it: ${users.join(', ')}`] : []),
    ...(more
      ? ["more files use it than there was time for: the project's own check reads all"]
      : []),
  ]
  const now = [files.length === 0 ? 'none' : files.join(', '), ...used].join('; ')
  const others = '; any other file as the editor last heard of it'
  return [
    ...(whole || used.length > 0 ? [`(looked at now: ${now}${whole ? others : ''})`] : []),
    ...unsaved.map(
      (path) =>
        `(${path}: of what the person has typed there and not saved; the file on disk is older)`,
    ),
  ]
}
