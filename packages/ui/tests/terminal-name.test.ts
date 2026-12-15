/**
 * How a terminal is named in a list and over its screen: its title, else its program, else its
 * folder's last name.
 */
import { expect, test } from 'bun:test'

import type { TerminalEntry } from '@localix-code/contracts'
import { UNTOLD } from '@localix-code/contracts'

import { terminalName } from '../src/terminals/terminal-name.ts'

const entry = (program: string | null, title: string | null = null): TerminalEntry => ({
  id: 't1',
  cwd: '/home/me/work/shop',
  folder: '/home/me/work/shop',
  title,
  program,
  state: null,
  end: null,
  cols: 80,
  rows: 24,
  told: UNTOLD,
})

test('a waiting shell is called by its folder, not the title it set', () => {
  expect(terminalName(entry('zsh', 'me@mac:~/work/shop'), 'me@mac:~/work/shop')).toBe('shop')
  expect(terminalName(entry(null), null)).toBe('shop')
  // Where it is now, after a cd, not where it opened.
  const moved = { ...entry('zsh'), folder: '/home/me/work/shop/docs' }
  expect(terminalName(moved, null)).toBe('docs')
})

test('a program is called by the title it set, else by its name', () => {
  expect(terminalName(entry('vim'), null)).toBe('vim')
  expect(terminalName(entry('claude', 'Fix the login'), 'Fix the login')).toBe('Fix the login')
})

test('before the list says, the title, else Terminal', () => {
  expect(terminalName(null, 'htop')).toBe('htop')
  expect(terminalName(null, null)).toBe('Terminal')
})
