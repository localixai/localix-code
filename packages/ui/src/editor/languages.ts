/**
 * The editor's languages by the id `languageOf` tells (`@localix-code/view/language`), each
 * fetched when a file of it first opens, so a page carries none it does not show. The ids and
 * the packages that draw them are the desktop's editor's (`apps/desktop/editor/src`): the
 * language packages where there is one, the stream modes for the rest.
 */
import type { Extension } from '@codemirror/state'
import type { StreamParser } from '@codemirror/language'

const stream = async (mode: Promise<StreamParser<unknown>>): Promise<Extension> => {
  const { StreamLanguage } = await import('@codemirror/language')
  return StreamLanguage.define(await mode)
}

const LOADERS: Readonly<Record<string, () => Promise<Extension>>> = {
  javascript: async () => (await import('@codemirror/lang-javascript')).javascriptLanguage,
  typescript: async () => (await import('@codemirror/lang-javascript')).typescriptLanguage,
  jsx: async () => (await import('@codemirror/lang-javascript')).jsxLanguage,
  tsx: async () => (await import('@codemirror/lang-javascript')).tsxLanguage,
  json: async () => (await import('@codemirror/lang-json')).jsonLanguage,
  html: async () => (await import('@codemirror/lang-html')).htmlLanguage,
  css: async () => (await import('@codemirror/lang-css')).cssLanguage,
  markdown: async () => (await import('@codemirror/lang-markdown')).markdownLanguage,
  rust: async () => (await import('@codemirror/lang-rust')).rustLanguage,
  python: async () => (await import('@codemirror/lang-python')).pythonLanguage,
  go: async () => (await import('@codemirror/lang-go')).goLanguage,
  cpp: async () => (await import('@codemirror/lang-cpp')).cppLanguage,
  java: async () => (await import('@codemirror/lang-java')).javaLanguage,
  yaml: async () => (await import('@codemirror/lang-yaml')).yamlLanguage,
  xml: async () => (await import('@codemirror/lang-xml')).xmlLanguage,
  sql: async () => (await import('@codemirror/lang-sql')).StandardSQL.language,
  php: async () => (await import('@codemirror/lang-php')).phpLanguage,
  shell: () => stream(import('@codemirror/legacy-modes/mode/shell').then((m) => m.shell)),
  toml: () => stream(import('@codemirror/legacy-modes/mode/toml').then((m) => m.toml)),
  dockerfile: () =>
    stream(import('@codemirror/legacy-modes/mode/dockerfile').then((m) => m.dockerFile)),
  ruby: () => stream(import('@codemirror/legacy-modes/mode/ruby').then((m) => m.ruby)),
  swift: () => stream(import('@codemirror/legacy-modes/mode/swift').then((m) => m.swift)),
  lua: () => stream(import('@codemirror/legacy-modes/mode/lua').then((m) => m.lua)),
  diff: () => stream(import('@codemirror/legacy-modes/mode/diff').then((m) => m.diff)),
  properties: () =>
    stream(import('@codemirror/legacy-modes/mode/properties').then((m) => m.properties)),
  kotlin: () => stream(import('@codemirror/legacy-modes/mode/clike').then((m) => m.kotlin)),
  csharp: () => stream(import('@codemirror/legacy-modes/mode/clike').then((m) => m.csharp)),
  scala: () => stream(import('@codemirror/legacy-modes/mode/clike').then((m) => m.scala)),
  dart: () => stream(import('@codemirror/legacy-modes/mode/clike').then((m) => m.dart)),
}

/** The language `id` draws with; none for a language not known or one that failed to load. */
export async function loadLanguage(id: string | null): Promise<Extension> {
  const load = id === null ? undefined : LOADERS[id]
  if (load === undefined) return []
  try {
    return await load()
  } catch {
    // A chunk that failed to arrive leaves the text plain; it is still the file to edit.
    return []
  }
}
