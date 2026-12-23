/**
 * What the panel says when localixd did not answer: for each problem one title, one sentence in
 * plain words and the one command that mends it; how to open a terminal named for the person's
 * system. Nothing about ports, tokens or files to edit.
 */
import { describe, expect, test } from 'bun:test'

import type { Problem } from '../src/native/port.ts'
import { INSTALL, NPM, setupWords, terminalHow } from '../src/setup/words.ts'

const PROBLEMS: readonly Problem[] = ['missing', 'forbidden', 'ended']

describe('setupWords', () => {
  test('every problem has a title, a sentence and one command', () => {
    for (const problem of PROBLEMS) {
      const words = setupWords(problem, 'Linux')
      expect(words.title.length).toBeGreaterThan(0)
      expect(words.lead.length).toBeGreaterThan(0)
      expect(words.command.trim()).not.toContain('\n')
    }
  })

  test('installing and updating are the installer; letting Chrome in is localixd browsers', () => {
    expect(setupWords('missing', 'Linux').command).toBe(INSTALL)
    expect(setupWords('ended', 'Linux').command).toBe(INSTALL)
    expect(setupWords('forbidden', 'Linux').command).toBe('localixd browsers')
    expect(NPM).toContain('localixd browsers')
  })

  test('a Mac downloads the app to install or update; Linux, and letting Chrome in, the command', () => {
    expect(setupWords('missing', 'macOS').way).toBe('app')
    expect(setupWords('ended', 'macOS').way).toBe('app')
    expect(setupWords('forbidden', 'macOS').way).toBe('command')
    for (const problem of PROBLEMS) expect(setupWords(problem, 'Linux').way).toBe('command')
  })

  test('Windows has no localixd yet: every problem says it is coming, with nothing to run', () => {
    for (const problem of PROBLEMS) {
      const words = setupWords(problem, 'Windows')
      expect(words.way).toBe('soon')
      expect(words.title).toContain('Windows')
      expect(words.lead).toMatch(/macOS and Linux/)
    }
  })

  test('no word asks for a port, a token or a file', () => {
    for (const problem of PROBLEMS) {
      const { title, lead } = setupWords(problem, 'Linux')
      expect(`${title} ${lead}`).not.toMatch(/port|token|toml|config/i)
    }
  })
})

describe('terminalHow', () => {
  test('names the way to Terminal on a Mac, and a terminal elsewhere', () => {
    expect(terminalHow('macOS')).toContain('Terminal')
    expect(terminalHow('macOS')).toContain('⌘')
    expect(terminalHow('Linux')).toContain('terminal')
    expect(terminalHow('')).toContain('terminal')
  })
})
