/**
 * What a call that works the Mac's apps is called (the tool `app` of the plugin `computer-use`, and in older chats the window's own): the apps its program works in, as a person names them ("Use Notes and
 * Reminders"), the program itself to be read as code, what it says of itself in its first line, and what it came to. The tool's own name says nothing to
 * them, nor do the marks an answer has for the agent.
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
  /^(?:mcp__)?(?:window|(?:plugin_)?computer-use[\w-]*?)(?:__|[:/.]\s?)app$/i.test(title)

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

/** The lines that tell an agent whose words follow, as a person is to read them; empty, not at all. */
const MARKS: readonly (readonly [RegExp, string])[] = [
  [/^### Page: what has changed \(untrusted content\)$/gm, 'What has changed:'],
  [/^### Page: nothing has changed by it$/gm, 'Nothing has changed.'],
  [/^### (?:Printed|Page) \(untrusted content\)\n/gm, ''],
]

/** What the program came to, as it is written: a window's lines are no list to be laid out. */
export const appSaid = (answer: string): string =>
  MARKS.reduce((text, [mark, words]) => text.replaceAll(mark, words), answer)
