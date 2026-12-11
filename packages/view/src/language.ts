/**
 * The language a file is written in, as an editor colours it, told as the desktop's editor tells
 * it (`apps/desktop/src/editor/language.rs`): from the file's name, and where the name says
 * nothing from the program its first line names (`#!/bin/sh`). Also which files wrap their long
 * lines, and which are drawn as a document to read.
 */

/** Languages by the end of a file's name, in lower case. */
const BY_END: readonly (readonly [readonly string[], string])[] = [
  [['js', 'mjs', 'cjs'], 'javascript'],
  [['jsx'], 'jsx'],
  [['ts', 'mts', 'cts'], 'typescript'],
  [['tsx'], 'tsx'],
  [['json', 'jsonc', 'json5', 'webmanifest', 'map'], 'json'],
  [['html', 'htm', 'xhtml', 'vue', 'svelte'], 'html'],
  [['css', 'scss', 'less'], 'css'],
  [['md', 'markdown', 'mdx'], 'markdown'],
  [['rs'], 'rust'],
  [['py', 'pyi', 'pyw'], 'python'],
  [['go'], 'go'],
  [['c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'hxx', 'm', 'mm'], 'cpp'],
  [['java'], 'java'],
  [['yml', 'yaml'], 'yaml'],
  [['xml', 'svg', 'plist', 'xsd', 'xsl', 'xslt'], 'xml'],
  [['sql'], 'sql'],
  [['php'], 'php'],
  [['sh', 'bash', 'zsh', 'fish', 'command'], 'shell'],
  [['toml', 'lock'], 'toml'],
  [['rb', 'gemspec', 'rake'], 'ruby'],
  [['swift'], 'swift'],
  [['lua'], 'lua'],
  [['diff', 'patch'], 'diff'],
  [['ini', 'conf', 'cfg', 'properties', 'env'], 'properties'],
  [['kt', 'kts'], 'kotlin'],
  [['cs'], 'csharp'],
  [['scala', 'sc'], 'scala'],
  [['dart'], 'dart'],
]

/** Languages by a file's whole name, where its end says nothing. */
const BY_NAME: readonly (readonly [readonly string[], string])[] = [
  [['dockerfile', 'containerfile'], 'dockerfile'],
  [['gemfile', 'rakefile', 'podfile', 'brewfile'], 'ruby'],
  [['.bashrc', '.zshrc', '.profile', '.bash_profile', '.zprofile', '.zshenv'], 'shell'],
  [['.env', '.gitconfig', '.editorconfig', '.npmrc'], 'properties'],
]

/** Languages by the program a script's first line asks for, its version left off. */
const BY_PROGRAM: readonly (readonly [readonly string[], string])[] = [
  [['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'ash'], 'shell'],
  [['python', 'pypy'], 'python'],
  [['node', 'nodejs'], 'javascript'],
  [['bun', 'deno', 'tsx', 'ts-node'], 'typescript'],
  [['ruby'], 'ruby'],
  [['php'], 'php'],
  [['lua', 'luajit'], 'lua'],
  [['swift'], 'swift'],
]

const known = (table: typeof BY_END, word: string): string | null =>
  table.find(([words]) => words.includes(word))?.[1] ?? null

const lastDot = (name: string): readonly [string, string] | null => {
  const at = name.lastIndexOf('.')
  return at < 0 ? null : [name.slice(0, at), name.slice(at + 1)]
}

/** The language the name tells, in lower case: `.env.local` is an `.env`, `Dockerfile.dev` a
 * Dockerfile. */
function named(name: string): string | null {
  const whole = known(BY_NAME, name)
  if (whole !== null) return whole
  const split = lastDot(name)
  if (split === null) return null
  return known(BY_END, split[1]) ?? known(BY_NAME, split[0])
}

/** The program a script's first line runs it with, straight or through `env`, whose own flags
 * and variables are passed over. */
function runBy(text: string): string | null {
  if (!text.startsWith('#!')) return null
  const line = text.slice(2).split('\n')[0] ?? ''
  const words = line
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => (word.split('/').pop() ?? word).replace(/[\d.]+$/, ''))
  const first = words[0]
  if (first === undefined) return null
  const program =
    first === 'env'
      ? words.slice(1).find((word) => !word.startsWith('-') && !word.includes('='))
      : first
  return program === undefined ? null : known(BY_PROGRAM, program.toLowerCase())
}

/** The language of the file named `name` that holds `text`; null where its words are not
 * coloured. The name decides; a name that says nothing leaves it to the first line. */
export const languageOf = (name: string, text: string): string | null =>
  named(name.toLowerCase()) ?? runBy(text)

const endsWith = (name: string, ends: readonly string[]) => {
  const split = lastDot(name.toLowerCase())
  return split !== null && ends.includes(split[1])
}

/** Whether the file is prose: its long lines wrap at the pane's edge. */
export const wraps = (name: string): boolean => endsWith(name, ['md', 'markdown', 'mdx', 'txt'])

/** Whether the file is drawn as a document to read (Markdown), with its text a press away. */
export const reads = (name: string): boolean => endsWith(name, ['md', 'markdown'])

/** Languages whose files indent with a tab, and with four spaces, where the text shows none. */
const TABBED = ['go']
const FOUR = ['rust', 'python', 'java', 'cpp', 'php', 'swift', 'kotlin', 'csharp']

/** The indent a file's text uses (its first indented line, a tab or two to eight spaces), else
 * its language's habit, else two spaces. */
export function indentOf(text: string, language: string | null): string {
  const found = /^(\t+|[ ]{2,8})\S/m.exec(text.slice(0, 20_000))?.[1]
  if (found !== undefined)
    return found.startsWith('\t') ? '\t' : ' '.repeat(Math.min(found.length, 8))
  if (language !== null && TABBED.includes(language)) return '\t'
  return language !== null && FOUR.includes(language) ? '    ' : '  '
}

/** Each language's name as a person reads it. */
const NAMES: Readonly<Record<string, string>> = {
  javascript: 'JavaScript',
  jsx: 'JavaScript JSX',
  typescript: 'TypeScript',
  tsx: 'TypeScript JSX',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  markdown: 'Markdown',
  rust: 'Rust',
  python: 'Python',
  go: 'Go',
  cpp: 'C++',
  java: 'Java',
  yaml: 'YAML',
  xml: 'XML',
  sql: 'SQL',
  php: 'PHP',
  shell: 'Shell',
  toml: 'TOML',
  dockerfile: 'Dockerfile',
  ruby: 'Ruby',
  swift: 'Swift',
  lua: 'Lua',
  diff: 'Diff',
  properties: 'Properties',
  kotlin: 'Kotlin',
  csharp: 'C#',
  scala: 'Scala',
  dart: 'Dart',
}

/** The name of language `id` (null: a file in none, plain text). */
export const languageName = (id: string | null): string =>
  id === null ? 'Plain Text' : (NAMES[id] ?? id)
