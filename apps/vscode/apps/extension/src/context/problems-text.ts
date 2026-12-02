/**
 * The problems a prompt carries, as text, pure: one line per diagnostic (`file:line:col`,
 * severity, message, source), errors first, bounded by a count and a size so a workspace with
 * thousands of warnings does not flood the agent; the text says how many were left out.
 */

const SEVERITIES = ['error', 'warning', 'info', 'hint'] as const
export type Severity = (typeof SEVERITIES)[number]

export interface Problem {
  /** As the agent should read it: relative to the workspace when inside it. */
  readonly path: string
  /** 1-based. */
  readonly line: number
  readonly column: number
  readonly severity: Severity
  readonly message: string
  readonly source: string | null
}

const MAX_PROBLEMS = 200
const MAX_PROBLEM_BYTES = 32 * 1024

export interface ProblemsText {
  readonly text: string
  readonly shown: number
  readonly left: number
}

function rank(problem: Problem): number {
  return SEVERITIES.indexOf(problem.severity)
}

function compare(a: Problem, b: Problem): number {
  return rank(a) - rank(b) || a.path.localeCompare(b.path) || a.line - b.line || a.column - b.column
}

function problemLine(problem: Problem): string {
  const source = problem.source === null ? '' : ` [${problem.source}]`
  const message = problem.message.replaceAll(/\s*\n\s*/g, ' ')
  return `${problem.path}:${problem.line}:${problem.column} ${problem.severity}: ${message}${source}`
}

/** The problems as lines, within `maxCount` entries and `maxBytes` of text. */
export function problemsText(
  problems: readonly Problem[],
  maxCount: number = MAX_PROBLEMS,
  maxBytes: number = MAX_PROBLEM_BYTES,
): ProblemsText {
  if (problems.length === 0) return { text: 'No problems.', shown: 0, left: 0 }
  const lines: string[] = []
  let bytes = 0
  for (const problem of problems.toSorted(compare)) {
    if (lines.length >= maxCount) break
    const line = problemLine(problem)
    const size = Buffer.byteLength(line, 'utf8') + 1
    if (bytes + size > maxBytes) break
    lines.push(line)
    bytes += size
  }
  const left = problems.length - lines.length
  const tail = left > 0 ? [`(${left} more left out)`] : []
  return { text: [...lines, ...tail].join('\n'), shown: lines.length, left }
}
