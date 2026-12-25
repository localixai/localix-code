/**
 * What a permission ask says of itself: a short question ("Run this command?") and the whole of
 * what it would do, a command or the files it changes, then every other argument the call was
 * given. The tool's own name always stands in the title or first under it. The chat's card shows
 * both (`dock/permission-ask.tsx`), and a system notice that offers the answer says the same
 * (`workspace/notice-answers.ts`), so what is allowed from either was read whole.
 */
import type { Ask, DiffFile, ItemId, SessionView, ToolItem } from '@localix-code/contracts'

import { besideFiles } from './ask-files.ts'
import { basename, relativeTo } from './paths.ts'
import { KIND_FACES, toolDetail } from './tool-face.ts'
import { givesCommand, inputCommand, inputFields, namesSubject } from './tool-input.ts'
import { windowSummary, windowTitle } from './window-face.ts'

type PermissionAsk = Extract<Ask, { kind: 'permission' }>

/** The call an ask is about; null when it names none, or none the chat holds. */
function askTool(session: SessionView, id: ItemId | null): ToolItem | null {
  if (id === null) return null
  const item = session.items.find((entry) => entry.id === id)
  return item && 'status' in item ? item : null
}

/** The files a call would change, from its diffs. */
function changedFiles(tool: ToolItem | null): readonly DiffFile[] {
  if (!tool) return []
  return tool.body.flatMap((body) => ('files' in body ? body.files : []))
}

/** Where a changed file came from, when that is not where it lands; else null. */
export const sourceOf = ({ from, path }: DiffFile): string | null =>
  from && from !== path ? from : null

/** A changed file in words, in `cwd`'s terms: its path, a moved one's after where it was, a
 *  deleted one's after that word. */
export function fileWords(file: DiffFile, cwd: string | null): string {
  const from = sourceOf(file)
  const path = relativeTo(file.path, cwd)
  if (file.op === 'delete') return `delete ${path}`
  return from === null ? path : `${relativeTo(from, cwd)} → ${path}`
}

const LONG_TITLE = 72

/** Whether a call that runs a command is titled by the command itself. */
const isCommandTitle = (title: string, tool: ToolItem | null): boolean =>
  tool?.tool === 'execute' && !title.endsWith('?') && !/^Run\s/i.test(title)

/** Whether a title is a command or a long payload rather than a short question. */
function isPayloadTitle(title: string, detail: string, tool: ToolItem | null): boolean {
  if (title.includes('\n') || title.length > LONG_TITLE) return true
  return detail === '' && isCommandTitle(title, tool)
}

/** Whether `detail`, what the call is about, is the command it runs. */
function isCommand(tool: ToolItem | null, detail: string, cwd: string): boolean {
  if (tool?.tool !== 'execute') return false
  if (tool.body.some((body) => 'command' in body && body.command === detail)) return true
  const command = inputCommand(tool.input)
  return command !== null && relativeTo(command, cwd) === detail
}

const BETWEEN = /^(?:[\s,`'"]|\band\b)*$/

/** Whether the title says nothing beside the `shown` words but the verb of the call's own kind
 *  ("Edit a.ts and b.ts"), or is the command itself, cut short. The title of a call of no kind is
 *  its tool's name, which no subject says for it. */
function onlySays(title: string, shown: readonly string[], command: string | null, tool: ToolItem) {
  if (tool.tool === 'other') return false
  const { verb } = KIND_FACES[tool.tool]
  const bare = title.toLowerCase().startsWith(`${verb.toLowerCase()} `)
    ? title.slice(verb.length).trim()
    : title
  if (command?.startsWith(bare.replace(/(?:…|\.\.\.)$/, ''))) return true
  const left = shown
    .toSorted((one, other) => other.length - one.length)
    .reduce((rest, words) => rest.replace(words, () => ''), bare)
  return left !== bare && BETWEEN.test(left)
}

/** Whether the title is the command, with nothing after it but a note in brackets ("ls [in /etc]").
 *  A sentence that quotes the command does not say it: it may say that it is not run. */
function holds(title: string, command: string): boolean {
  const words = title.replace(/^(?:Run\s+)?[`'"]?/i, '')
  return words.startsWith(command) && /^[`'"]?(?:\s+[[(].*)?$/s.test(words.slice(command.length))
}

/** The titles a request gets on its way when its agent gave it none. */
const UNNAMED = /^(?:permission(?: requested)?)?$/i

interface AskCopy {
  readonly title: string
  /** The agent's title where it gave way to the question; it stands first in the body. */
  readonly head: string
  /** The call's subject, and whether `head` gives it already. */
  readonly detail: string
  readonly held: boolean
  /** The call is named: by the ask, or by its own title. */
  readonly named: boolean
  /** The title says the `action` of a `window` call. */
  readonly does: boolean
}
const PLAIN = { head: '', held: false, does: false }

/** The question asked in a title's place, by the call's kind. */
function questionOf(tool: ToolItem | null, files: number): string {
  if (tool === null) return 'Allow this?'
  const { verb, unit } = KIND_FACES[tool.tool]
  return files > 1 ? `${verb} ${files} ${unit}s?` : `${verb} this ${unit}?`
}

/** What the ask is titled: the agent's words, else the call's own title. */
function titleOf(ask: PermissionAsk, tool: ToolItem | null): string {
  const asked = ask.title.trim()
  return (UNNAMED.test(asked) && tool?.title.trim()) || asked
}

/** A short question for the header, and what the ask is about. The agent's title stays, in the
 *  header or first in the body, unless the words under the question say all of it. */
function askCopy(
  ask: PermissionAsk,
  tool: ToolItem | null,
  cwd: string,
  files: readonly DiffFile[],
): AskCopy {
  const detail = tool ? toolDetail(tool, cwd) : ''
  const title = titleOf(ask, tool)
  // A `window` call is named by what it does, not by the tool's own name.
  const does = tool && windowTitle(tool.title, tool.input) && windowTitle(title, tool.input)
  if (does) return { ...PLAIN, title: `${does}?`, detail, does: true, named: true }
  const named = !UNNAMED.test(title)
  const command = isCommand(tool, detail, cwd) ? detail : null
  const shown = [detail, ...files.map((file) => relativeTo(file.path, cwd))]
    .filter((words) => words !== '')
    .flatMap((words) => [`${cwd}/${words}`, words])
  const said = title !== '' && tool !== null && onlySays(title, shown, command, tool)
  if (title !== '' && !said && !isPayloadTitle(title, detail, tool))
    return { ...PLAIN, title, detail, named }
  const question = questionOf(tool, files.length)
  if (said) return { ...PLAIN, title: question, detail, named }
  const held = command !== null && holds(title, command)
  return { ...PLAIN, title: question, head: title, detail, held, named }
}

/** Whether `text` holds `words` whole, not as a piece of a longer name. */
function hasWords(text: string, words: string): boolean {
  const at = text.indexOf(words)
  return at >= 0 && !/[\w-]/.test(`${text[at - 1] ?? ''}${text[at + words.length] ?? ''}`)
}

/** The call's own title where the ask was put in other words that do not say it: the tool's name,
 *  or the verb of what it does to a file. Empty where the ask, or what it is about, says it. */
function ownTitle(tool: ToolItem, cwd: string, files: readonly DiffFile[], copy: AskCopy): string {
  const { title, head, detail, does } = copy
  const own = tool.title.trim()
  if (does || UNNAMED.test(own) || hasWords(title, own) || hasWords(head, own)) return ''
  const command = isCommand(tool, detail, cwd) ? detail : null
  const paths = files.flatMap(({ path }) => [path, relativeTo(path, cwd), basename(path)])
  const shown = [detail, ...paths].filter((words) => words !== '')
  const { verb } = KIND_FACES[tool.tool]
  const verbSaid = command !== null || hasWords(title.toLowerCase(), verb.toLowerCase())
  return verbSaid && onlySays(own, shown, command, tool) ? '' : own
}

type Field = readonly [name: string, value: unknown]

/** A field's value on its line; the further lines of a longer one are set in under its name, so
 *  none reads as a field of its own. */
function valueOf(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text.replaceAll('\n', '\n  ')
}

/** A field as `name: value`; the steps of a `window` call are a line each. */
const lineOf = ([name, value]: Field): string =>
  name === 'steps' && Array.isArray(value)
    ? [`${name}:`, ...value.map((step) => `  - ${valueOf(step)}`)].join('\n')
    : `${valueOf(name)}: ${valueOf(value)}`

const EMPTY: ReadonlySet<string | undefined> = new Set(['', '""', '[]', '{}', 'null', undefined])
const FOLDER_KEYS: ReadonlySet<string> = new Set(['cwd', 'workdir'])

/** The fields of a call beside what `detail` says already: the field it was taken from, a folder
 *  that is the chat's own, and what a `window` call's title says are left out. */
function otherFields(fields: readonly Field[], cwd: string, { detail, does }: AskCopy) {
  const from = fields.findIndex(
    ([name, value]) =>
      typeof value === 'string' && namesSubject(name) && relativeTo(value, cwd) === detail,
  )
  return fields.filter(
    ([name, value], at) =>
      at !== from &&
      !EMPTY.has(JSON.stringify(value)) &&
      !(FOLDER_KEYS.has(name) && value === cwd) &&
      !(does && name === 'action'),
  )
}

/** Whether a cut `input` was one field alone, whose text `said` gives whole. */
function saysCut(input: string, said: string): boolean {
  const only = /^\{\s*"\w+"\s*:\s*"([\s\S]*?)(?:\n…)?$/.exec(input)?.[1]
  return only !== undefined && JSON.stringify(said).slice(1, -1).startsWith(only)
}

/** The places of a call that neither its subject nor its input names. */
function otherPlaces(tool: ToolItem, cwd: string, detail: string): readonly string[] {
  const input = tool.input ?? ''
  const named = (path: string) => input.includes(JSON.stringify(path))
  const paths = new Set(tool.locations.map((place) => place.path))
  return [...paths].filter((path) => {
    const near = relativeTo(path, cwd)
    return near !== detail && !named(path) && !named(near)
  })
}

/** The folder a call's terminal runs in, when it is not the chat's and the input does not say it. */
function otherFolder(tool: ToolItem, fields: readonly Field[], cwd: string): readonly Field[] {
  const folders = tool.body.flatMap((body) => ('cwd' in body && body.cwd ? [body.cwd] : []))
  return folders
    .filter((folder) => folder !== cwd && !fields.some(([, value]) => value === folder))
    .map((folder) => ['cwd', folder])
}

/** Whether what a call does is known beside its title: by its terminal's command, an argument (of
 *  a call that runs a command, the command itself), or the place of a call about a file. Else, of
 *  a call given nothing, its own title must be the command, and not cut short. */
function isKnown(tool: ToolItem, fields: readonly Field[], { title, head }: AskCopy): boolean {
  if (tool.body.some((body) => 'command' in body && body.command)) return true
  if (fields.some(([, value]) => !EMPTY.has(JSON.stringify(value))))
    return tool.tool !== 'execute' || givesCommand(fields)
  if (tool.locations.length > 0 && KIND_FACES[tool.tool].unit === 'file') return true
  const said = head || title
  return said === tool.title.trim() && !said.endsWith('…') && isCommandTitle(said, tool)
}

/** The rest of a call as lines, and whether the words are then all of it. An input that came in
 *  part may have lost anything, the folder a command runs in too: it is shown as it came. */
function restOf(tool: ToolItem, cwd: string, copy: AskCopy) {
  const { head, detail } = copy
  const { fields, whole } = inputFields(tool.input)
  const runs = tool.body.some((body) => 'command' in body && body.command)
  const places = runs ? [] : otherPlaces(tool, cwd, detail).map((path): Field => ['path', path])
  const beside = [...places, ...otherFolder(tool, fields, cwd)].map(lineOf)
  if (!whole) {
    const input = tool.input ?? ''
    return {
      rest: [head, detail].some((said) => saysCut(input, said)) ? beside : [...beside, input],
      all: false,
    }
  }
  // A text the call shows in the chat (a plan) stands there: it is not written out again.
  const shown = new Set(tool.body.flatMap((body) => ('markdown' in body ? [body.markdown] : [])))
  const other = otherFields(fields, cwd, copy)
  const rest = other.filter(([, value]) => typeof value !== 'string' || !shown.has(value))
  const all = rest.length === other.length && isKnown(tool, fields, copy)
  return { rest: [...beside, ...rest.map(lineOf)], all }
}

/** The rest of a call that changes files, which say its paths and its text themselves. */
function restOfFiles(tool: ToolItem, files: readonly DiffFile[], cwd: string, copy: AskCopy) {
  const { fields, raw, whole, paths } = besideFiles(tool, files, cwd)
  // Nothing but the files stands under the title: no field gives way to the call's subject.
  const rest = otherFields(fields, cwd, { ...copy, detail: '' })
  const places = otherPlaces(tool, cwd, '').filter((path) => !paths.has(path))
  const lines = [...places.map((path): Field => ['path', path]), ...rest].map(lineOf)
  return { rest: raw === '' ? lines : [...lines, raw], all: whole }
}

export interface AskWords {
  readonly title: string
  /** What stands under the title; of a call that changes files, what they do not say. */
  readonly body: string
  /** The call the ask is about, and the files it would change, which say what is written. */
  readonly tool: ToolItem | null
  readonly files: readonly DiffFile[]
  /** The words are the whole of what is allowed: what the call does is known beside its title, and
   *  every argument of it is in them. */
  readonly complete: boolean
}

const linesOf = (...lines: readonly string[]) => lines.filter((line) => line !== '').join('\n')

/** What `ask` would allow, in full: the question, what the call is about, and under it every
 *  other argument it was given, by name, but for what its changed files say (`ask-files.ts`). */
export function askWords(session: SessionView, ask: PermissionAsk): AskWords {
  const tool = askTool(session, ask.tool)
  const files = changedFiles(tool)
  const copy = askCopy(ask, tool, session.cwd, files)
  const { title, head, detail, held, named } = copy
  // Of a call the page does not hold only the title is known, never what it was given.
  if (tool === null) return { title, body: head, tool, files, complete: false }
  const own = ownTitle(tool, session.cwd, files, copy)
  if (files.length > 0) {
    const { rest, all } = restOfFiles(tool, files, session.cwd, copy)
    return { title, body: linesOf(head, own, ...rest), tool, files, complete: all && named }
  }
  const { rest, all } = restOf(tool, session.cwd, copy)
  // A `window` call's fields say more than its one-line summary, which only an open goes without.
  const summary = rest.length > 0 && windowSummary(tool.title, tool.input) === detail
  const body = linesOf(head, own, summary || held ? '' : detail, ...rest)
  return { title, body, tool, files, complete: all && named }
}
