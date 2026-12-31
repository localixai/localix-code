/**
 * What a call of the window's `app` tool is called: the apps its program works in, as a person names them ("Use Notes and
 * Reminders"), the program itself to be read as code, and what it says of itself in its first line. The tool's own name says nothing to them.
 */
import { basename } from './paths.ts'

type Input = Readonly<Record<string, unknown>>

/** Where a program names an app: what it opens, and what it gives commands to. */
const NAMED = /(?<![.\w])(?:open|Application)\(\s*(['"`])((?:(?!\1).)+)\1/g

/** What is opened as a person says it: a file by its name, a page by its host, an app by its own. */
function calledOf(opened: string): string {
  if (/^https?:\/\//i.test(opened)) return URL.canParse(opened) ? new URL(opened).host : opened
  return /^(?:\/|~)/.test(opened) ? basename(opened) : opened
}

export function programOf(input: Input): string | null {
  const { program } = input
  return typeof program === 'string' && program.trim() !== '' ? program : null
}

/** The apps of the program, each once, in its order. */
const appsOf = (input: Input): readonly string[] => [
  ...new Set(
    [...(programOf(input) ?? '').matchAll(NAMED)].map(([, , opened = '']) => calledOf(opened)),
  ),
]

/** Whether `title` is that tool's name as a harness writes it. */
export const isAppTool = (title: string): boolean =>
  /^(?:mcp__)?window(?:__|[:/]\s?)app$/i.test(title)

export function appTitle(input: Input): string {
  const [first, second, ...rest] = appsOf(input)
  if (first === undefined) return input['stop'] === true ? 'Stop the program' : 'Use an app'
  if (second === undefined) return `Use ${first}`
  return rest.length === 0
    ? `Use ${first} and ${second}`
    : `Use ${first} and ${rest.length + 1} more`
}

/** The words a program begins with, where its first line is a comment. */
export const appSubject = (input: Input): string =>
  /^\s*\/\/\s*(.+)/.exec(programOf(input) ?? '')?.[1]?.trim() ?? ''
