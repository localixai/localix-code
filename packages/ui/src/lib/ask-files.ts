/**
 * What the changed files of a call say of its input (`ask-words.ts`). A permission's card lists
 * the files, each with its diff, so the arguments they were made from (the path, the old and the
 * new text) are not written out again; every other one is. Pure.
 */
import type { DiffFile, ToolItem } from '@localix-code/contracts'

import { relativeTo } from './paths.ts'
import { inputFields, namesFile } from './tool-input.ts'

type Field = readonly [name: string, value: unknown]

/** A text of a changed file: as it was, as it will be, its whole content, or a patch. */
type TextKind = 'old' | 'new' | 'content' | 'patch'

/** The names such a text goes by, in lower case with no `_`. */
const TEXTS: ReadonlyMap<string, TextKind> = new Map([
  ['oldstring', 'old'],
  ['oldstr', 'old'],
  ['oldtext', 'old'],
  ['newstring', 'new'],
  ['newstr', 'new'],
  ['newtext', 'new'],
  ['content', 'content'],
  ['contents', 'content'],
  ['filetext', 'content'],
  ['patch', 'patch'],
  ['diff', 'patch'],
  ['unifieddiff', 'patch'],
  ['input', 'patch'],
])

/** An input that is one patch, with no name. */
const PATCH = /^(?:\*\*\* Begin Patch|diff --git |--- )/

/** The lines of a patch that say nothing but how it is written; a hunk's place among them. */
const FRAME =
  /^(?:|\*\*\* (?:Begin Patch|End Patch|End of File)|\\ No newline at end of file|@@|@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@|index [\da-f]+\.\.[\da-f]+(?: \d+)?|new file mode 100644|similarity index \d+%)$/

/** The lines of a patch that name a file. */
const NAMES =
  /^(?:\*\*\* (?:Add File|Update File|Move to): |(?:---|\+\+\+) (?:[ab]\/)?|rename (?:from|to) )(.+)$/
const DELETES = /^\*\*\* Delete File: (.+)$/
const GIT = /^diff --git a\/(.+) b\/(.+)$/

const plain = (text: string) => text.replaceAll('\r\n', '\n')

/** Every path of the `files`, whole and as the chat's folder has it. */
const pathsOf = (files: readonly DiffFile[], cwd: string): ReadonlySet<string> =>
  new Set(
    files.flatMap(({ path, from }) =>
      [path, from].flatMap((one) => (one ? [one, relativeTo(one, cwd)] : [])),
    ),
  )

/** What the diffs of `files` show: whether a text stands in one hunk, on the side it is of, and
 *  whether every line of a patch does, its last one as far as it came where the input was `cut`. */
function shownIn(files: readonly DiffFile[], cwd: string, cut: boolean) {
  const paths = pathsOf(files, cwd)
  const sides = { old: [] as string[], new: [] as string[], content: [] as string[] }
  const signed = new Set<string>()
  for (const { hunks, op } of files) {
    for (const { lines } of hunks) {
      const before = lines.filter((line) => line.old !== null)
      const after = lines.filter((line) => line.new !== null)
      const [old, now] = [before, after].map((side) =>
        side.map((line) => `${line.text}\n`).join(''),
      ) as [string, string]
      sides.old.push(old)
      sides.new.push(now)
      // A deleted file's content is what it held.
      sides.content.push(op === 'delete' ? old : now)
      for (const { old: was, new: is, text } of lines)
        signed.add(`${was === null ? '+' : is === null ? '-' : ' '}${text}`)
    }
  }
  const deleted = (path: string) =>
    files.some(
      (file) => file.op === 'delete' && (file.path === path || relativeTo(file.path, cwd) === path),
    )
  const lineShown = (line: string, last: boolean): boolean => {
    if (FRAME.test(line) || signed.has(line)) return true
    if (cut && last && [...signed].some((one) => one.startsWith(line))) return true
    if (/^deleted file mode \d+$/.test(line)) return files.some((file) => file.op === 'delete')
    const gone = DELETES.exec(line)?.[1]
    if (gone !== undefined) return deleted(gone)
    const names = (GIT.exec(line) ?? NAMES.exec(line))?.slice(1) ?? []
    return names.length > 0 && names.every((name) => name === '/dev/null' || paths.has(name))
  }
  return (kind: TextKind, given: string): boolean => {
    const text = plain(given)
    if (kind !== 'patch') return text === '' || sides[kind].some((side) => side.includes(text))
    return text.split('\n').every((line, at, all) => lineShown(line, at === all.length - 1))
  }
}

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether the `files` say all of an argument: a path of theirs under a path's name, a text their
 *  diffs show under a text's, or the `edits` or `changes` of nothing else. A name alone says
 *  nothing: a text the diffs do not show, or one inside anything else, is the person's to read. */
function saidBy(files: readonly DiffFile[], cwd: string, cut: boolean) {
  const paths = pathsOf(files, cwd)
  const shown = shownIn(files, cwd, cut)
  /** A path or a text, as a call or one edit of it gives them. */
  const plainly = ([name, value]: Field): boolean => {
    if (value === null) return true
    if (namesFile(name)) return [value].flat().every((one) => paths.has(one as string))
    const kind = TEXTS.get(name.toLowerCase().replaceAll('_', ''))
    return kind !== undefined && typeof value === 'string' && shown(kind, value)
  }
  const edit = (value: unknown) => isObject(value) && Object.entries(value).every(plainly)
  /** One file's change under its path, with what it is (`type`), which the file's own row says. */
  const change = ([path, value]: Field): boolean => {
    const file = files.find((one) => one.path === path || relativeTo(one.path, cwd) === path)
    if (file === undefined || !isObject(value)) return false
    const types = file.op === 'delete' ? ['delete'] : ['add', 'update']
    return Object.entries(value).every(
      (field) => (field[0] === 'type' && types.includes(field[1])) || plainly(field),
    )
  }
  const said = (field: Field): boolean => {
    const [name, value] = field
    if (name !== 'edits' && name !== 'changes') return plainly(field)
    if (Array.isArray(value)) return value.every(edit)
    return isObject(value) && Object.entries(value).every(change)
  }
  return { said, paths }
}

/** What ends an input cut inside a text of its own, or of an edit in a list. */
const ENDS = ['"}', '"}]}'] as const

/** The fields of an input cut at core's bound, its last one as far as it came; null where it was
 *  cut elsewhere than inside a text. */
function cutFields(input: string): readonly Field[] | null {
  const came = input.replace(/\n…$/, '')
  // The cut may fall inside an escape (`\u00e9`, six characters), which goes with it.
  for (let off = 0; off < 6; off += 1) {
    for (const end of ENDS) {
      const { fields, whole } = inputFields(came.slice(0, came.length - off) + end)
      if (whole) return fields
    }
  }
  return null
}

/** A call's arguments and places that its changed `files` do not say, and whether that is all of
 *  them: an input cut in part may have lost any. One that cannot be read is given as it came. */
export function besideFiles(tool: ToolItem, files: readonly DiffFile[], cwd: string) {
  const input = tool.input ?? ''
  const read = PATCH.test(input)
    ? {
        fields: [['input', input.replace(/\n…$/, '')]] satisfies Field[],
        whole: !input.endsWith('\n…'),
      }
    : inputFields(tool.input)
  const { said, paths } = saidBy(files, cwd, !read.whole)
  const known = read.whole ? read.fields : cutFields(input)
  return {
    fields: (known ?? []).filter((field) => !said(field)),
    raw: known === null ? input : '',
    whole: read.whole,
    paths,
  }
}
