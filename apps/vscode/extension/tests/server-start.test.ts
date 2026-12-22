/**
 * A language server that may not run yet: which extensions serve a language, which files of a
 * project have the editor start its servers, when an empty answer is asked again and what it says
 * of itself, and a file's one name when its folder was opened through a link.
 */
import { describe, expect, test } from 'bun:test'

import {
  emptyNote,
  languagesByEnding,
  mainFiles,
  pauseBefore,
  servesLanguage,
} from '../src/context/server-start.ts'
import { ownName } from '../src/own-name.ts'

describe('whether an extension serves a language', () => {
  test('one with code of its own that starts for it, or that brought it', () => {
    const starts = { main: './x.js', activationEvents: ['onLanguage:python'] }
    const brings = { browser: './x.js', contributes: { languages: [{ id: 'python' }] } }
    expect(servesLanguage(starts, 'python')).toBe(true)
    expect(servesLanguage(brings, 'python')).toBe(true)
    expect(servesLanguage(starts, 'go')).toBe(false)
  })
  test('never one that only colours it, nor a manifest that is none', () => {
    expect(servesLanguage({ contributes: { languages: [{ id: 'python' }] } }, 'python')).toBe(false)
    expect(servesLanguage(null, 'python')).toBe(false)
    expect(servesLanguage({ main: 1, activationEvents: 'x', contributes: [] }, 'python')).toBe(
      false,
    )
  })
})

describe('the files that have the servers of a project start', () => {
  const languages = languagesByEnding([
    { contributes: { languages: [{ id: 'typescript', extensions: ['.ts'] }] } },
    { contributes: { languages: [{ id: 'python', extensions: ['.py', 3] }, { id: 7 }] } },
    null,
  ])
  const languageOf = (file: string): string | null =>
    languages.get(file.slice(file.lastIndexOf('.'))) ?? null

  test('are one of each main language, from the part of the project that has most of them', () => {
    const files = ['vite.config.ts', 'src/a/one.ts', 'src/a/two.ts', 'tools/run.py', 'README.md']
    expect(mainFiles(files, languageOf, 3)).toEqual(['src/a/one.ts', 'tools/run.py'])
    expect(mainFiles(files, languageOf, 1)).toEqual(['src/a/one.ts'])
    expect(mainFiles([], languageOf, 3)).toEqual([])
  })
})

describe('an empty answer', () => {
  const fresh = { served: true, answered: false, since: 0 }

  test('is asked again a few times while a server may be reading the project', () => {
    expect([1, 2, 3, 4, 5].map((asked) => pauseBefore(asked, fresh, 1000))).toEqual([
      500,
      1000,
      2000,
      3000,
      null,
    ])
  })
  test('is the answer of one that has answered, long run, or is not there', () => {
    expect(pauseBefore(1, { ...fresh, answered: true }, 1000)).toBeNull()
    expect(pauseBefore(1, fresh, 61_000)).toBeNull()
    expect(pauseBefore(1, { ...fresh, served: false }, 1000)).toBeNull()
  })
  test('says how far it can be trusted', () => {
    expect(emptyNote({ ...fresh, answered: true }, 'go')).toBeNull()
    expect(emptyNote(fresh, 'go')).toContain('may still be reading the project')
    expect(emptyNote({ ...fresh, served: false }, 'go')).toContain('no extension of this window')
  })
})

describe('a file of a folder opened through a link', () => {
  const folders = [
    { name: '/home/ann/work', real: '/disk/work' },
    { name: '/home/ann/plain', real: '/home/ann/plain' },
  ]
  test('goes by the name the window has it by', () => {
    expect(ownName('/disk/work/src/a.ts', folders)).toBe('/home/ann/work/src/a.ts')
    expect(ownName('/disk/work', folders)).toBe('/home/ann/work')
  })
  test('any other keeps its own', () => {
    expect(ownName('/home/ann/plain/a.ts', folders)).toBe('/home/ann/plain/a.ts')
    expect(ownName('/disk/workshop/a.ts', folders)).toBe('/disk/workshop/a.ts')
  })
})
