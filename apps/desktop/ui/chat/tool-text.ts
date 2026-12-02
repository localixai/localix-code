//! What a tool's text holds, read for drawing: a file's code (one fenced block, its lines
//! numbered as the agent's Read gives them, `12\tcode`), a unified patch (an Edit's `diff --git`
//! text) cut into its files, and the language a path's extension names for the highlighter.
import { nth } from '../shared/nth'

/** A line of code with its number. */
export interface CodeLine {
  readonly n: number
  readonly text: string
}

/** Code read out of a tool's text: its lines, and its language when one is known. */
export interface Code {
  readonly lines: readonly CodeLine[]
  readonly language: string | null
}

/** One file of a patch: its path (null when no header named one) and its hunks' text. */
export interface PatchFile {
  readonly path: string | null
  readonly text: string
}

/** A file of a patch as it is read: the paths its headers named, and its hunks' rows so far. */
interface Reading {
  path: string | null
  from: string | null
  readonly rows: string[]
}

/** The last of a list known not to be empty. */
const last = <T>(list: readonly T[]): T => nth(list, list.length - 1)

const fence = /^(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)\n?\1[ \t]*$/
const numbered = /^\s*(\d+)(?:\t|→)(.*)$/

/** The code a text holds when it is one fenced block, or a file's text when `read` says it is:
 *  `{ lines: [{ n, text }], language }`, numbered from the block's own numbers or from 1; null
 *  when it is prose. A trailing numbered line with nothing on it is the file's end, not a line. */
export function codeOf(text: unknown, { path = null, read = false }: { path?: string | null; read?: boolean } = {}): Code | null {
  const source = String(text ?? '').replace(/\r\n/g, '\n').trim()
  const block = fence.exec(source)
  if (!block && !read) return null
  const body = block ? nth(block, 3) : source
  const rows = body.split('\n')
  const own = rows.length > 0 && rows.every((row) => numbered.test(row))
  const lines = rows.map((row, at) => {
    const match = own ? numbered.exec(row) : null
    return match ? { n: Number(nth(match, 1)), text: nth(match, 2) } : { n: at + 1, text: row }
  })
  while (lines.length > 1 && own && last(lines).text === '') lines.pop()
  return { lines, language: languageOf(path) || ((block ? nth(nth(block, 2).trim().split(/\s+/), 0) : '') || null) }
}

/** A unified patch cut into its files, each `{ path, text }` with its own hunks for the diff
 *  tab's reader (`shells/diff-lines.ts`), the path from its `+++` line (its `---` line for a file
 *  removed); null when the text is no patch. */
export function patchFiles(text: unknown): PatchFile[] | null {
  const source = String(text ?? '').replace(/\r\n/g, '\n')
  if (!/^@@ -\d/m.test(source) || !/^(\+\+\+|---) /m.test(source)) return null
  const files: Reading[] = []
  let file: Reading | null = null
  const begin = (): Reading => {
    const made: Reading = { path: null, from: null, rows: [] }
    files.push(made)
    return made
  }
  // A hunk is read for as many lines as its header counts on each side; past them a `---` is
  // the next file's header again, not a removed line.
  let left = 0
  let right = 0
  for (const row of source.split('\n')) {
    // A hunk's count is set only with its file begun.
    if (file && (left > 0 || right > 0)) {
      file.rows.push(row)
      if (row.startsWith('+')) right--
      else if (row.startsWith('-')) left--
      else if (!row.startsWith('\\')) { left--; right-- }
      continue
    }
    const head = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(row)
    if (row.startsWith('diff --git ')) file = begin()
    else if (row.startsWith('--- ')) {
      if (!file || file.rows.length) file = begin()
      file.from = pathIn(row.slice(4))
    } else if (row.startsWith('+++ ') && file) file.path = pathIn(row.slice(4))
    else if (head) {
      if (!file) file = begin()
      left = head[1] === undefined ? 1 : Number(head[1])
      right = head[2] === undefined ? 1 : Number(head[2])
      file.rows.push(row)
    }
  }
  const kept = files.filter((one) => one.rows.length)
  return kept.length ? kept.map((one) => ({ path: one.path ?? one.from, text: one.rows.join('\n') })) : null
}

/** A patch header's path, without git's `a/` `b/` and a trailing date. */
function pathIn(text: string): string | null {
  const path = nth(text.split('\t'), 0).trim()
  if (path === '/dev/null') return null
  return path.replace(/^[ab]\//, '')
}

const languages: Readonly<Record<string, string | undefined>> = {
  ts: 'typescript', tsx: 'tsx', mts: 'typescript', cts: 'typescript', js: 'javascript', jsx: 'jsx',
  mjs: 'javascript', cjs: 'javascript', json: 'json', jsonc: 'json', py: 'python', rs: 'rust', go: 'go',
  java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp',
  cs: 'csharp', php: 'php', rb: 'ruby', sql: 'sql', yml: 'yaml', yaml: 'yaml', toml: 'toml', ini: 'ini',
  css: 'css', scss: 'scss', html: 'html', htm: 'html', xml: 'html', svg: 'html', md: 'markdown',
  sh: 'bash', bash: 'bash', zsh: 'bash', diff: 'diff', patch: 'diff',
}

/** The highlighter's language for a path, by its extension or its name; null when unknown. */
export function languageOf(path: unknown): string | null {
  const name = last(String(path ?? '').split('/')).toLowerCase()
  if (name === 'dockerfile') return 'dockerfile'
  const ext = name.includes('.') ? last(name.split('.')) : ''
  return languages[ext] || null
}
